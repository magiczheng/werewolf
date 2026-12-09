import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import { createAuth } from '../server/auth.js';
import { createResendSender, resendConfig } from '../server/email.js';
import { testDb } from './support/mysql.js';

const email = 'player@example.test';
const ip = 'test-client';
const oldPassword = 'first-password';
const newPassword = 'next-password';

async function fixture(t) {
  const db = await testDb(t);
  const sent = new Map();
  const delivery = new EventEmitter();
  const auth = createAuth(db, {
    email: {
      apiKey: 'fake-resend-key',
      async send(message) {
        sent.set(message.purpose + ':' + message.email, message.code);
        delivery.emit('sent', message);
      },
    },
    wechatAppId: 'wx-test',
    async exchangeWeChatCode(code) { return { openId: code }; },
  });
  return { auth, db, sent, delivery };
}

test('Resend 的各用途验证码邮件同时提供 HTML 和纯文本，配置不完整时拒绝启用', async () => {
  assert.equal(resendConfig({}), null);
  assert.throws(() => resendConfig({ RESEND_API_KEY: 'fake' }), /RESEND_FROM/);
  const config = resendConfig({ RESEND_API_KEY: 'fake', RESEND_FROM: '月夜俱乐部 <from@example.test>' });
  const messages = [];
  const send = createResendSender(config, async (url, request) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(request.method, 'POST');
    assert.equal(request.headers.Authorization, 'Bearer fake');
    const body = JSON.parse(request.body);
    assert.equal(body.from, config.from);
    assert.deepEqual(body.to, [email]);
    messages.push({ body, id: request.headers['Idempotency-Key'] });
    return new Response(null, { status: 202 });
  });
  for (const [purpose, action] of Object.entries({ register: '注册账号', link: '绑定邮箱', verify: '验证邮箱', changeEmail: '更换邮箱', reset: '找回密码' })) {
    await send({ email, purpose, code: '012345', id: 'send-' + purpose });
    const { body, id } = messages.at(-1);
    assert.equal(id, 'send-' + purpose);
    assert.equal(body.subject, `月夜俱乐部 · ${action}验证码`);
    assert.match(body.text, /012345.*\n验证码在 10 分钟内有效/);
    assert.match(body.html, new RegExp(`<h1[^>]*>${action}验证码</h1>`));
    assert.match(body.html, /<span[^>]*>012345<\/span>/);
    assert.match(body.html, /<strong>10 分钟<\/strong>/);
  }
  await assert.rejects(send({ email, purpose: 'register', code: '<img>', id: 'invalid' }), /Invalid verification email/);
  assert.equal(messages.length, 5);
});

test('注册验证码只能发送一次，五次失败后锁定，过期后可重发并原子完成注册', async t => {
  const { db, auth, sent } = await fixture(t);
  assert.match((await auth.register(email, oldPassword, '玩家', ip)).error, /验证码/);
  const requests = await Promise.all([
    auth.requestEmailCode('register', email.toUpperCase(), null, ip),
    auth.requestEmailCode('register', email, null, ip),
  ]);
  assert.equal(requests.filter(result => result.message).length, 1);
  assert.match(requests.find(result => result.error).error, /60 秒/);
  const firstCode = sent.get('register:' + email);
  const badCode = (firstCode[0] === '0' ? '1' : '0') + firstCode.slice(1);
  for (let i = 0; i < 5; i++) assert.match((await auth.register(email, oldPassword, '', ip, badCode)).error, /验证码/);
  assert.match((await auth.register(email, oldPassword, '', ip, firstCode)).error, /验证码/);
  await db.execute('UPDATE email_challenges SET sent_at = ?, failures = 0', [Date.now() - 600001]);
  assert.match((await auth.register(email, oldPassword, '', ip, firstCode)).error, /验证码/);
  assert.ok((await auth.requestEmailCode('register', email, null, ip)).message);
  const code = sent.get('register:' + email);
  const results = await Promise.all([auth.register(email, oldPassword, '', ip, code), auth.register(email, oldPassword, '', ip, code)]);
  assert.equal(results.filter(result => result.token).length, 1);
  const player = await auth.authenticateToken(results.find(result => result.token).token);
  assert.equal(player.emailVerified, true);
  const [[challenge]] = await db.query('SELECT code_digest FROM email_challenges');
  assert.equal(challenge.code_digest, null);
});

test('旧邮箱先验证，再通过验证码找回密码；改密仅保留当前会话', async t => {
  const { db, auth, sent, delivery } = await fixture(t);
  const legacy = await createAuth(db).register(email, oldPassword, '', ip);
  const second = await auth.login(email, oldPassword, ip);
  const player = await auth.authenticateToken(legacy.token);
  assert.equal(player.emailVerified, false);
  const generic = await auth.requestEmailCode('reset', email, null, ip);
  assert.deepEqual(await auth.requestEmailCode('reset', 'unknown@example.test', null, ip), generic);
  assert.match((await auth.resetPassword(email, '012345', newPassword, ip)).error, /验证码/);
  await auth.requestEmailCode('verify', undefined, player, ip);
  const code = sent.get('verify:' + email);
  assert.match((await auth.resetPassword(email, code, newPassword, ip)).error, /验证码/);
  assert.equal((await auth.verifyEmail(player, code, legacy.token)).emailVerified, true);
  assert.match((await auth.changePassword(player, legacy.token, 'wrong-password', newPassword, ip)).error, /当前密码/);
  const changed = await auth.changePassword(player, legacy.token, oldPassword, newPassword, ip);
  assert.deepEqual(changed.revokedTokens, [second.token]);
  assert.ok(await auth.authenticateToken(legacy.token));
  assert.equal(await auth.authenticateToken(second.token), null);
  assert.ok((await auth.login(email, newPassword, ip)).token);
  assert.ok((await auth.login(email, oldPassword, ip)).error);
  const delivered = once(delivery, 'sent');
  assert.deepEqual(await auth.requestEmailCode('reset', email, null, ip), generic);
  const [reset] = await delivered;
  assert.equal(reset.purpose, 'reset');
  assert.equal(reset.email, email);
  const result = await auth.resetPassword(email, reset.code, oldPassword, ip);
  assert.equal(result.revokedTokens.length, 2);
  assert.equal(await auth.authenticateToken(legacy.token), null);
  assert.match((await auth.resetPassword(email, reset.code, newPassword, ip)).error, /验证码/);
  assert.ok((await auth.login(email, oldPassword, ip)).token);
  assert.equal(sent.has('reset:unknown@example.test'), false);
});

test('微信绑定验证码限定当前账号；绑定已有邮箱仍需原密码', async t => {
  const { db, auth, sent } = await fixture(t);
  const legacy = await createAuth(db).register(email, oldPassword, '', ip);
  const first = await auth.loginWeChat('first', ip);
  const other = await auth.loginWeChat('other', ip);
  const player = await auth.authenticateToken(first.token);
  const secondPlayer = await auth.authenticateToken(other.token);
  assert.ok((await auth.requestEmailCode('link', email, player, ip)).message);
  const code = sent.get('link:' + email);
  assert.match((await auth.linkEmail(secondPlayer, 'existing', email, oldPassword, ip, code)).error, /验证码/);
  assert.match((await auth.linkEmail(player, 'existing', email, 'wrong-password', ip, code)).error, /密码/);
  const linked = await auth.linkEmail(player, 'existing', email, oldPassword, ip, code);
  assert.equal(linked.gameId, legacy.gameId);
  assert.equal(linked.emailVerified, true);
  assert.equal(await auth.authenticateToken(first.token), null);
  assert.equal((await auth.loginWeChat('first', ip)).gameId, legacy.gameId);
  const otherEmail = 'new@example.test';
  assert.ok((await auth.requestEmailCode('link', otherEmail, secondPlayer, ip)).message);
  const created = await auth.linkEmail(secondPlayer, 'new', otherEmail, newPassword, ip, sent.get('link:' + otherEmail));
  assert.equal(created.gameId, other.gameId);
  assert.equal(created.emailVerified, true);
});

test('更换邮箱须通过当前密码和新邮箱验证，保留身份并撤销其他会话和旧邮箱找回码', async t => {
  const { auth, db, sent, delivery } = await fixture(t);
  const registered = await createAuth(db).register(email, oldPassword, '平安', ip);
  const player = await auth.authenticateToken(registered.token);
  await auth.requestEmailCode('verify', null, player, ip);
  await auth.verifyEmail(player, sent.get('verify:' + email), registered.token);
  const otherSession = await auth.login(email, oldPassword, ip);
  const delivered = once(delivery, 'sent');
  await auth.requestEmailCode('reset', email, null, ip);
  const [oldReset] = await delivered;
  const target = 'new-address@example.test';
  assert.match((await auth.requestEmailCode('changeEmail', email.toUpperCase(), player, ip)).error, /相同/);
  const occupied = await createAuth(db).register('taken@example.test', newPassword, '', ip);
  assert.match((await auth.requestEmailCode('changeEmail', occupied.email, player, ip)).error, /已被使用/);
  await auth.requestEmailCode('changeEmail', target.toUpperCase(), player, ip);
  const code = sent.get('changeEmail:' + target);
  assert.match((await auth.changeEmail(player, registered.token, target, newPassword, code, ip)).error, /密码/);
  assert.match((await auth.changeEmail(player, occupied.token, target, oldPassword, code, ip)).error, /登录/);
  assert.match((await auth.changeEmail(player, registered.token, 'another@example.test', oldPassword, code, ip)).error, /验证码/);
  const [first, second] = await Promise.all([1, 2].map(() =>
    auth.changeEmail(player, registered.token, target, oldPassword, code, ip)));
  const success = [first, second].filter(result => result.email);
  assert.equal(success.length, 1);
  assert.equal(success[0].emailVerified, true);
  assert.deepEqual(success[0].revokedTokens, [otherSession.token]);
  assert.equal(await auth.authenticateToken(otherSession.token), null);
  assert.equal((await auth.authenticateToken(registered.token)).email, target);
  assert.ok((await auth.login(email, oldPassword, ip)).error);
  assert.equal((await auth.login(target, oldPassword, ip)).gameId, player.gameId);
  assert.ok((await auth.resetPassword(email, oldReset.code, newPassword, ip)).error);
});

test('已登录忘记当前密码时，验证码只能修改本账号密码并保留当前会话', async t => {
  const { auth, db, delivery, sent } = await fixture(t);
  await auth.requestEmailCode('register', email, null, ip);
  const first = await auth.register(email, oldPassword, '', ip, sent.get('register:' + email));
  const user = await auth.authenticateToken(first.token);
  const second = await auth.login(email, oldPassword, ip);
  const stranger = await createAuth(db).register('stranger@example.test', newPassword, '', ip);
  const delivered = once(delivery, 'sent');
  await auth.requestEmailCode('reset', email, null, ip);
  const [message] = await delivered;
  const modify = token => auth.resetPassword(email, message.code, newPassword, ip, { user, token });
  assert.ok((await modify(stranger.token)).error);
  assert.deepEqual((await modify(first.token)).revokedTokens, [second.token]);
  assert.ok((await modify(first.token)).error);
  assert.ok(await auth.authenticateToken(first.token));
  assert.equal((await auth.login(email, newPassword, ip)).gameId, user.gameId);
});
