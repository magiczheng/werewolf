import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { transaction } from './db.js';

const MINUTE = 60_000;
const TTL = 10 * MINUTE;
const MAX_FAILURES = 5;
const INVALID_CODE = { error: '验证码无效或已过期，请检查后重试' };
const ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PURPOSES = {
  register: '注册账号',
  link: '绑定邮箱',
  verify: '验证邮箱',
  reset: '找回密码',
};

export function validEmail(email) {
  return email.length <= 254 && ADDRESS_RE.test(email);
}

export function resendConfig(env = process.env) {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.RESEND_FROM?.trim();
  if (!apiKey && !from) return null;
  if (!apiKey || !from) throw new Error('请同时配置 RESEND_API_KEY 和 RESEND_FROM');
  return { apiKey, from };
}

export function createResendSender({ apiKey, from }, fetchEmail = fetch) {
  return async ({ email, purpose, code, id }) => {
    const action = PURPOSES[purpose];
    const response = await fetchEmail('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': id,
      },
      body: JSON.stringify({
        from, to: [email],
        subject: `月夜俱乐部 · ${action}验证码`,
        text: `你的${action}验证码为 ${code}，10 分钟内有效。请勿向他人透露验证码。如果这不是你的操作，可以忽略这封邮件。`,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`Resend HTTP ${response.status}`);
    }
    await response.body?.cancel().catch(() => {});
  };
}

export function createEmailChallenges(db, { apiKey, send, reportFailure }) {
  const hmac = value => createHmac('sha256', apiKey).update(value).digest();
  const keyFor = (email, purpose, userId) => hmac(JSON.stringify(['email-challenge', purpose, userId || 0, email]));
  const digestFor = (key, nonce, code) => hmac(Buffer.concat([key, nonce, Buffer.from(code)]));
  let lastPrune = 0;

  async function issue(email, purpose, userId) {
    const now = Date.now();
    if (now - lastPrune >= TTL) {
      await db.execute('DELETE FROM email_challenges WHERE sent_at <= ?', [now - TTL]);
      lastPrune = now;
    }
    const key = keyFor(email, purpose, userId);
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const nonce = randomBytes(16);
    const digest = digestFor(key, nonce, code);
    const reserved = await transaction(db, async connection => {
      await connection.execute(
        'INSERT INTO email_challenges (challenge_key, nonce, sent_at) VALUES (?, ?, 0) ON DUPLICATE KEY UPDATE challenge_key = challenge_key',
        [key, nonce]);
      const [result] = await connection.execute(
        'UPDATE email_challenges SET code_digest = ?, nonce = ?, sent_at = ?, failures = 0 WHERE challenge_key = ? AND sent_at <= ?',
        [digest, nonce, now, key, now - MINUTE]);
      return result.affectedRows === 1;
    });
    if (!reserved) return { error: '请等待 60 秒后重新发送' };
    try {
      await send({ email, purpose, code, id: nonce.toString('hex') });
      return {};
    } catch (error) {
      // A lost response may still have delivered the message. Keep the code usable.
      reportFailure?.(error);
      return { error: '暂时无法确认发送结果，请检查收件箱或稍后重试' };
    }
  }

  async function consume(connection, email, purpose, userId, code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return INVALID_CODE;
    const key = keyFor(email, purpose, userId);
    const [[challenge]] = await connection.execute(
      'SELECT code_digest, nonce, sent_at, failures FROM email_challenges WHERE challenge_key = ? FOR UPDATE', [key]);
    if (!challenge?.code_digest || Date.now() - challenge.sent_at >= TTL || challenge.failures >= MAX_FAILURES) return INVALID_CODE;
    if (!timingSafeEqual(challenge.code_digest, digestFor(key, challenge.nonce, code))) {
      await connection.execute('UPDATE email_challenges SET failures = failures + 1 WHERE challenge_key = ?', [key]);
      return INVALID_CODE;
    }
    await connection.execute('UPDATE email_challenges SET code_digest = NULL WHERE challenge_key = ?', [key]);
    return null;
  }

  async function revokeReset(connection, email, userId) {
    await connection.execute('UPDATE email_challenges SET code_digest = NULL WHERE challenge_key = ?',
      [keyFor(email, 'reset', userId)]);
  }

  return { issue, consume, revokeReset };
}
