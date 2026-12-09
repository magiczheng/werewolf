import { promisify } from 'node:util';
import { scrypt, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { MIN_PASSWORD_LENGTH, AUTH_RATE_LIMIT, SESSION_TTL_MS } from './config.js';
import { transaction } from './db.js';
import { createEmailChallenges, validEmail } from './email.js';
import { nicknameAllowed, NICKNAME_REJECTED, sanitizeName } from './nickname.js';
export { sanitizeName } from './nickname.js';

const scryptAsync = promisify(scrypt);
const BAD_LOGIN = { error: '邮箱或密码错误' };
const TAKEN_EMAIL = { error: '该邮箱已注册，请直接登录' };
const SUSPENDED = { error: '账号已暂停登录' };
export async function isSuspended(connection, id) {
  const [[row]] = await connection.execute('SELECT user_id FROM user_suspensions WHERE user_id = ?', [id]);
  return !!row;
}

const RATE_ERROR = { error: '操作过于频繁，请稍后再试' };
const EMAIL_UNAVAILABLE = { error: '邮箱验证服务暂未开通' };
const RESET_ERROR = { error: '邮箱或验证码无效，或验证码已过期' };
const RESET_SENT = { message: '如果该邮箱已验证，验证码将发送至该邮箱' };

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function createAuth(db, opts = {}) {
  const minPw = opts.minPasswordLength ?? MIN_PASSWORD_LENGTH;
  const rateLimit = opts.rateLimit ?? AUTH_RATE_LIMIT;
  const ttlMs = opts.sessionTtlMs ?? SESSION_TTL_MS;
  const maxHashing = opts.maxHashing ?? 4;
  const challenges = opts.email && createEmailChallenges(db, opts.email);
  const attempts = new Map();
  let hashing = 0;
  let wechatPending = 0;
  let lastPrune = 0;
  let emailsPending = 0;

  function checkRate(key, limit = rateLimit, interval = 60000) {
    const now = Date.now();
    if (attempts.size >= 5000) {
      for (const [k, value] of attempts) if (now >= value.until) attempts.delete(k);
      if (attempts.size >= 5000 && !attempts.has(key)) return false;
    }
    const attempt = attempts.get(key);
    if (!attempt || now >= attempt.until) {
      attempts.set(key, { count: 1, until: now + interval });
      return true;
    }
    return ++attempt.count <= limit;
  }

  async function findEmail(email) {
    const [[user]] = await db.execute('SELECT * FROM users WHERE email = ?', [email]);
    return user;
  }

  const profile = user => ({ name: user.name, email: user.email, gameId: user.game_id, wechatLinked: !!user.wechat_openid });

  async function verified(connection, user) {
    if (!user.email) return false;
    const [[row]] = await connection.execute('SELECT user_id FROM verified_emails WHERE user_id = ? AND email = ?', [user.id, user.email]);
    return !!row;
  }

  async function markVerified(connection, id, email) {
    const now = Date.now();
    await connection.execute(
      'INSERT INTO verified_emails (user_id, email, verified_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE email = ?, verified_at = ?',
      [id, email, now, email, now]);
  }

  async function accountProfile(connection, user) {
    const [[avatar]] = await connection.execute('SELECT avatar_key FROM user_avatars WHERE user_id = ?', [user.id]);
    const result = { ...profile(user), avatarKey: avatar?.avatar_key || null };
    if (challenges) result.emailVerified = await verified(connection, user);
    return result;
  }

  async function issue(connection, user) {
    if (await isSuspended(connection, user.id)) return SUSPENDED;
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    await connection.execute('INSERT INTO sessions (token, user_id, created_at, last_seen) VALUES (?, ?, ?, ?)',
      [token, user.id, now, now]);
    return { token, ...await accountProfile(connection, user) };
  }

  const validPassword = password => typeof password === 'string' && password.length >= minPw && password.length <= 128;
  const matchHash = (user, hash) => !!user?.pass_hash && timingSafeEqual(Buffer.from(user.pass_hash, 'hex'), hash);

  async function withEmailHash(email, password, ip, work, rateKey) {
    const normalized = normalizeEmail(email);
    if ((ip && !checkRate('ip:' + ip)) || (rateKey && !checkRate(rateKey)) || !checkRate('account:' + normalized)) return RATE_ERROR;
    if (!validEmail(normalized)) return { error: '邮箱格式不正确' };
    if (!validPassword(password)) return { error: `密码长度需为 ${minPw}~128 位` };
    if (hashing >= maxHashing) return { error: '登录繁忙，请稍后重试' };
    hashing++;
    try { return await work(normalized); }
    finally { hashing--; }
  }

  async function emailAuth(kind, email, password, name, ip, code) {
    return withEmailHash(email, password, ip, async normalized => {
      const user = await findEmail(normalized);
      if (kind === 'register' && user) return TAKEN_EMAIL;
      const salt = user?.pass_salt || randomBytes(16).toString('hex');
      const hash = await scryptAsync(password, salt, 64);
      if (kind === 'login') {
        if (!matchHash(user, hash)) return BAD_LOGIN;
        return await transaction(db, async connection => {
          const [[current]] = await connection.execute('SELECT * FROM users WHERE id = ? FOR UPDATE', [user.id]);
          if (current?.email !== normalized || current.pass_hash !== user.pass_hash) return { error: '登录信息已更新，请重新登录' };
          return issue(connection, current);
        });
      }
      const cleanName = sanitizeName(name);
      if (cleanName && !nicknameAllowed(cleanName)) return { error: NICKNAME_REJECTED };
      const gameId = randomUUID();
      const defaultName = '玩家' + gameId.slice(0, 6).toUpperCase();
      return await transaction(db, async connection => {
        if (challenges) {
          const failure = await challenges.consume(connection, normalized, 'register', 0, code);
          if (failure) return failure;
        }
        let insert;
        try {
          [insert] = await connection.execute(
            'INSERT INTO users (email, name, pass_salt, pass_hash, game_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [normalized, cleanName || defaultName, salt, hash.toString('hex'), gameId, Date.now()]);
        } catch (error) {
          if (error.code === 'ER_DUP_ENTRY') return TAKEN_EMAIL;
          throw error;
        }
        if (challenges) await markVerified(connection, insert.insertId, normalized);
        return issue(connection, { id: insert.insertId, email: normalized, name: cleanName || defaultName, game_id: gameId });
      });
    });
  }

  async function updateProfile(user, name, connection = db) {
    const clean = sanitizeName(name);
    if (!clean) return { error: '请输入昵称' };
    if (!nicknameAllowed(clean)) return { error: NICKNAME_REJECTED };
    await connection.execute('UPDATE users SET name = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = ?)', [clean, user.id, user.id]);
    return { name: clean, email: user.email, gameId: user.gameId, wechatLinked: !!user.wechatLinked, avatarKey: user.avatarKey, emailVerified: user.emailVerified };
  }

  async function linkEmail(user, mode, email, password, ip, code) {
    if (!user.wechatLinked || user.email) return { error: '该账号已关联邮箱，或未使用微信登录' };
    if (mode !== 'existing' && mode !== 'new') return { error: '请选择邮箱绑定方式' };
    return withEmailHash(email, password, ip, async normalized => {
      const target = await findEmail(normalized);
      if (mode === 'new' && target) return TAKEN_EMAIL;
      const salt = target?.pass_salt || randomBytes(16).toString('hex');
      const hash = await scryptAsync(password, salt, 64);
      if (mode === 'existing' && !matchHash(target, hash)) return BAD_LOGIN;
      return transaction(db, async connection => {
        const ids = target ? [user.id, target.id].sort((a, b) => a - b) : [user.id];
        const [locked] = await connection.execute(
          `SELECT * FROM users WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id FOR UPDATE`, ids);
        const source = locked.find(row => row.id === user.id);
        if (!source?.wechat_openid || source.email) return { error: '该账号状态已变化，请重新登录' };
        if (await isSuspended(connection, source.id)) return SUSPENDED;
        const current = target && locked.find(row => row.id === target.id);
        if (mode === 'existing') {
          if (!current || current.pass_hash !== target.pass_hash || current.email !== normalized) return BAD_LOGIN;
          if (await isSuspended(connection, current.id)) return SUSPENDED;
          if (current.wechat_openid) return { error: '该邮箱账号已绑定微信' };
        }
        if (challenges) {
          const failure = await challenges.consume(connection, normalized, 'link', source.id, code);
          if (failure) return failure;
        }
        if (mode === 'new') {
          try {
            await connection.execute('UPDATE users SET email = ?, pass_salt = ?, pass_hash = ? WHERE id = ?',
              [normalized, salt, hash.toString('hex'), source.id]);
          } catch (error) {
            if (error.code === 'ER_DUP_ENTRY') return TAKEN_EMAIL;
            throw error;
          }
          if (challenges) await markVerified(connection, source.id, normalized);
          return accountProfile(connection, { ...source, email: normalized });
        }

        // Adopt the existing email account and revoke sessions of the previous WeChat-only account.
        await connection.execute('UPDATE users SET wechat_app_id = NULL, wechat_openid = NULL WHERE id = ?', [source.id]);
        await connection.execute('UPDATE users SET wechat_app_id = ?, wechat_openid = ? WHERE id = ?',
          [source.wechat_app_id, source.wechat_openid, current.id]);
        await connection.execute('DELETE FROM sessions WHERE user_id = ?', [source.id]);
        // Prefer the destination profile. If it has no photo, carry the chosen thumbnail across
        // under a fresh URL so links issued by the previous account expire.
        const [[targetAvatar]] = await connection.execute('SELECT avatar_key FROM user_avatars WHERE user_id = ?', [current.id]);
        if (targetAvatar) await connection.execute('DELETE FROM user_avatars WHERE user_id = ?', [source.id]);
        else await connection.execute('UPDATE user_avatars SET user_id = ?, avatar_key = ? WHERE user_id = ?',
          [current.id, randomBytes(16).toString('hex'), source.id]);
        if (challenges) await markVerified(connection, current.id, normalized);
        return issue(connection, { ...current, wechat_openid: source.wechat_openid });
      });
    }, 'link:' + user.id);
  }

  async function requestEmailCode(purpose, email, user, ip) {
    if (!challenges) return EMAIL_UNAVAILABLE;
    if (!['register', 'reset', 'verify', 'link', 'changeEmail'].includes(purpose)) return { error: '验证码用途无效' };
    if (purpose === 'verify' && (!user?.email || user.emailVerified)) return { error: '当前账号无需验证邮箱' };
    if (purpose === 'link' && (!user?.wechatLinked || user.email)) return { error: '当前账号无法绑定邮箱' };
    const normalized = purpose === 'verify' ? user.email : normalizeEmail(email);
    if (!validEmail(normalized)) return { error: '邮箱格式不正确' };
    if (purpose === 'changeEmail') {
      if (!user?.email) return { error: '请先绑定邮箱' };
      if (normalized === user.email) return { error: '新邮箱与当前邮箱相同' };
    }
    if (emailsPending >= 8 || (ip && !checkRate('mail-ip:' + ip, 12, 600000))) {
      return purpose === 'reset' ? RESET_SENT : RATE_ERROR;
    }
    if (!checkRate('mail-address:' + normalized, 6, 600000)) return purpose === 'reset' ? RESET_SENT : RATE_ERROR;
    emailsPending++;
    if (purpose === 'reset') {
      // Respond before looking up the address or reaching the provider.
      void (async () => {
        const account = await findEmail(normalized);
        if (account?.pass_hash && await verified(db, account) && !await isSuspended(db, account.id)) {
          await challenges.issue(normalized, purpose, account.id);
        }
      })().catch(error => opts.email.reportFailure?.(error)).finally(() => { emailsPending--; });
      return RESET_SENT;
    }
    try {
      if (purpose === 'changeEmail' && await findEmail(normalized)) return { error: '该邮箱已被使用，请填写其他邮箱' };
      // A replacement code belongs to the account and its original login address.
      let owner = purpose === 'register' ? 0 : user.id;
      if (purpose === 'changeEmail') owner = [user.id, user.email];
      const result = await challenges.issue(normalized, purpose, owner);
      return result.error ? result : { message: '验证码已发送，请查收邮件' };
    } finally { emailsPending--; }
  }

  async function verifyEmail(user, code, token) {
    if (!challenges) return EMAIL_UNAVAILABLE;
    return transaction(db, async connection => {
      const account = await lockSessionAccount(connection, user, token);
      if (!account?.email) return { error: '邮箱账号已变化，请重新登录' };
      if (await verified(connection, account)) return accountProfile(connection, account);
      const failure = await challenges.consume(connection, account.email, 'verify', account.id, code);
      if (failure) return failure;
      await markVerified(connection, account.id, account.email);
      return accountProfile(connection, account);
    });
  }

  async function lockSessionAccount(connection, user, token) {
    const [[account]] = await connection.execute('SELECT * FROM users WHERE id = ? FOR UPDATE', [user.id]);
    const [[session]] = await connection.execute('SELECT user_id FROM sessions WHERE user_id = ? AND token = ? FOR UPDATE', [user.id, token]);
    if (account && session && !await isSuspended(connection, account.id)) return account;
  }

  async function changeEmail(user, token, email, password, code, ip) {
    if (!challenges) return EMAIL_UNAVAILABLE;
    if (!user?.email) return { error: '请先绑定邮箱' };
    return withEmailHash(email, password, ip, async normalized => {
      if (normalized === user.email) return { error: '新邮箱与当前邮箱相同' };
      const stored = await findEmail(user.email);
      if (stored?.id !== user.id || !stored.pass_salt || !matchHash(stored, await scryptAsync(password, stored.pass_salt, 64))) {
        return { error: '当前密码错误' };
      }
      try {
        return await transaction(db, async connection => {
          const account = await lockSessionAccount(connection, user, token);
          if (!account || account.email !== stored.email || account.pass_hash !== stored.pass_hash) {
            return { error: '登录信息已变化，请重新登录' };
          }
          const failure = await challenges.consume(connection, normalized, 'changeEmail', [account.id, account.email], code);
          if (failure) return failure;
          await connection.execute('UPDATE users SET email = ? WHERE id = ?', [normalized, account.id]);
          await markVerified(connection, account.id, normalized);
          await challenges.revokeReset(connection, account.email, account.id);
          return {
            ...await accountProfile(connection, { ...account, email: normalized }),
            ...await revokeOtherSessions(connection, account.id, token),
          };
        });
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return { error: '该邮箱已被使用，请填写其他邮箱' };
        throw error;
      }
    }, 'change-email:' + user.id);
  }

  async function replacePassword(connection, account, password, keepToken = '') {
    const salt = randomBytes(16).toString('hex');
    const hash = await scryptAsync(password, salt, 64);
    await connection.execute('UPDATE users SET pass_salt = ?, pass_hash = ? WHERE id = ?', [salt, hash.toString('hex'), account.id]);
    if (challenges) await challenges.revokeReset(connection, account.email, account.id);
    return revokeOtherSessions(connection, account.id, keepToken);
  }

  async function revokeOtherSessions(connection, userId, keepToken) {
    const [sessions] = await connection.execute('SELECT token FROM sessions WHERE user_id = ? AND token <> ?',
      [userId, keepToken]);
    await connection.execute('DELETE FROM sessions WHERE user_id = ? AND token <> ?', [userId, keepToken]);
    return { revokedTokens: sessions.map(session => session.token) };
  }

  async function changePassword(user, token, currentPassword, password, ip) {
    if (!user.email) return { error: '请先绑定邮箱' };
    return withEmailHash(user.email, password, ip, async () => {
      if (!validPassword(currentPassword)) return { error: '当前密码错误' };
      if (currentPassword === password) return { error: '新密码不能与当前密码相同' };
      const stored = await findEmail(user.email);
      if (stored?.id !== user.id || !stored.pass_salt || !matchHash(stored, await scryptAsync(currentPassword, stored.pass_salt, 64))) {
        return { error: '当前密码错误' };
      }
      return transaction(db, async connection => {
        const account = await lockSessionAccount(connection, user, token);
        if (!account || account.email !== stored.email || account.pass_hash !== stored.pass_hash) return { error: '账号状态已变化，请重新登录' };
        return replacePassword(connection, account, password, token);
      });
    });
  }

  async function resetPassword(email, code, password, ip, session) {
    if (!challenges) return EMAIL_UNAVAILABLE;
    return withEmailHash(email, password, ip, async normalized => transaction(db, async connection => {
      const account = session ? await lockSessionAccount(connection, session.user, session.token)
        : (await connection.execute('SELECT * FROM users WHERE email = ? FOR UPDATE', [normalized]))[0][0];
      if (!account?.pass_hash || account.email !== normalized || !await verified(connection, account) || await isSuspended(connection, account.id)) return RESET_ERROR;
      if (await challenges.consume(connection, normalized, 'reset', account.id, code)) return RESET_ERROR;
      return replacePassword(connection, account, password, session?.token);
    }));
  }

  async function loginWeChat(code, ip, nickname) {
    if (!opts.exchangeWeChatCode || !opts.wechatAppId) return { error: '微信快速登录暂未开通，请使用邮箱登录' };
    if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(code)) return { error: '微信登录凭证无效，请重试' };
    const name = sanitizeName(nickname);
    if (name && !nicknameAllowed(name)) return { error: NICKNAME_REJECTED };
    if (ip && !checkRate('ip:' + ip)) return RATE_ERROR;
    if (wechatPending >= 12) return { error: '登录繁忙，请稍后重试' };
    wechatPending++;
    try {
      const identity = await opts.exchangeWeChatCode(code);
      if (identity.error) return identity;
      const gameId = randomUUID();
      return await transaction(db, async connection => {
        // Unique AppID and OpenID make concurrent first logins converge on one account.
        await connection.execute(
          `INSERT INTO users (wechat_app_id, wechat_openid, name, game_id, created_at)
           VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
          [opts.wechatAppId, identity.openId, name || '玩家' + gameId.slice(0, 6).toUpperCase(), gameId, Date.now()]);
        const [[user]] = await connection.execute(
          'SELECT id, email, name, game_id, wechat_openid FROM users WHERE wechat_app_id = ? AND wechat_openid = ?',
          [opts.wechatAppId, identity.openId]);
        if (name && user.name === '玩家' + user.game_id.slice(0, 6).toUpperCase() && !await isSuspended(connection, user.id)) {
          await connection.execute('UPDATE users SET name = ? WHERE id = ?', [name, user.id]);
          user.name = name;
        }
        return issue(connection, user);
      });
    } finally { wechatPending--; }
  }

  async function authenticateToken(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const now = Date.now();
    const [[user]] = await db.execute(
      `SELECT users.id, email, name, game_id AS gameId, wechat_openid IS NOT NULL AS wechatLinked,
       avatar_key AS avatarKey, last_seen,
       EXISTS (SELECT 1 FROM verified_emails WHERE user_id = users.id AND verified_emails.email = users.email) AS emailVerified
       FROM sessions
       JOIN users ON users.id = sessions.user_id LEFT JOIN user_avatars ON user_avatars.user_id = users.id
       WHERE token = ? AND last_seen >= ?
       AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = users.id)`, [token, now - ttlMs]);
    if (now - lastPrune > 60000) {
      lastPrune = now;
      await db.execute('DELETE FROM sessions WHERE last_seen < ?', [now - ttlMs]);
    }
    if (!user) return null;
    const { last_seen, ...profile } = user;
    if (now - last_seen > 60000) {
      await db.execute('UPDATE sessions SET last_seen = GREATEST(last_seen, ?) WHERE token = ?', [now, token]);
    }
    if (!challenges) delete profile.emailVerified;
    else profile.emailVerified = !!profile.emailVerified;
    return profile;
  }

  return {
    register: (email, password, name, ip, code) => emailAuth('register', email, password, name, ip, code),
    login: (email, password, ip) => emailAuth('login', email, password, '', ip),
    loginWeChat,
    authenticateToken,
    updateProfile,
    linkEmail,
    requestEmailCode,
    verifyEmail,
    changeEmail,
    changePassword,
    resetPassword,
    emailVerification: !!challenges,
    async logout(token) {
      if (token) await db.execute('DELETE FROM sessions WHERE token = ?', [token]);
    },
    // Test accounts use the same password hash and session rules as normal accounts.
    async passwordMatches(email, password) {
      const user = await findEmail(normalizeEmail(email));
      return !!user?.pass_salt && matchHash(user, await scryptAsync(password, user.pass_salt, 64));
    },
    async setPassword(email, password) {
      if (!validPassword(password)) return { error: '密码长度无效' };
      const salt = randomBytes(16).toString('hex');
      const hash = await scryptAsync(password, salt, 64);
      return transaction(db, async connection => {
        const [[user]] = await connection.execute('SELECT id FROM users WHERE email = ? FOR UPDATE', [normalizeEmail(email)]);
        if (!user) return { error: '账号不存在' };
        await connection.execute('UPDATE users SET pass_salt = ?, pass_hash = ? WHERE id = ?', [salt, hash.toString('hex'), user.id]);
        await connection.execute('DELETE FROM sessions WHERE user_id = ?', [user.id]);
        return { ok: true };
      });
    },
  };
}
