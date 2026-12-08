import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request as httpRequest } from 'node:http';
import test from 'node:test';
import express from 'express';
import { createAdminRouter } from '../server/admin.js';
import { createAuth } from '../server/auth.js';
import { initSocket } from '../server/socket.js';
import { readOperations } from '../server/operations.js';
import { createTestDb } from './support/mysql.js';

async function start(t, options) {
  const app = express();
  app.use('/admin', createAdminRouter({ log() {}, ...options }));
  const server = createServer(app).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  return Object.assign((path, options) => fetch(origin + '/admin' + path, options), { origin });
}

const post = (data, cookie) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1', ...(cookie && { Cookie: cookie }) },
  body: JSON.stringify({ username: 'admin', ...data }),
});

async function completeSetup(request, initial, password = 'Moonlight-Owner-2026') {
  const setup = await request('/api/login', post({ secret: initial }));
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/api/change-password', post({ password, confirmation: password }, cookie))).status, 200);
  return password;
}

test('默认管理员仅可本机初始化，改密前禁止读取或执行后台操作，更新后旧凭据和会话失效', async t => {
  const fixture = await createTestDb();
  t.after(() => fixture.close());
  const options = { db: fixture.db, rooms: new Map(), enabled: true, secret: '', owner: 'admin' };
  const request = await start(t, options);
  const credentials = { secret: 'admin' };
  const forwarded = post(credentials);
  forwarded.headers['X-Forwarded-For'] = '192.0.2.5';
  assert.equal((await request('/api/login', forwarded)).status, 403);
  const publicHost = post(credentials);
  publicHost.headers.Host = 'admin.example.test';
  const publicStatus = await new Promise((resolve, reject) => {
    const req = httpRequest(request.origin + '/admin/api/login', publicHost, response => {
      response.resume();
      resolve(response.statusCode);
    });
    req.on('error', reject);
    req.end(publicHost.body);
  });
  assert.equal(publicStatus, 403);
  const login = await request('/api/login', post(credentials));
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /Max-Age=600/);
  assert.equal((await login.json()).mustChangePassword, true);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const headers = { Cookie: cookie };
  assert.equal((await (await request('/api/session', { headers })).json()).mustChangePassword, true);
  for (const path of ['overview', 'rooms', 'settings', 'operators', 'audit', 'stats.csv']) {
    assert.equal((await request('/api/' + path, { headers })).status, 403);
  }
  assert.equal((await request('/api/users/action', post({ id: 1, action: 'suspend', reason: '校验权限' }, cookie))).status, 403);
  assert.equal((await request('/api/change-password', post({ password: 'short', confirmation: 'short' }, cookie))).status, 400);
  const password = 'N3w-owner!password';
  assert.equal((await request('/api/change-password', post({ password, confirmation: 'Something-Else' }, cookie))).status, 400);
  const second = await start(t, options);
  const pending = await second('/api/login', post(credentials));
  const secondCookie = pending.headers.get('set-cookie').split(';')[0];
  const race = await Promise.all([
    request('/api/change-password', post({ password, confirmation: password }, cookie)),
    second('/api/change-password', post({ password, confirmation: password }, secondCookie)),
  ]);
  assert.equal(race.filter(response => response.status === 200).length, 1);
  assert.equal((await request('/api/session', { headers })).status, 401);
  assert.equal((await second('/api/session', { headers: { Cookie: secondCookie } })).status, 401);
  assert.equal((await request('/api/login', post(credentials))).status, 401);
  const afterRestart = await start(t, options);
  const remote = post({ secret: password });
  remote.headers['X-Forwarded-For'] = '192.0.2.5';
  const updated = await afterRestart('/api/login', remote);
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).mustChangePassword, false);
});

test('后台默认关闭，玩家登录接口不能直接读取管理数据', async t => {
  const request = await start(t, { secret: '' });
  assert.equal((await request('/')).status, 404);
  assert.equal((await request('/api/overview')).status, 404);
});

test('管理员会话、运行指标、房间概要、用户脱敏、分页与退出', async t => {
  const fixture = await createTestDb();
  t.after(() => fixture.close());
  const { db } = fixture;
  const now = Date.now();
  const users = Array.from({ length: 26 }, (_, i) => [
    `member${i}@example.test`, i === 0 ? '月_夜' : '月夜' + i, `player-${i}`, now,
  ]);
  await db.query('INSERT INTO users (email, name, game_id, created_at) VALUES ?', [users]);
  await db.execute('INSERT INTO users (name, game_id, wechat_app_id, wechat_openid, created_at) VALUES (?, ?, ?, ?, ?)',
    ['微信玩家', 'wx-player', 'wx-app', 'secret-open-id', now]);
  await db.execute('INSERT INTO users (name, game_id, created_at) VALUES (?, ?, ?)', ['已归并账号', 'merged-player', now]);
  const rooms = new Map([['ABC234', {
    code: 'ABC234', phase: 'nightWolves', gameStarted: true, gameOver: null,
    settings: { playerCount: 9 }, lastActive: now,
    players: new Map([['player-0', { seat: 1, connected: true, role: 'wolf' }]]),
  }]]);
  const secret = randomBytes(32).toString('hex');
  const request = await start(t, { db, rooms, secret });
  assert.equal((await request('/api/rooms', { headers: { Cookie: 'ww_token=player-session' } })).status, 401);
  assert.equal((await request('/api/login', { ...post({ secret }), headers: { 'Content-Type': 'application/json' } })).status, 403);
  assert.equal((await request('/api/login', post({ secret: 'wrong' }))).status, 401);
  const changedPassword = await completeSetup(request, secret);
  assert.equal((await request('/api/login', post({ secret }))).status, 401);
  const login = await request('/api/login', post({ secret: changedPassword }));
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /Path=\/admin\/api.*HttpOnly.*Secure.*SameSite=Strict/);
  assert.equal(login.headers.get('cache-control'), 'no-store');
  const cookie = setCookie.split(';')[0];
  const get = path => request('/api/' + path, { headers: { Cookie: cookie } });
  const overview = await (await get('overview')).json();
  assert.equal(overview.accounts, 27);
  assert.equal(overview.newAccounts, 27);
  assert.equal(overview.wechatAccounts, 1);
  assert.equal(overview.playing, 1);
  const roomList = await (await get('rooms')).json();
  assert.deepEqual(roomList.rooms, [{
    code: 'ABC234', status: 'playing', phase: '狼人行动', seated: 1, capacity: 9, online: 1, updatedAt: now,
  }]);
  const list = async body => (await request('/api/users', post(body, cookie))).json();
  const first = await list({});
  assert.equal(first.users.length, 25);
  assert.deepEqual(Object.keys(first.users[0]).sort(), ['createdAt', 'email', 'id', 'name', 'suspended', 'wechatLinked']);
  const next = await list({ before: first.next });
  assert.equal(next.users.length, 2);
  assert.equal(next.next, null);
  assert.equal((await list({ q: '月_' })).users[0].name, '月_夜');
  assert.equal((await list({ q: 'MEMBER0@example.test' })).users[0].email, 'm***@example.test');
  assert.equal((await request('/api/logout', post({}, cookie))).status, 200);
  assert.equal((await get('overview')).status, 401);
});

test('管理员权限、账号停用与恢复、审计和运营配置持久化', async t => {
  const fixture = await createTestDb();
  const { db } = fixture;
  const service = createServer();
  const runtime = await initSocket(service, { db, logger: false });
  await new Promise(resolve => service.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await runtime.close(); await fixture.close(); });
  const player = createAuth(db, { wechatAppId: 'wx-test', exchangeWeChatCode: async () => ({ openId: 'player-openid' }) });
  const email = 'review@example.test';
  const password = 'example-password';
  const account = await player.register(email, password, '测试玩家');
  const session = await player.authenticateToken(account.token);
  const wechat = await player.loginWeChat('valid-credential');
  const wechatSession = await player.authenticateToken(wechat.token);
  const secret = randomBytes(32).toString('hex');
  const request = await start(t, { db, runtime, secret });
  async function login(username, secret) {
    const response = await request('/api/login', post({ username, secret }));
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  const owner = await login('admin', await completeSetup(request, secret));
  const created = await request('/api/operators', post({
    username: 'reviewer', role: 'viewer', action: 'create', reason: '添加只读审核员',
  }, owner));
  assert.equal(created.status, 200);
  const reader = await login('reviewer', (await created.json()).password);
  const deleteUser = (cookie, fields = {}) => request('/api/users/delete', post({
    id: wechatSession.id, reason: '移除测试玩家', confirmed: true, ...fields,
  }, cookie));
  assert.equal((await deleteUser(reader)).status, 403);
  const operator = await request('/api/operators', post({ username: 'staff', role: 'operator', action: 'create', reason: '测试权限' }, owner));
  assert.equal((await deleteUser(await login('staff', (await operator.json()).password))).status, 403);
  assert.equal((await deleteUser(owner, { confirmed: false })).status, 400);
  assert.equal((await deleteUser(owner, { reason: '' })).status, 400);
  const userAction = (cookie, id, action, reason) => request('/api/users/action', post({ id, action, reason }, cookie));
  assert.equal((await userAction(reader, session.id, 'suspend', '验证权限限制')).status, 403);
  assert.equal((await userAction(owner, session.id, 'suspend', '')).status, 400);
  assert.equal((await userAction(owner, session.id, 'suspend', '验证邮箱登录停用')).status, 200);
  assert.equal(await player.authenticateToken(account.token), null);
  assert.equal((await player.login(email, password)).error, '账号已暂停登录');
  assert.equal((await userAction(owner, wechatSession.id, 'suspend', '验证微信快捷登录停用')).status, 200);
  assert.equal((await player.loginWeChat('valid-credential')).error, '账号已暂停登录');
  assert.equal((await deleteUser(owner)).status, 200);
  assert.equal((await deleteUser(owner)).status, 404);
  for (const [table, column] of [['users', 'id'], ['sessions', 'user_id'], ['user_suspensions', 'user_id'], ['user_avatars', 'user_id']]) {
    const [[{ count }]] = await db.execute(`SELECT COUNT(*) AS count FROM ${table} WHERE ${column} = ?`, [wechatSession.id]);
    assert.equal(count, 0, table);
  }
  const replacement = await player.loginWeChat('valid-credential');
  assert.ok(replacement.token && replacement.gameId !== wechatSession.gameId);
  assert.equal((await userAction(owner, session.id, 'restore', '恢复验证账号')).status, 200);
  const renewed = await player.login(email, password);
  assert.ok(renewed.token);
  assert.equal((await userAction(owner, session.id, 'revoke', '验证会话撤销')).status, 200);
  assert.equal(await player.authenticateToken(renewed.token), null);

  const options = { pauseCreation: true, announcement: '测试公告', board: { playerCount: 10 }, reason: '模拟维护' };
  assert.equal((await request('/api/settings', post(options, reader))).status, 403);
  assert.equal((await request('/api/settings', post(options, owner))).status, 200);
  assert.equal(runtime.getOperations().board.playerCount, 10);
  assert.deepEqual(await readOperations(db), runtime.getOperations());
  assert.equal((await request('/api/audit', { headers: { Cookie: reader } })).status, 403);
  const audit = await (await request('/api/audit', { headers: { Cookie: owner } })).json();
  assert.ok(audit.entries.some(({ actor, action, reason }) =>
    actor === 'admin' && action === 'user_suspend' && reason === '验证邮箱登录停用'));
  assert.ok(audit.entries.some(({ actor, action, target }) =>
    actor === 'admin' && action === 'user_delete' && target === String(wechatSession.id)));
  const removed = await request('/api/operators', post({ username: 'reviewer', action: 'remove', reason: '审核完成' }, owner));
  assert.equal(removed.status, 200);
  assert.equal((await request('/api/overview', { headers: { Cookie: reader } })).status, 401);
});

test('公网初始化链接允许使用默认密码，链接缺失、错误和之前的部署密钥均被拒绝', async t => {
  const fixture = await createTestDb();
  t.after(() => fixture.close());
  const secret = randomBytes(32).toString('hex');
  const setupKey = randomBytes(32).toString('hex');
  const request = await start(t, { db: fixture.db, rooms: new Map(), secret, setupKey });
  const forwarded = (password, key) => {
    const options = post({ secret: password });
    options.headers['X-Forwarded-Proto'] = 'https';
    if (key) options.headers['X-Admin-Setup-Key'] = key;
    return options;
  };
  assert.equal((await request('/api/login', forwarded('admin'))).status, 403);
  assert.equal((await request('/api/login', forwarded('admin', randomBytes(32).toString('hex')))).status, 403);
  assert.equal((await request('/api/login', forwarded(secret, setupKey))).status, 401);
  const accepted = await request('/api/login', forwarded('admin', setupKey));
  assert.equal(accepted.status, 200);
  const cookie = accepted.headers.get('set-cookie').split(';')[0];
  const password = 'Moonlight-New-Owner-2026';
  assert.equal((await request('/api/change-password', post({ password, confirmation: password }, cookie))).status, 200);
  assert.equal((await request('/api/login', forwarded('admin', setupKey))).status, 401);
  assert.equal((await request('/api/login', forwarded(password))).status, 200);
});
