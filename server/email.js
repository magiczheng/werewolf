import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { transaction } from './db.js';

const MINUTE = 60_000;
const CODE_TTL_MINUTES = 10;
const TTL = CODE_TTL_MINUTES * MINUTE;
const MAX_FAILURES = 5;
const INVALID_CODE = { error: '验证码无效或已过期，请检查后重试' };
const ADDRESS_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PURPOSES = {
  register: '注册账号',
  link: '绑定邮箱',
  changeEmail: '更换邮箱',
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

function verificationMessage(purpose, code) {
  if (!Object.hasOwn(PURPOSES, purpose) || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    throw new TypeError('Invalid verification email');
  }
  const action = PURPOSES[purpose];
  const title = `${action}验证码`;
  const expiration = `验证码在 ${CODE_TTL_MINUTES} 分钟内有效。`;
  const notice = '请勿分享验证码。如非本人操作，请忽略此邮件。';
  const text = `月夜俱乐部\n\n你的${title}为 ${code}。\n${expiration}\n\n${notice}`;
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} | 月夜俱乐部</title>
</head>
<body style="margin:0;padding:0;background:#eef2eb">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">请在 ${CODE_TTL_MINUTES} 分钟内完成${action}。</div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" bgcolor="#eef2eb">
    <tr>
      <td align="center" style="padding:28px 12px">
        <!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" width="480"><tr><td><![endif]-->
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:480px;border:1px solid #d5ded3;border-radius:16px;border-spacing:0">
          <tr>
            <td bgcolor="#152d24" style="padding:18px 24px;border-radius:15px 15px 0 0;color:#f5e5be;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif;font-size:16px;font-weight:700;line-height:1.5">
              <span aria-hidden="true" style="color:#e0bd78;font-size:20px">☾</span>&nbsp; 月夜俱乐部
            </td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="padding:26px 24px;border-radius:0 0 15px 15px;color:#182c23;font-family:Arial,'PingFang SC','Microsoft YaHei',sans-serif">
              <h1 style="margin:0 0 8px;font-size:24px;font-weight:700;line-height:1.35">${title}</h1>
              <p style="margin:0 0 19px;color:#43554c;font-size:15px;line-height:1.65">请在页面中输入下方验证码。</p>
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center" bgcolor="#f4f6ef" style="padding:17px 12px;border:1px solid #d6e0d2;border-radius:12px;color:#1a3529">
                    <span style="font-family:Menlo,Consolas,monospace;font-size:36px;font-weight:700;line-height:1.25;letter-spacing:0.15em;white-space:nowrap">${code}</span>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 20px;color:#43554c;font-size:14px;line-height:1.6">验证码在 <strong>${CODE_TTL_MINUTES} 分钟</strong>内有效。</p>
              <p style="margin:0;padding-top:15px;border-top:1px solid #dfe6dd;color:#526159;font-size:13px;line-height:1.65">${notice}</p>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
  return { subject: `月夜俱乐部 · ${title}`, text, html };
}

export function createResendSender({ apiKey, from }, fetchEmail = fetch) {
  return async ({ email, purpose, code, id }) => {
    const response = await fetchEmail('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': id,
      },
      body: JSON.stringify({
        from, to: [email],
        ...verificationMessage(purpose, code),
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
