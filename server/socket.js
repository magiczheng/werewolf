// Shared game commands, room registry, durable snapshots and delivery receipts.
import { randomInt } from 'node:crypto';
import { isIP } from 'node:net';
import { Server } from 'socket.io';
import { Room, buildSettings } from './engine.js';
import { ROOM_IDLE_TTL, SKIP_ROLE_REVEAL, TRUSTED_PROXIES, MAX_ROOMS } from './config.js';
import { transaction } from './db.js';
import { createAuth } from './auth.js';
import { prepareAvatar, writeAvatar } from './avatars.js';
import { nicknameAllowed, NICKNAME_REJECTED, sanitizeName } from './nickname.js';
import { createRoomStore, serializeRoom, restoreRoom } from './roomStore.js';
import { readOperations, recordMetrics } from './operations.js';
import { initRealtime } from './realtime.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
class ClientError extends Error {}

const AUTH_EVENTS = new Set(['login', 'register', 'loginWeChat']);
const normalizeIP = ip => String(ip || '').replace(/^::ffff:/, '');
export function clientIP(socket, trustedProxies = TRUSTED_PROXIES) {
  const trusted = new Set(trustedProxies.map(normalizeIP));
  let peer = normalizeIP(socket.request?.socket?.remoteAddress || socket.handshake.address);
  const chain = String(socket.handshake.headers?.['x-forwarded-for'] || '').split(',').map(s => normalizeIP(s.trim()));
  while (trusted.has(peer) && chain.length) {
    const next = chain.pop();
    if (!isIP(next)) break;
    peer = next;
  }
  return peer;
}

export async function initSocket(server, opts) {
  const database = opts.db;
  const auth = createAuth(database, opts.auth || {});
  const store = createRoomStore(database);
  const rooms = new Map();
  const roomSockets = new Map();
  const connections = new Set();
  const limits = new Map();
  const takeoverNotified = new Map();
  let batch = null;
  let closing = false;
  let roomQueue = Promise.resolve();
  let operations = await readOperations(database);

  // The engine mutates memory synchronously. Keep all commands, disconnects and
  // ticks ordered until their MySQL writes commit, including across sockets.
  function ordered(work) {
    const result = roomQueue.then(work);
    roomQueue = result.catch(() => {});
    return result;
  }

  function log(event, data = {}, level = 'info') {
    if (opts.logger === false) return;
    (level === 'error' ? console.error : console.log)(JSON.stringify({ level, event, ...data }));
  }
  function limited(key, max, interval = 60000) {
    const now = Date.now();
    if (limits.size > 5000) {
      for (const [k, v] of limits) if (now - v.start >= interval) limits.delete(k);
      if (limits.size > 5000 && !limits.has(key)) return true;
    }
    let entry = limits.get(key);
    if (!entry || now - entry.start >= interval) { entry = { start: now, count: 0 }; limits.set(key, entry); }
    return ++entry.count > max;
  }
  const getRoom = code => rooms.get(String(code || '').trim().toUpperCase());
  const roomOf = socket => getRoom(socket.data.roomCode);
  const hasConnections = code => [...(roomSockets.get(code) || [])].some(s => s.connected);
  function broadcast(room) {
    for (const socket of roomSockets.get(room.code) || []) {
      if (socket.connected && socket.data.user?.gameId === socket.data.playerId) {
        socket.emit('state', room.snapshot(socket.data.playerId));
      }
    }
  }
  function changed(room) {
    if (!batch) throw new Error('Room changes require a transaction');
    batch.dirty.add(room.code);
  }
  function removeBinding(socket) {
    const code = socket.data.roomCode;
    const set = roomSockets.get(code);
    set?.delete(socket);
    if (set?.size === 0) roomSockets.delete(code);
  }
  function setBinding(socket, code, pid) {
    if (code) {
      if (!roomSockets.has(code)) roomSockets.set(code, new Set());
      roomSockets.get(code).add(socket);
    }
    socket.data.roomCode = code;
    socket.data.playerId = pid;
  }
  function rememberBinding(socket) {
    if (!batch.bindings.has(socket)) batch.bindings.set(socket, [socket.data.roomCode, socket.data.playerId]);
  }
  async function commitRooms(affected, work, extra) {
    const before = new Map(affected.filter(Boolean).map(room => [room.code, serializeRoom(room)]));
    const previousGames = new Map(affected.filter(Boolean).map(room => [room.code, {
      id: room.gameId, started: room.gameStarted, finished: !!room.gameOver,
    }]));
    const changes = { dirty: new Set(), bindings: new Map(), rejoined: 0 };
    batch = changes;
    let result;
    try {
      result = work();
      batch = null;
      if (changes.dirty.size || extra) {
        await transaction(database, async connection => {
          let started = 0;
          let finished = 0;
          for (const code of changes.dirty) {
            const room = rooms.get(code);
            if (room) {
              const previous = previousGames.get(code);
              const sameGame = previous?.id === room.gameId;
              if (room.gameStarted && (!sameGame || !previous.started)) started++;
              if (room.gameOver && (!sameGame || !previous.finished)) finished++;
              await store.save(room, connection);
            } else await store.remove(code, connection);
          }
          await recordMetrics(connection, { started, finished, rejoined: changes.rejoined });
          if (extra) await extra(connection);
        });
      }
    } catch (error) {
      for (const code of changes.dirty) {
        if (before.has(code)) rooms.set(code, restoreRoom(before.get(code), changed, { disconnected: false }));
        else rooms.delete(code);
      }
      for (const [socket, [code, pid]] of changes.bindings) {
        removeBinding(socket);
        setBinding(socket, code, pid);
      }
      throw error;
    } finally { batch = null; }
    for (const code of changes.dirty) {
      const room = rooms.get(code);
      if (room) broadcast(room);
      else takeoverNotified.delete(code);
    }
    return result;
  }
  for (const room of await store.load(changed)) {
    if (Date.now() - room.lastActive > ROOM_IDLE_TTL) {
      await store.remove(room.code);
      continue;
    }
    rooms.set(room.code, room);
    // Older releases waited for PK candidates as well.
    if (room.phase === 'votePk' && room._allVoted()) await commitRooms([room], () => room._maybeComplete());
  }
  const io = new Server(server, { maxHttpBufferSize: 32768, serveClient: true });
  function detach(socket, { remove = false } = {}) {
    const room = roomOf(socket);
    const code = socket.data.roomCode;
    const pid = socket.data.playerId;
    const set = roomSockets.get(code);
    rememberBinding(socket);
    removeBinding(socket);
    setBinding(socket, null, null);
    if (!room || !pid) return;
    const another = [...(set || [])].some(s => s.connected && s.data.playerId === pid);
    if (!another) {
      room.setConnected(pid, false);
      if (remove && (!room.gameStarted || room.gameOver)) room.leave(pid);
    }
    if (!room.players.size) { rooms.delete(code); changed(room); }
  }
  function attach(socket, room, pid) {
    rememberBinding(socket);
    setBinding(socket, room.code, pid);
    room.players.get(pid).avatarKey = socket.data.user.avatarKey;
    room.setConnected(pid, true);
  }
  async function updateRoomAvatars(pid, key, persist) {
    const affected = [...rooms.values()].filter(room => room.players.has(pid) && (room.players.get(pid).avatarKey || null) !== key);
    await commitRooms(affected, () => {
      for (const room of affected) {
        room.players.get(pid).avatarKey = key;
        changed(room);
      }
    }, persist);
  }
  async function invalidate(token) {
    await invalidateSessions([token], true);
  }
  async function invalidateSessions(tokens, remove = false) {
    if (!tokens.length) return;
    const revoked = new Set(tokens);
    const matches = [...connections].filter(socket => revoked.has(socket.data.token));
    try {
      await commitRooms(matches.map(roomOf), () => {
        for (const socket of matches) detach(socket, { remove });
      });
    } finally {
      for (const socket of matches) {
        socket.data.user = null;
        socket.data.token = null;
        socket.emit('sessionExpired');
      }
    }
  }
  async function deleteAccount(user, requestingSocket, audit) {
    const pid = user.gameId;
    const affected = [...rooms.values()].filter(room => room.players.has(pid) || room.departedPlayers.has(pid));
    if (affected.some(room => room.gameStarted && !room.gameOver)) {
      throw new ClientError('请等当前对局结束后再注销账号');
    }
    const matches = [...connections].filter(socket => socket.data.user?.gameId === pid);
    await commitRooms(affected, () => {
      for (const socket of matches) detach(socket);
      for (const room of affected) {
        const { seat, name } = room.players.get(pid) || room.departedPlayers.get(pid);
        const names = new Set([name, user.name]);
        if (seat) {
          for (const round of room.voteHistory) {
            if (round.namesBySeat?.[seat]) {
              names.add(round.namesBySeat[seat]);
              round.namesBySeat[seat] = '已注销玩家';
            }
          }
        }
        for (const row of [...room.news, ...room.history, ...room.privateHistory]) {
          for (const nickname of names) {
            if (!nickname) continue;
            if (row.text === '房主已移交给 ' + nickname) row.text = '房主已移交给 已注销玩家';
            if (seat) row.text = row.text.replaceAll(`${nickname}（${seat}号）`, `已注销玩家（${seat}号）`);
          }
        }
        for (const key of room.receipts.keys()) {
          if (key.startsWith(room.gameId + ':' + pid + ':')) room.receipts.delete(key);
        }
        apply(room.leave(pid));
        room.departedPlayers.delete(pid);
        changed(room);
        if (!room.players.size) rooms.delete(room.code);
      }
    }, async connection => {
      // Foreign keys also remove sessions, the thumbnail and any suspension.
      const [result] = await connection.execute('DELETE FROM users WHERE id = ? AND game_id = ?', [user.id, pid]);
      if (!result.affectedRows) throw new ClientError('账号已注销，请重新登录');
      if (audit) await audit(connection);
    });
    for (const socket of matches) {
      socket.data.user = null;
      socket.data.token = null;
      if (socket !== requestingSocket) socket.emit('sessionExpired');
    }
  }
  function requireRoom(socket) {
    const room = roomOf(socket);
    if (!room) throw new ClientError('不在房间中');
    if (!room.players.has(socket.data.playerId) || socket.data.user?.gameId !== socket.data.playerId) throw new ClientError('身份无效，请重新进入房间');
    return room;
  }
  function maySwitch(socket, target) {
    const old = roomOf(socket);
    if (old && old !== target && old.gameStarted && !old.gameOver) throw new ClientError('当前对局尚未结束，请保留本局座位');
  }
  function apply(result) { if (result?.error) throw new ClientError(result.error); return result || { ok: true }; }
  function roomNickname(input, fallback) {
    const name = sanitizeName(input) || fallback;
    if (!nicknameAllowed(name)) throw new ClientError(NICKNAME_REJECTED);
    return name;
  }

  const commands = {
    createRoom(socket, payload) {
      if (operations.pauseCreation) throw new ClientError('当前暂停创建房间，已有房间仍可加入');
      maySwitch(socket);
      if (limited('create:' + socket.data.user.gameId, 6)) throw new ClientError('创建房间过于频繁');
      if (rooms.size >= (opts.maxRooms || MAX_ROOMS)) throw new ClientError('房间数量已达上限，请稍后再试');
      let settings;
      const input = payload.settings || operations.board || {};
      const defaults = !input.roles && +input.playerCount === operations.board?.playerCount ? operations.board.roles : undefined;
      try { settings = buildSettings({ ...input, roles: input.roles || defaults }); } catch (error) { throw new ClientError(error.message); }
      detach(socket, { remove: true });
      let code;
      do { code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join(''); } while (rooms.has(code));
      const room = new Room({ code, settings, hostPlayerId: socket.data.user.gameId,
        hostName: roomNickname(payload.name, socket.data.user.name), onChange: changed, skipRoleReveal: SKIP_ROLE_REVEAL });
      rooms.set(code, room);
      attach(socket, room, socket.data.user.gameId);
      changed(room);
      log('room_created', { roomCode: code });
      return { ok: true, roomCode: code };
    },
    joinRoom(socket, payload) {
      const room = getRoom(payload.code);
      if (!room) throw new ClientError('房间不存在');
      maySwitch(socket, room);
      const pid = socket.data.user.gameId;
      // Validate admission before detaching from the current room.
      if (!room.players.has(pid)) {
        if (room.gameStarted) throw new ClientError('游戏已开始，无法加入');
        if (room._joinedPlayerCount() >= room.settings.playerCount) throw new ClientError('房间已满');
      }
      if (roomOf(socket) !== room) detach(socket, { remove: true });
      if (!room.players.has(pid)) apply(room.addPlayer(pid, roomNickname(payload.name, socket.data.user.name)));
      else if (!room.gameStarted && sanitizeName(payload.name)) {
        room.players.get(pid).name = roomNickname(payload.name, room.players.get(pid).name);
      }
      const player = room.players.get(pid);
      if (room.gameStarted && !room.gameOver && !player.connected && player.disconnectedAt) batch.rejoined++;
      attach(socket, room, pid);
      changed(room);
      return { ok: true };
    },
    sync(socket) { const room = roomOf(socket); if (room) socket.emit('state', room.snapshot(socket.data.playerId)); return { ok: true }; },
    actionReceipt(socket, payload) {
      const room = requireRoom(socket);
      const key = receiptKey(room, socket.data.user.gameId, payload);
      return { ok: true, committed: room.receipts.has(key) };
    },
    leaveRoom(socket) {
      const room = roomOf(socket);
      if (room?.gameStarted && !room.gameOver) throw new ClientError('对局进行中，请保留座位；离线后可重新登录回到本局');
      detach(socket, { remove: true });
      return { ok: true };
    },
    sit: (s, p) => requireRoom(s).sit(s.data.playerId, Number(p.seat)),
    standUp: s => requireRoom(s).standUp(s.data.playerId),
    startGame(s) {
      const room = requireRoom(s);
      if (s.data.playerId !== room.hostPlayerId && s.data.playerId !== room.judgePlayerId) throw new ClientError('只有房主/法官可以开始游戏');
      return room.start();
    },
    restart: s => requireRoom(s).resetGame(s.data.playerId),
    confirmRole: s => requireRoom(s).roleConfirm(s.data.playerId),
    nightAction: (s, p) => requireRoom(s).submitNightAction(s.data.playerId, p),
    blast: (s, p) => requireRoom(s).blast(s.data.playerId, Number(p.target)),
    declare: (s, p) => requireRoom(s).setDeclaration(s.data.playerId, !!p.onPodium),
    sheriffVote: (s, p) => requireRoom(s).sheriffVote(s.data.playerId, Number(p.target)),
    exileVote: (s, p) => requireRoom(s).exileVote(s.data.playerId, Number(p.target)),
    handoff: (s, p) => requireRoom(s).sheriffHandoff(s.data.playerId, p),
    shoot: (s, p) => requireRoom(s).hunterShoot(s.data.playerId, Number(p.target)),
    setSpeaker: (s, p) => requireRoom(s).setSpeaker(s.data.playerId, Number(p.seat)),
    finishSpeech: s => requireRoom(s).finishSpeech(s.data.playerId),
    endPhase: s => requireRoom(s).endPhase(s.data.playerId),
    judge: (s, p) => requireRoom(s).judgeCommand(s.data.playerId, p.cmd, p),
    transferHost: (s, p) => requireRoom(s).transferHost(s.data.playerId, p.playerId),
    claimHost: s => requireRoom(s).claimHost(s.data.playerId),
    recoverOffline: s => requireRoom(s).recoverOffline(s.data.playerId),
    removeOffline(s, p) {
      const room = requireRoom(s);
      if (s.data.playerId !== room.hostPlayerId || room.gameStarted) throw new ClientError('仅大厅房主可移除离线成员');
      const target = room.players.get(p.playerId);
      if (!target || target.connected || !target.disconnectedAt || Date.now() - target.disconnectedAt < 60000) throw new ClientError('成员离线满 60 秒后才能移除');
      return room.leave(p.playerId);
    },
  };

  function receiptKey(room, playerId, context) {
    if (!room || context.roomCode !== room.code) throw new ClientError('对局已变化，请刷新后重新操作');
    if (typeof context.gameId !== 'string' || context.gameId.length > 80 ||
        typeof context.actionId !== 'string' || !context.actionId.length || context.actionId.length > 80) {
      throw new ClientError('操作编号无效');
    }
    return context.gameId + ':' + playerId + ':' + context.actionId;
  }

  function connect(socket) {
    connections.add(socket);
    const token = socket.handshake.auth?.token || null;
    socket.data = { roomCode: null, playerId: null, user: null, token };
    const ready = ordered(async () => {
      socket.data.user = await auth.authenticateToken(token);
      return !!socket.data.user;
    });
    let queue = ready.catch(() => false);
    let pending = 0;
    const fail = (cb, error) => { if (typeof cb === 'function') cb({ error }); };
    const on = (event, handler) => socket.on(event, (...args) => {
      const cb = typeof args.at(-1) === 'function' ? args.pop() : null;
      const payload = args[0] ?? {};
      if (pending >= 32) return fail(cb, '操作过于频繁，请稍后再试');
      pending++;
      queue = queue.then(async () => {
        if (!socket.connected || closing) return;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail(cb, '请求格式无效');
        if (AUTH_EVENTS.has(event)) {
          const ip = clientIP(socket, opts.trustedProxies || TRUSTED_PROXIES);
          let res;
          if (event === 'loginWeChat') res = await auth.loginWeChat(payload.code, ip, payload.nickname);
          else if (event === 'login') res = await auth.login(payload.email, payload.password, ip);
          else res = await auth.register(payload.email, payload.password, payload.name, ip, payload.code);
          if (res.error) return fail(cb, res.error);
          try {
            await ordered(async () => {
              if (!socket.connected || closing) { await auth.logout(res.token); return; }
              const user = await auth.authenticateToken(res.token);
              if (!user) throw new ClientError('登录已失效，请重新登录');
              await commitRooms([roomOf(socket)], () => detach(socket, { remove: true }));
              socket.data.user = user;
              socket.data.token = res.token;
              if (cb) cb({ ok: true, ...res });
            });
          } catch (error) {
            await auth.logout(res.token).catch(() => {});
            throw error;
          }
          return;
        }

        if (event === 'getAuthOptions') {
          if (cb) cb({ ok: true, emailVerification: auth.emailVerification, emailAccountSettings: auth.emailVerification, passwordChange: true });
          return;
        }
        if (event === 'requestEmailCode' || event === 'resetPassword' || event === 'changePassword' || event === 'verifyEmail' || event === 'changeEmail') {
          const ip = clientIP(socket, opts.trustedProxies || TRUSTED_PROXIES);
          const token = socket.data.token;
          const needsUser = event === 'changeEmail' || event === 'changePassword' || event === 'verifyEmail' ||
            (event === 'requestEmailCode' && ['link', 'verify', 'changeEmail'].includes(payload.purpose));
          const user = needsUser ? await auth.authenticateToken(token) : null;
          if (needsUser && !user) return fail(cb, '请先登录，登录已失效');
          if (event === 'verifyEmail' && limited('verify:' + user.id, 12)) return fail(cb, '操作过于频繁，请稍后再试');
          let result;
          if (event === 'requestEmailCode') result = await auth.requestEmailCode(payload.purpose, payload.email, user, ip);
          if (event === 'verifyEmail') result = await auth.verifyEmail(user, payload.code, token);
          if (event === 'changeEmail') result = await auth.changeEmail(user, token, payload.email, payload.currentPassword, payload.code, ip);
          if (event === 'changePassword') {
            result = payload.code === undefined
              ? await auth.changePassword(user, token, payload.currentPassword, payload.password, ip)
              : await auth.resetPassword(user.email, payload.code, payload.password, ip, { user, token });
          }
          if (event === 'resetPassword') result = await auth.resetPassword(payload.email, payload.code, payload.password, ip);
          if (result.error) return fail(cb, result.error);
          const { revokedTokens = [], ...response } = result;
          if (revokedTokens.length) {
            await ordered(() => invalidateSessions(revokedTokens)).catch(error => {
              log('room_detach_failed_after_password_change', { reason: error.code || error.name }, 'error');
            });
          }
          if (cb) cb({ ok: true, ...response });
          return;
        }

        await ordered(async () => {
          if (!socket.connected || closing) return;
          const user = await auth.authenticateToken(socket.data.token);
          if (!user) {
            if (socket.data.token) await invalidate(socket.data.token);
            return fail(cb, '请先登录，登录已失效');
          }
          socket.data.user = user;
          if (limited('event:' + user.gameId, 300)) return fail(cb, '操作过于频繁，请稍后再试');
          if (event === 'logout') {
            await auth.logout(socket.data.token);
            await invalidate(socket.data.token);
            if (cb) cb({ ok: true });
            return;
          }
          if (event === 'deleteAccount') {
            if (payload.confirmed !== true) return fail(cb, '请先确认注销');
            await deleteAccount(user, socket);
            if (cb) cb({ ok: true });
            return;
          }

          if (event === 'setAvatar') {
            if (limited('avatar:' + user.gameId, 12)) return fail(cb, '头像修改过于频繁，请稍后再试');
            const avatar = prepareAvatar(payload.pixels);
            if (!avatar && payload.pixels !== null) return fail(cb, '头像格式无效，请重新选择');
            const avatarKey = avatar?.key || null;
            await updateRoomAvatars(user.gameId, avatarKey, connection => writeAvatar(connection, user.id, avatar));
            if (cb) cb({ ok: true, avatarKey });
            return;
          }

          if (event === 'getProfile' || event === 'updateProfile' || event === 'linkEmail') {
            let result = { name: user.name, email: user.email, gameId: user.gameId, wechatLinked: !!user.wechatLinked, avatarKey: user.avatarKey, emailVerified: user.emailVerified };
            if (event === 'updateProfile') {
              if (Object.hasOwn(payload, 'avatarPixels')) {
                if (limited('avatar:' + user.gameId, 12)) return fail(cb, '头像修改过于频繁，请稍后再试');
                const avatar = prepareAvatar(payload.avatarPixels);
                if (!avatar) return fail(cb, '头像格式无效，请重新选择');
                await updateRoomAvatars(user.gameId, avatar.key, async connection => {
                  result = await auth.updateProfile(user, payload.name, connection);
                  if (result.error) throw new ClientError(result.error);
                  await writeAvatar(connection, user.id, avatar);
                  result.avatarKey = avatar.key;
                });
              } else result = await auth.updateProfile(user, payload.name);
            }
            if (event === 'linkEmail') {
              if (payload.mode === 'existing' && (roomOf(socket) || [...rooms.values()].some(room => !room.gameOver && room.players.has(user.gameId)))) {
                return fail(cb, '请退出房间，或等当前对局结束后再绑定已有邮箱');
              }
              const ip = clientIP(socket, opts.trustedProxies || TRUSTED_PROXIES);
              result = await auth.linkEmail(user, payload.mode, payload.email, payload.password, ip, payload.code);
              if (result.token) {
                // Binding takes place outside active rooms, so only the session switches.
                socket.data.token = result.token;
                socket.data.user = null;
                if (user.avatarKey) {
                  await updateRoomAvatars(user.gameId, null);
                  await updateRoomAvatars(result.gameId, result.avatarKey);
                }
              }
            }
            if (result.error) return fail(cb, result.error);
            if (cb) cb({ ok: true, ...result });
            return;
          }

          const room = roomOf(socket);
          const context = payload._context;
          const contextual = !['createRoom', 'joinRoom', 'sync', 'actionReceipt'].includes(event);
          if (contextual && !context && socket.handshake.auth?.protocol === 2) return fail(cb, '缺少操作上下文，请刷新页面');
          let key;
          if (contextual && context) {
            key = receiptKey(room, user.gameId, context);
            const receipt = room.receipts.get(key);
            if (receipt) { if (cb) cb(receipt); return; }
            if (context.gameId !== room.gameId) return fail(cb, '对局已变化，请刷新后重新操作');
            if (context.phaseId !== room.phaseId) return fail(cb, '阶段已变化，请根据当前页面重新操作');
          }
          if (event === 'sync' || event === 'actionReceipt') {
            const result = apply(handler(socket, payload));
            if (cb) cb(result);
            return;
          }
          const result = await commitRooms([room, event === 'joinRoom' ? getRoom(payload.code) : null], () => {
            const applied = apply(handler(socket, payload));
            if (key) {
              room.receipts.set(key, applied);
              while (room.receipts.size > 256) room.receipts.delete(room.receipts.keys().next().value);
              changed(room);
            }
            return applied;
          });
          if (cb) cb(result);
        });
      }).catch(error => {
        log('command_failed', { command: event, roomCode: socket.data.roomCode,
          message: error.code || (error instanceof ClientError ? error.message : error.name) }, 'error');
        fail(cb, error instanceof ClientError ? error.message : '服务器内部错误');
      }).finally(() => { pending--; });
    });
    for (const event of AUTH_EVENTS) on(event);
    on('logout');
    on('deleteAccount');
    on('getProfile');
    on('updateProfile');
    on('setAvatar');
    on('linkEmail');
    on('getAuthOptions');
    on('requestEmailCode');
    on('verifyEmail');
    on('changeEmail');
    on('changePassword');
    on('resetPassword');
    for (const [event, handler] of Object.entries(commands)) on(event, handler);
    socket.on('disconnect', () => {
      connections.delete(socket);
      void ordered(() => commitRooms([roomOf(socket)], () => detach(socket))).catch(error => {
        log('disconnect_failed', { roomCode: socket.data.roomCode, error: error.code || error.name }, 'error');
      });
    });
    return ready;
  }
  io.on('connection', socket => {
    void connect(socket).catch(() => socket.disconnect(true));
  });
  const closeRealtime = initRealtime(server, connect);

  function sweep() {
    return ordered(async () => {
      if (closing) return;
      for (const [code, room] of rooms) {
        try {
          if (room.phaseState.masked && room.phaseState.maskUntil <= Date.now()) {
            await commitRooms([room], () => room.tick());
          }
          const host = room.players.get(room.hostPlayerId);
          if (host && !host.connected && host.disconnectedAt && Date.now() - host.disconnectedAt >= 60000 && takeoverNotified.get(code) !== host.disconnectedAt) {
            takeoverNotified.set(code, host.disconnectedAt);
            broadcast(room);
          }
          if (!hasConnections(code) && Date.now() - room.lastActive > ROOM_IDLE_TTL) {
            await commitRooms([room], () => { rooms.delete(code); changed(room); });
          }
        } catch (error) { log('room_tick_failed', { roomCode: code, error: error.code || error.name }, 'error'); }
      }
    });
  }
  let sweeping = false;
  const timer = setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    void sweep().finally(() => { sweeping = false; });
  }, 1000).unref();
  function stop() { closing = true; clearInterval(timer); }
  server.once('close', stop);
  return {
    io, rooms, roomSockets, sweep,
    getOperations: () => operations,
    saveOperations: (settings, audit) => ordered(async () => {
      await transaction(database, async connection => {
        await connection.execute(
          'INSERT INTO operation_settings (id, value) VALUES (1, ?) AS updated ON DUPLICATE KEY UPDATE value = updated.value',
          [JSON.stringify(settings)]);
        await audit(connection);
      });
      operations = settings;
    }),
    manageRoom: (code, action, audit) => ordered(async () => {
      const room = getRoom(code);
      if (!room) return { error: '房间已不存在' };
      if (action === 'close' && (hasConnections(code) || (room.gameStarted && !room.gameOver))) {
        return { error: '只能关闭无人在线且没有进行中对局的房间' };
      }
      if (action === 'recover' && (!room.gameStarted || room.gameOver)) return { error: '没有进行中的对局' };
      try {
        return await commitRooms([room], () => {
          if (action === 'recover') return apply(room.recoverOffline(room.hostPlayerId, Date.now(), '管理员'));
          rooms.delete(code);
          changed(room);
          return { ok: true };
        }, audit);
      } catch (error) {
        if (error instanceof ClientError) return { error: error.message };
        throw error;
      }
    }),
    deletePlayerAccount: (id, audit) => ordered(async () => {
      const [[user]] = await database.execute('SELECT id, name, game_id AS gameId FROM users WHERE id = ? AND (email IS NOT NULL OR wechat_openid IS NOT NULL)', [id]);
      if (!user) return { status: 404, error: '玩家账号不存在' };
      try {
        await deleteAccount(user, null, audit);
        return { ok: true };
      } catch (error) {
        if (error instanceof ClientError) return { status: 409, error: error.message };
        throw error;
      }
    }),
    dropAccountConnections: (id, mutate) => ordered(async () => {
      const result = await mutate();
      if (!result.error) {
        for (const socket of [...connections]) {
          if (socket.data.user?.id === id) {
            socket.emit('sessionExpired');
            socket.disconnect(true);
          }
        }
      }
      return result;
    }),
    close: async () => {
      stop();
      await closeRealtime();
      await io.close();
      await roomQueue;
    },
  };
}
