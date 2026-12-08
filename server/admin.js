import { createHash, randomBytes, timingSafeEqual, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { PHASE_NAME } from '../public/js/constants.js';
import { release } from './version.js';
import { transaction } from './db.js';
import { parseOperations, readMetrics } from './operations.js';

const files = fileURLToPath(new URL('../admin/', import.meta.url));
const COOKIE = '__Secure-ww_admin';
const SETUP_MS = 10 * 60 * 1000;
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const SESSION_MS = 8 * 60 * 60 * 1000;
const WINDOW_MS = 60_000;
const PAGE_SIZE = 25;
const ACTIVE_ACCOUNT = '(email IS NOT NULL OR wechat_openid IS NOT NULL)';
const hashPassword = promisify(scrypt);
const USERNAME = /^[a-z][a-z0-9_-]{2,31}$/;
const PERMISSIONS = { owner: 2, operator: 1, viewer: 0 };
const digest = value => createHash('sha256').update(value).digest();

function roomOverview(rooms) {
  return [...rooms.values()].map(room => {
    const players = [...room.players.values()];
    return {
      code: room.code,
      status: room.gameOver ? 'finished' : room.gameStarted ? 'playing' : 'lobby',
      phase: room.gameOver ? '已结算' : PHASE_NAME[room.phase] || '大厅',
      seated: players.filter(player => player.seat != null).length,
      capacity: room.settings.playerCount,
      online: players.filter(player => player.connected).length,
      updatedAt: room.lastActive,
    };
  }).sort((a, b) => b.updatedAt - a.updatedAt);
}

function maskEmail(email) {
  if (!email) return null;
  const separator = email.lastIndexOf('@');
  return Array.from(email.slice(0, separator))[0] + '***' + email.slice(separator);
}

export function createAdminRouter({
  db, runtime, rooms = runtime?.rooms, secret = process.env.ADMIN_SECRET,
  owner = process.env.ADMIN_USERNAME || 'admin', enabled = process.env.ADMIN_ENABLED === '1',
  setupKey = process.env.ADMIN_SETUP_KEY, log = console.info,
}) {
  const router = express.Router();
  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    });
    next();
  });
  if (!secret && !enabled) {
    router.use((_req, res) => res.sendStatus(404));
    return router;
  }
  if (secret && !/^[a-f0-9]{64}$/i.test(secret)) throw new Error('ADMIN_SECRET must be a 64-character hexadecimal key');
  if (!USERNAME.test(owner)) throw new Error('ADMIN_USERNAME must match the admin username format');
  if (setupKey && !/^[a-f0-9]{64}$/i.test(setupKey)) throw new Error('ADMIN_SETUP_KEY must be a 64-character hexadecimal key');
  const defaultPassword = !!setupKey || !secret;
  const expected = digest(defaultPassword ? 'admin' : secret);
  const setupKeyHash = setupKey && digest(setupKey);
  const sessions = new Map();
  let attemptWindow = 0;
  let attempts = 0;
  let hashing = 0;

  const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/admin/api' };
  const cookie = req => /(?:^|;\s*)__Secure-ww_admin=([a-f0-9]{64})(?=;|$)/.exec(req.get('cookie') || '')?.[1];
  const reject = (res, status, error) => res.status(status).json({ error });
  const browserAction = (req, res, next) => {
    if (req.get('X-Admin-Request') !== '1') return reject(res, 403, '请求来源校验失败');
    next();
  };
  const ownerPassword = async () => {
    const [[stored]] = await db.query('SELECT salt, password_hash FROM admin_owner_password WHERE id = 1');
    return stored;
  };
  const loadSession = async (req, res, next) => {
    const token = cookie(req);
    const key = token && digest(token).toString('hex');
    const session = sessions.get(key);
    if (!session || session.expires <= Date.now()) {
      if (key) sessions.delete(key);
      return reject(res, 401, '请先登录管理后台');
    }
    if (session.role !== 'owner') {
      try {
        const [[current]] = await db.execute('SELECT role FROM admin_accounts WHERE username = ? AND password_hash = ?',
          [session.username, session.verifiedHash]);
        if (current?.role !== session.role) {
          sessions.delete(key);
          return reject(res, 401, '管理员会话已撤销');
        }
      } catch (error) { return next(error); }
    }
    if (session.mustChangePassword) {
      try {
        if (await ownerPassword()) {
          sessions.delete(key);
          return reject(res, 401, '初始密码已失效，请重新登录');
        }
      } catch (error) { return next(error); }
    }
    req.adminSession = key;
    req.admin = session;
    next();
  };

  const requireSession = (req, res, next) => loadSession(req, res, () => {
    if (req.admin.mustChangePassword) return reject(res, 403, '首次登录请先修改密码');
    next();
  });

  const handle = work => (req, res, next) => Promise.resolve().then(() => work(req, res)).catch(next);
  const json = express.json({ limit: '4kb' });
  const authorized = role => (req, res, next) => {
    if (PERMISSIONS[req.admin.role] < PERMISSIONS[role]) return reject(res, 403, '当前账号没有此权限');
    next();
  };
  const audit = (req, action, target, reason = '') => connection =>
    connection.execute('INSERT INTO admin_audit (occurred_at, actor, action, target, reason) VALUES (?, ?, ?, ?, ?)',
      [Date.now(), req.admin.username, action, String(target), reason]);
  const adminProfile = ({ username, role, mustChangePassword }) => ({ username, role, mustChangePassword });

  router.post('/api/login', browserAction, json, handle(async (req, res) => {
    const now = Date.now();
    if (now - attemptWindow >= WINDOW_MS) { attemptWindow = now; attempts = 0; }
    if (attempts >= 12 || hashing >= 4) return reject(res, 429, '尝试过多，请稍后重试');
    attempts++;
    const { username, secret: password } = req.body || {};
    if ((typeof username !== 'string' || !USERNAME.test(username)) || typeof password !== 'string' || password.length > 128) {
      return reject(res, 401, '管理员账号或密钥不正确');
    }
    let role;
    let verifiedHash;
    let mustChangePassword = false;
    if (username === owner) {
      hashing++;
      try {
        const stored = await ownerPassword();
        if (stored) {
          const hash = await hashPassword(password, stored.salt, 64);
          if (timingSafeEqual(hash, Buffer.from(stored.password_hash, 'hex'))) role = 'owner';
        } else if (timingSafeEqual(digest(password), expected)) {
          if (defaultPassword) {
            const local = LOCAL_ADDRESSES.has(req.socket.remoteAddress) && LOCAL_HOSTS.has(req.hostname) &&
              !['Forwarded', 'Via', 'X-Forwarded-For', 'X-Forwarded-Host', 'X-Forwarded-Proto'].some(header => req.get(header));
            const linkKey = req.get('X-Admin-Setup-Key');
            const authorizedLink = setupKeyHash && /^[a-f0-9]{64}$/i.test(linkKey || '') &&
              timingSafeEqual(digest(linkKey), setupKeyHash);
            if (!local && !authorizedLink) return reject(res, 403, '请从管理员初始化链接进入，或在服务器本机完成改密');
          }
          role = 'owner';
          mustChangePassword = true;
        }
      } finally { hashing--; }
    } else {
      hashing++;
      try {
        const [[account]] = await db.execute('SELECT * FROM admin_accounts WHERE username = ?', [username]);
        const hash = await hashPassword(password, account?.salt || 'unknown-admin', 64);
        if (account && timingSafeEqual(hash, Buffer.from(account.password_hash, 'hex'))) {
          verifiedHash = account.password_hash;
          role = account.role;
        }
      } finally { hashing--; }
    }
    if (!role) return reject(res, 401, '管理员账号或密钥不正确');
    const lifetime = mustChangePassword ? SETUP_MS : SESSION_MS;
    const credentials = { username, role, verifiedHash, mustChangePassword, expires: now + lifetime };
    req.admin = credentials;
    if (role !== 'owner') {
      const [[current]] = await db.execute('SELECT role FROM admin_accounts WHERE username = ? AND password_hash = ?',
        [username, verifiedHash]);
      if (!current) return reject(res, 401, '管理员账号或密钥不正确');
    }
    await audit(req, 'sign_in', username)(db);
    attempts = 0;
    for (const [id, entry] of sessions) if (entry.expires <= now) sessions.delete(id);
    const previous = cookie(req);
    if (previous) sessions.delete(digest(previous).toString('hex'));
    if (sessions.size >= 32) sessions.delete(sessions.keys().next().value);
    const token = randomBytes(32).toString('hex');
    sessions.set(digest(token).toString('hex'), credentials);
    log(JSON.stringify({ event: 'admin_sign_in', actor: username }));
    res.cookie(COOKIE, token, { ...cookieOptions, maxAge: lifetime }).json(adminProfile(credentials));
  }));
  router.get('/api/session', loadSession, (req, res) => res.json(adminProfile(req.admin)));
  router.post('/api/change-password', browserAction, loadSession, json, handle(async (req, res) => {
    if (!req.admin.mustChangePassword) return reject(res, 403, '此会话无需设置初始密码');
    const { password, confirmation } = req.body || {};
    if (typeof password !== 'string' || password.length < 12 || password.length > 128 || password !== password.trim() ||
        timingSafeEqual(digest(password), expected)) {
      return reject(res, 400, '请使用 12～128 个字符的新密码，首尾不能有空格，也不能沿用初始密码');
    }
    if (password !== confirmation) return reject(res, 400, '两次输入的密码不一致');
    if (hashing >= 4) return reject(res, 429, '操作繁忙，请稍后重试');
    const salt = randomBytes(16).toString('hex');
    hashing++;
    try {
      const hash = await hashPassword(password, salt, 64);
      await transaction(db, async connection => {
        await connection.execute('INSERT INTO admin_owner_password (id, salt, password_hash) VALUES (1, ?, ?)',
          [salt, hash.toString('hex')]);
        await audit(req, 'owner_password_set', req.admin.username)(connection);
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return reject(res, 409, '密码已被设置，请重新登录');
      throw error;
    } finally { hashing--; }
    attempts = 0;
    for (const [key, session] of sessions) if (session.mustChangePassword) sessions.delete(key);
    res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
  }));
  router.post('/api/logout', browserAction, loadSession, (req, res) => {
    sessions.delete(req.adminSession);
    res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
  });

  router.get('/api/overview', requireSession, async (_req, res, next) => {
    try {
      const [[metrics]] = await db.execute(
        `SELECT COUNT(*) AS accounts,
          COUNT(CASE WHEN created_at >= ? THEN 1 END) AS newAccounts,
          COUNT(CASE WHEN wechat_openid IS NOT NULL THEN 1 END) AS wechatAccounts,
          (SELECT COUNT(*) FROM user_suspensions) AS suspendedAccounts
          FROM users WHERE ${ACTIVE_ACCOUNT}`, [Date.now() - 24 * 60 * 60 * 1000]);
      const list = roomOverview(rooms);
      res.json({
        admin: adminProfile(_req.admin), release, database: 'ok', uptime: Math.floor(process.uptime()),
        ...metrics,
        rooms: list.length,
        playing: list.filter(room => room.status === 'playing').length,
      });
    } catch (error) { next(error); }
  });
  router.get('/api/rooms', requireSession, (_req, res) => res.json({ rooms: roomOverview(rooms) }));
  router.post('/api/users', browserAction, requireSession, express.json({ limit: '2kb' }), async (req, res, next) => {
    try {
      const query = typeof req.body?.q === 'string' ? req.body.q.trim().slice(0, 254) : '';
      const before = req.body?.before ?? null;
      if (before !== null && (!Number.isInteger(before) || before < 1 || before > 4294967295)) return reject(res, 400, '分页参数无效');
      const where = [ACTIVE_ACCOUNT];
      const params = [];
      if (before) { where.push('id < ?'); params.push(before); }
      if (query) {
        where.push("(name LIKE ? ESCAPE '!' OR email = ?)");
        params.push(query.replace(/[!%_]/g, '!$&') + '%', query.toLowerCase());
      }
      const [rows] = await db.execute(
        `SELECT id, name, email, created_at AS createdAt, wechat_openid IS NOT NULL AS wechatLinked,
         EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = users.id) AS suspended
         FROM users WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ${PAGE_SIZE + 1}`, params);
      res.json({
        users: rows.slice(0, PAGE_SIZE).map(({ email, wechatLinked, suspended, ...user }) => ({
          ...user, email: maskEmail(email), wechatLinked: !!wechatLinked, suspended: !!suspended,
        })),
        next: rows.length > PAGE_SIZE ? rows[PAGE_SIZE - 1].id : null,
      });
    } catch (error) { next(error); }
  });
  const reasonOf = req => typeof req.body?.reason === 'string' && req.body.reason.trim().slice(0, 201);
  const withReason = (req, res, next) => {
    const reason = reasonOf(req);
    if (!reason || reason.length < 2 || reason.length > 200) return reject(res, 400, '请填写 2～200 字的操作原因');
    req.adminReason = reason;
    next();
  };
  const operatorAction = [browserAction, requireSession, authorized('operator'), json, withReason];

  router.post('/api/users/delete', browserAction, requireSession, authorized('owner'), json, withReason, handle(async (req, res) => {
    const { id, confirmed } = req.body;
    if (!Number.isInteger(id) || id < 1 || id > 4294967295 || confirmed !== true) {
      return reject(res, 400, '请确认要永久删除的玩家账号');
    }
    const result = await runtime.deletePlayerAccount(id, audit(req, 'user_delete', id, req.adminReason));
    if (result.error) return reject(res, result.status, result.error);
    res.json(result);
  }));

  router.post('/api/users/action', ...operatorAction, handle(async (req, res) => {
    const { id, action } = req.body;
    if (!Number.isInteger(id) || id < 1 || id > 4294967295 || !['suspend', 'restore', 'revoke'].includes(action)) {
      return reject(res, 400, '账号或操作无效');
    }
    const mutate = () => transaction(db, async connection => {
      const [[user]] = await connection.execute(`SELECT id FROM users WHERE id = ? AND ${ACTIVE_ACCOUNT} FOR UPDATE`, [id]);
      if (!user) return { error: '账号不存在' };
      if (action === 'suspend') await connection.execute('INSERT IGNORE INTO user_suspensions VALUES (?)', [id]);
      if (action === 'restore') await connection.execute('DELETE FROM user_suspensions WHERE user_id = ?', [id]);
      if (action !== 'restore') await connection.execute('DELETE FROM sessions WHERE user_id = ?', [id]);
      await audit(req, 'user_' + action, id, req.adminReason)(connection);
      return { ok: true };
    });
    const result = action === 'restore' ? await mutate() : await runtime.dropAccountConnections(id, mutate);
    if (result.error) return reject(res, 404, result.error);
    res.json(result);
  }));
  router.post('/api/rooms/action', ...operatorAction, handle(async (req, res) => {
    const { code, action } = req.body;
    if (typeof code !== 'string' || !/^[A-Z2-9]{6}$/.test(code) || !['close', 'recover'].includes(action)) {
      return reject(res, 400, '房间或操作无效');
    }
    const result = await runtime.manageRoom(code, action, audit(req, 'room_' + action, code, req.adminReason));
    if (result.error) return reject(res, 409, result.error);
    res.json(result);
  }));
  router.get('/api/stats', requireSession, handle(async (_req, res) => res.json({ days: await readMetrics(db) })));
  router.get('/api/stats.csv', requireSession, handle(async (_req, res) => {
    const csv = (await readMetrics(db)).map(day => [day.day, day.accounts, day.started, day.finished, day.rejoined].join(','));
    res.attachment('werewolf-stats.csv').type('text/csv').send('﻿日期,新增账号,开局,结算,对局重连\r\n' + csv.join('\r\n'));
  }));
  router.get('/api/settings', requireSession, (_req, res) => res.json(runtime.getOperations()));
  router.post('/api/settings', ...operatorAction, handle(async (req, res) => {
    let settings;
    try { settings = parseOperations(req.body); }
    catch (error) { return reject(res, 400, error.message); }
    await runtime.saveOperations(settings, audit(req, 'settings_save', 'operations', req.adminReason));
    res.json(settings);
  }));
  router.get('/api/audit', requireSession, authorized('operator'), handle(async (req, res) => {
    const before = Number(req.query.before || 0);
    if (!Number.isInteger(before) || before < 0 || before > 4294967295) return reject(res, 400, '分页参数无效');
    const clause = before ? 'WHERE id < ?' : '';
    const [entries] = await db.execute(
      `SELECT id, occurred_at AS at, actor, action, target, reason FROM admin_audit ${clause} ORDER BY id DESC LIMIT 26`,
      before ? [before] : []);
    res.json({ entries: entries.slice(0, 25), next: entries.length > 25 ? entries[24].id : null });
  }));
  router.get('/api/operators', requireSession, authorized('owner'), handle(async (_req, res) => {
    const [entries] = await db.query('SELECT username, role FROM admin_accounts ORDER BY username');
    res.json({ entries: [{ username: owner, role: 'owner' }, ...entries] });
  }));
  router.post('/api/operators', browserAction, requireSession, authorized('owner'), json, withReason, handle(async (req, res) => {
    const { username, role, action } = req.body;
    if (typeof username !== 'string' || !USERNAME.test(username) || username === owner ||
        !['create', 'remove'].includes(action) || (action === 'create' && !['viewer', 'operator'].includes(role))) {
      return reject(res, 400, '管理员账号或角色无效');
    }
    let password;
    try {
      await transaction(db, async connection => {
        if (action === 'create') {
          password = randomBytes(24).toString('base64url');
          const salt = randomBytes(16).toString('hex');
          const hash = (await hashPassword(password, salt, 64)).toString('hex');
          await connection.execute('INSERT INTO admin_accounts VALUES (?, ?, ?, ?)', [username, role, salt, hash]);
        } else {
          await connection.execute('DELETE FROM admin_accounts WHERE username = ?', [username]);
        }
        await audit(req, 'operator_' + action, username, req.adminReason)(connection);
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') return reject(res, 409, '管理员账号已存在');
      throw error;
    }
    if (action === 'remove') {
      for (const [key, entry] of sessions) if (entry.username === username) sessions.delete(key);
    }
    res.json({ ok: true, ...(password && { password }) });
  }));
  router.use('/api', (_req, res) => reject(res, 404, '接口不存在'));
  router.get('/', (_req, res) => res.sendFile('index.html', { root: files }));
  router.get('/app.js', (_req, res) => res.sendFile('app.js', { root: files }));
  router.get('/style.css', (_req, res) => res.sendFile('style.css', { root: files }));
  router.use((error, _req, res, _next) => {
    if (error.status === 400 || error.status === 413) return reject(res, error.status, '请求格式或大小有误');
    console.error(JSON.stringify({ event: 'admin_request_failed', error: error.code || error.name }));
    return reject(res, 503, '暂时无法处理后台请求');
  });
  return router;
}
