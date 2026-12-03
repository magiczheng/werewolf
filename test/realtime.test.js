import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { io } from 'socket.io-client';
import { WebSocket } from 'ws';
import { initSocket } from '../server/socket.js';
import { createTestDb } from './support/mysql.js';
import { createWeChatCodeExchange } from '../server/wechat.js';

async function connect(url, token, t) {
  const peer = new WebSocket(url);
  t.after(() => peer.terminate());
  let state;
  let id = 0;
  const acks = new Map();
  peer.on('message', data => {
    const frame = JSON.parse(data);
    if (frame.type === 'event' && frame.event === 'state') state = frame.data;
    if (frame.type === 'ack') acks.get(frame.id)?.(frame.result);
  });
  await once(peer, 'open');
  peer.send(JSON.stringify({ type: 'hello', token }));
  const [hello] = await once(peer, 'message');
  assert.deepEqual(JSON.parse(hello), { type: 'ready', authenticated: Boolean(token) });
  return {
    get state() { return state; },
    close: async () => { peer.close(); await once(peer, 'close'); },
    command(event, payload = {}, { noAck = false, contextual = false } = {}) {
      if (contextual) {
        const { roomCode, gameId, phaseId } = state;
        payload = { ...payload, _context: { roomCode, gameId, phaseId, actionId: randomUUID() } };
      }
      const msg = { type: 'command', id: ++id, event, payload };
      if (noAck) {
        // Model a phone going off-network once the server has committed but before its UI consumes the response.
        return new Promise(resolve => {
          peer.once('message', data => {
            assert.equal(JSON.parse(data).type, 'event');
            peer.terminate();
            resolve(payload._context);
          });
          peer.send(JSON.stringify(msg));
        });
      }
      return new Promise(resolve => {
        acks.set(msg.id, result => { acks.delete(msg.id); resolve(result); });
        peer.send(JSON.stringify(msg));
      });
    },
  };
}

test('网页和新客户端同房；掉线恢复座位，已跨阶段的投票仍可查回执', { timeout: 8000 }, async t => {
  const fixture = await createTestDb();
  const server = createServer();
  const runtime = await initSocket(server, { db: fixture.db, logger: false });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = '127.0.0.1:' + server.address().port;
  const web = io('http://' + address, { reconnection: false });
  t.after(async () => { web.close(); await runtime.close(); await fixture.close(); });
  await once(web, 'connect');
  let webState;
  web.on('state', s => { webState = s; });
  const callWeb = (event, payload) => web.timeout(1000).emitWithAck(event, payload);
  const password = 'secret123';
  await callWeb('register', { email: 'web@realtime.test', name: '网页玩家', password });
  const { roomCode } = await callWeb('createRoom', { settings: { playerCount: 9 } });
  assert.equal((await callWeb('sit', { seat: 1 })).ok, true);

  const url = 'ws://' + address + '/realtime/v1';
  const first = await connect(url, null, t);
  const { token } = await first.command('register', { email: 'mobile@realtime.test', name: '手机玩家', password });
  assert.ok(token);
  assert.equal((await first.command('joinRoom', { code: roomCode })).ok, true);
  assert.match((await first.command('sit', { seat: 2 })).error, /上下文/);
  assert.equal((await first.command('sit', { seat: 2 }, { contextual: true })).ok, true);
  assert.equal((await callWeb('sync')).ok, true);
  assert.equal(webState.players[1].name, '手机玩家');

  // Fill the test table and use the real role-confirm and exile-vote commands.
  const room = runtime.rooms.get(roomCode);
  const onChange = room.onChange;
  room.onChange = null;
  for (let seat = 3; seat <= 9; seat++) {
    room.addPlayer('fixture' + seat, '玩家' + seat);
    room.sit('fixture' + seat, seat);
    room.setConnected('fixture' + seat, true);
  }
  room.onChange = onChange;
  assert.equal((await callWeb('startGame')).ok, true);
  assert.equal((await first.command('sync')).ok, true);
  assert.ok(first.state.me.role);
  assert.ok(first.state.players.every(player => player.role === null));
  if (first.state.phase === 'roleReveal') {
    assert.equal((await first.command('confirmRole', {}, { contextual: true })).ok, true);
    assert.equal(first.state.private.roleReady, true);
  }

  room.onChange = null;
  room._enterDayVote();
  for (const player of room.players.values()) {
    if (player.seat !== 2) assert.equal(room.exileVote(player.playerId, 0).ok, true);
  }
  room.onChange = onChange;
  await first.command('sync');
  const pending = await first.command('exileVote', { target: 0 }, { contextual: true, noAck: true });

  const restored = await connect(url, token, t);
  assert.equal((await restored.command('joinRoom', { code: roomCode })).ok, true);
  assert.equal(restored.state.me.seat, 2);
  assert.notEqual(restored.state.phaseId, pending.phaseId);
  assert.deepEqual(await restored.command('actionReceipt', pending), { ok: true, committed: true });
  assert.equal(restored.state.voteHistory.at(-1).ballots.length, 9);
  assert.match((await restored.command('exileVote', { target: 1, _context: { ...pending, actionId: randomUUID() } })).error, /阶段已变化/);
  const host = await connect(url, null, t);
  assert.ok((await host.command('login', { email: 'web@realtime.test', password })).token);
  await host.command('joinRoom', { code: roomCode });
  assert.deepEqual(await host.command('actionReceipt', pending), { ok: true, committed: false });
  await host.close();
  await restored.close();
});

test('微信快速登录通过服务端兑换凭证，重复登录保持同一游戏身份', { timeout: 8000 }, async t => {
  const fixture = await createTestDb();
  const server = createServer();
  const config = { appId: 'wx0123456789abcdef', secret: 'mock-secret' };
  const replies = new Map([
    ['first-code', { openid: 'player_OpenId', session_key: 'server-only' }],
    ['second-code', { openid: 'player_OpenId' }],
    ['other-code', { openid: 'other_OpenId' }],
    ['new-email-code', { openid: 'new_EmailOpenId' }],
    ['expired-code', { errcode: 40163 }],
  ]);
  const exchangeWeChatCode = createWeChatCodeExchange(config, async url => {
    assert.equal(url.origin + url.pathname, 'https://api.weixin.qq.com/sns/jscode2session');
    assert.equal(url.searchParams.get('secret'), config.secret);
    assert.equal(url.searchParams.get('appid'), config.appId);
    assert.equal(url.searchParams.get('grant_type'), 'authorization_code');
    return Response.json(replies.get(url.searchParams.get('js_code')) || { errcode: 40029 });
  });
  const runtime = await initSocket(server, { db: fixture.db, logger: false, auth: {
    wechatAppId: config.appId, exchangeWeChatCode,
  } });
  t.after(async () => { await runtime.close(); await fixture.close(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'ws://127.0.0.1:' + server.address().port + '/realtime/v1';
  const [a, b] = await Promise.all([connect(url, null, t), connect(url, null, t)]);
  const [first, second] = await Promise.all([
    a.command('loginWeChat', { code: 'first-code', openId: 'untrusted' }),
    b.command('loginWeChat', { code: 'second-code' }),
  ]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.gameId, second.gameId);
  assert.equal(first.name, second.name);
  assert.equal(first.email, null);
  assert.notEqual(first.token, second.token);
  assert.deepEqual(Object.keys(first).sort(), ['email', 'gameId', 'name', 'ok', 'token', 'wechatLinked']);

  const { roomCode } = await a.command('createRoom', { settings: { playerCount: 9 } });
  assert.equal((await a.command('sit', { seat: 1 }, { contextual: true })).ok, true);
  const returning = await connect(url, second.token, t);
  assert.equal((await returning.command('joinRoom', { code: roomCode })).ok, true);
  assert.equal(returning.state.me.seat, 1);

  const stranger = await connect(url, null, t);
  assert.match((await stranger.command('loginWeChat', { code: 'expired-code' })).error, /凭证已失效/);
  assert.match((await stranger.command('loginWeChat', { openId: 'player_OpenId' })).error, /凭证无效/);
  const other = await stranger.command('loginWeChat', { code: 'other-code' });
  assert.notEqual(other.gameId, first.gameId);
  const [[{ n }]] = await fixture.db.query('SELECT COUNT(*) AS n FROM users');
  assert.equal(n, 2);

  assert.equal((await a.command('getProfile')).wechatLinked, true);
  assert.match((await a.command('updateProfile', { name: '   <>' })).error, /昵称/);
  const edited = await a.command('updateProfile', { name: '  月白  ' });
  assert.equal(edited.name, '月白');
  assert.equal((await returning.command('getProfile')).name, '月白');

  const targetClient = await connect(url, null, t);
  const target = await targetClient.command('register', { email: 'bound@ww.test', password: 'secret123', name: '旧邮箱玩家' });
  const link = { mode: 'existing', email: target.email, password: 'secret123' };
  assert.match((await a.command('linkEmail', link)).error, /退出房间/);
  await returning.close();
  assert.equal((await a.command('leaveRoom', {}, { contextual: true })).ok, true);
  assert.match((await a.command('linkEmail', { ...link, password: 'wrong-password' })).error, /密码/);
  const merged = await a.command('linkEmail', link);
  assert.equal(merged.gameId, target.gameId);
  assert.equal(merged.name, '旧邮箱玩家');
  assert.equal(merged.email, target.email);
  assert.ok(merged.token && merged.token !== first.token);
  assert.equal((await a.command('getProfile')).gameId, target.gameId);
  assert.equal((await b.command('getProfile')).error, '请先登录，登录已失效');
  assert.equal((await targetClient.command('getProfile')).wechatLinked, true);
  assert.equal((await stranger.command('linkEmail', link)).error, '该邮箱账号已绑定微信');

  const fresh = await connect(url, null, t);
  const wxOnly = await fresh.command('loginWeChat', { code: 'new-email-code' });
  assert.match((await fresh.command('linkEmail', { ...link, mode: 'new' })).error, /已注册/);
  const added = await fresh.command('linkEmail', { mode: 'new', email: ' New@ww.test ', password: 'another123' });
  assert.equal(added.email, 'new@ww.test');
  assert.equal(added.gameId, wxOnly.gameId);
  assert.equal(added.name, wxOnly.name);
  const byMail = await targetClient.command('login', { email: added.email, password: 'another123' });
  assert.equal(byMail.gameId, wxOnly.gameId);
});

test('昵称审核覆盖注册、资料与房间；注销删除身份并撤销其他会话', { timeout: 8000 }, async t => {
  const fixture = await createTestDb();
  const server = createServer();
  const runtime = await initSocket(server, { db: fixture.db, logger: false, auth: {
    wechatAppId: 'wx0123456789abcdef',
    exchangeWeChatCode: async () => ({ openId: 'review_OpenId' }),
  } });
  t.after(async () => { await runtime.close(); await fixture.close(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'ws://127.0.0.1:' + server.address().port + '/realtime/v1';
  const player = await connect(url, null, t);
  const host = await connect(url, null, t);
  const email = 'review@realtime.test';
  const password = 'deleteReview432';

  assert.match((await player.command('register', { email, password, name: '赌　博' })).error, /昵称/);
  const { gameId, token } = await player.command('loginWeChat', { code: 'first-code' });
  assert.ok(token);
  assert.match((await player.command('updateProfile', { name: '裸·聊' })).error, /昵称/);
  assert.equal((await player.command('updateProfile', { name: '月白' })).name, '月白');
  assert.equal((await player.command('linkEmail', { mode: 'new', email, password })).email, email);
  const otherSession = await connect(url, token, t);
  assert.match((await player.command('createRoom', { name: '赌、球', settings: { playerCount: 9 } })).error, /昵称/);

  assert.ok((await host.command('register', { email: 'host@realtime.test', password, name: '房主' })).ok);
  const { roomCode } = await host.command('createRoom', { settings: { playerCount: 9 } });
  assert.match((await player.command('joinRoom', { code: roomCode, name: '裸聊' })).error, /昵称/);
  assert.ok((await player.command('joinRoom', { code: roomCode })).ok);
  assert.ok((await player.command('sit', { seat: 2 }, { contextual: true })).ok);

  assert.match((await player.command('deleteAccount')).error, /确认/);
  assert.ok((await player.command('deleteAccount', { confirmed: true })).ok);
  assert.match((await otherSession.command('getProfile')).error, /登录/);
  assert.equal(host.state.players[1].name, null);
  const [[saved]] = await fixture.db.execute('SELECT state FROM room_snapshots WHERE code = ?', [roomCode]);
  assert.ok(saved && !saved.state.includes(gameId) && !saved.state.includes('月白'));
  const [[{ count }]] = await fixture.db.execute('SELECT COUNT(*) AS count FROM users WHERE game_id = ?', [gameId]);
  assert.equal(count, 0);
  assert.match((await player.command('login', { email, password })).error, /错误/);
  const newAccount = await player.command('loginWeChat', { code: 'second-code' });
  assert.ok(newAccount.gameId && newAccount.gameId !== gameId);
});
