// 账号体系单测：注册 / 登录 / 登出 / 会话校验（独立 MySQL 测试库）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { testDb } from './support/mysql.js';
import { createAuth } from '../server/auth.js';

async function setup(t, opts = {}) {
  const db = await testDb(t);
  const auth = createAuth(db, opts);
  return { db, auth };
}

test('注册：成功并返回会话，邮箱小写归一', async t => {
  const { auth } = await setup(t);
  const res = await auth.register('Alice@Example.com', 'secret1', '小艾', '1.2.3.4');
  assert.ok(!res.error, res.error);
  assert.equal(res.email, 'alice@example.com');
  assert.equal(res.name, '小艾');
  assert.ok(res.token && res.gameId);
  // 会话可认证
  const u = await auth.authenticateToken(res.token);
  assert.ok(u);
  assert.equal(u.email, 'alice@example.com');
  assert.equal(u.gameId, res.gameId);
});

test('注册：重复邮箱被拒（含大小写差异）', async t => {
  const { auth } = await setup(t);
  assert.ok(!(await auth.register('a@x.com', 'secret1', 'A', 'ip')).error);
  const res = await auth.register('A@X.COM', 'secret1', 'B', 'ip');
  assert.ok(res.error && res.error.includes('已注册'));
});

test('注册：邮箱格式与密码长度校验', async t => {
  const { auth } = await setup(t);
  assert.ok((await auth.register('not-an-email', 'secret1', 'A', 'ip')).error.includes('邮箱'));
  assert.ok((await auth.register('a@x.com', '123', 'A', 'ip')).error.includes('密码'));
  assert.ok((await auth.register('', 'secret1', 'A', 'ip')).error);
  // 未提供昵称时用邮箱前缀兜底
  const res = await auth.register('bob@x.com', 'secret1', '', 'ip');
  assert.ok(!res.error);
  assert.match(res.name, /^玩家[A-F0-9]{6}$/);
});

test('登录：正确密码成功，错误密码/未注册被拒', async t => {
  const { auth } = await setup(t);
  await auth.register('u@x.com', 'secret1', 'UU', 'ip');
  const ok = await auth.login('u@x.com', 'secret1', 'ip');
  assert.ok(!ok.error);
  assert.equal(ok.name, 'UU');
  assert.ok((await auth.login('u@x.com', 'wrongpw', 'ip')).error.includes('邮箱或密码'));
  assert.ok((await auth.login('nope@x.com', 'secret1', 'ip')).error);
});

test('登出：token 失效', async t => {
  const { auth } = await setup(t);
  const res = await auth.register('x@x.com', 'secret1', 'X', 'ip');
  assert.ok(await auth.authenticateToken(res.token));
  await auth.logout(res.token);
  assert.equal(await auth.authenticateToken(res.token), null);
});

test('IP 限频：超限被拒', async t => {
  const { auth } = await setup(t, { rateLimit: 3 });
  for (let i = 0; i < 3; i++) {
    assert.ok(!(await auth.register(`r${i}@x.com`, 'secret1', 'N', '8.8.8.8')).error);
  }
  const r = await auth.register('r3@x.com', 'secret1', 'N', '8.8.8.8');
  assert.ok(r.error && r.error.includes('频繁'));
  // 其他 IP 不受影响
  assert.ok(!(await auth.register('r4@x.com', 'secret1', 'N', '7.7.7.7')).error);
});

test('生产异步密码计算不会阻塞事件循环，且限制并发量', async t => {
  const { auth } = await setup(t, { maxHashing: 1 });
  const first = auth.register('async@x.com', 'secret123', 'A', 'async-ip');
  const second = await auth.register('second@x.com', 'secret123', 'B', 'another-ip');
  assert.match(second.error, /繁忙/);
  let advanced = false; await new Promise(resolve => setImmediate(() => { advanced = true; resolve(); }));
  const user = await first; assert.equal(advanced, true); assert.ok(user.token);
  assert.ok((await auth.login('async@x.com', 'secret123', 'async-ip')).token);
});

test('并发注册同一邮箱只创建一个账号，不抛数据库异常', async t => {
  const { auth } = await setup(t);
  const results = await Promise.all([auth.register('race@x.com', 'secret123', 'A', 'ip'), auth.register('race@x.com', 'secret123', 'B', 'ip')]);
  assert.equal(results.filter(r => r.token).length, 1); assert.match(results.find(r => r.error).error, /已注册/);
});
