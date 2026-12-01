import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { io } from 'socket.io-client';
import { WebSocket } from 'ws';
import { initSocket } from '../server/socket.js';
import { createTestDb } from './support/mysql.js';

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
