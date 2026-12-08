import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';

const schema = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(254) COLLATE utf8mb4_0900_bin UNIQUE,
    name VARCHAR(48) NOT NULL,
    pass_salt CHAR(32) CHARACTER SET ascii COLLATE ascii_bin,
    pass_hash CHAR(128) CHARACTER SET ascii COLLATE ascii_bin,
    game_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    wechat_app_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
    wechat_openid VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin,
    created_at BIGINT UNSIGNED NOT NULL,
    UNIQUE KEY wechat_identity (wechat_app_id, wechat_openid)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS user_avatars (
    user_id INT UNSIGNED PRIMARY KEY,
    avatar_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    image BLOB NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS verified_emails (
    user_id INT UNSIGNED PRIMARY KEY,
    email VARCHAR(254) COLLATE utf8mb4_0900_bin NOT NULL,
    verified_at BIGINT UNSIGNED NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS email_challenges (
    challenge_key BINARY(32) PRIMARY KEY,
    code_digest BINARY(32),
    nonce BINARY(16) NOT NULL,
    sent_at BIGINT UNSIGNED NOT NULL,
    failures TINYINT UNSIGNED NOT NULL DEFAULT 0,
    INDEX (sent_at)
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    created_at BIGINT UNSIGNED NOT NULL,
    last_seen BIGINT UNSIGNED NOT NULL,
    INDEX (last_seen),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS room_snapshots (
    code CHAR(6) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    state LONGTEXT NOT NULL,
    updated_at BIGINT UNSIGNED NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS admin_accounts (
    username VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    role ENUM('operator', 'viewer') NOT NULL,
    salt CHAR(32) CHARACTER SET ascii NOT NULL,
    password_hash CHAR(128) CHARACTER SET ascii NOT NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS admin_owner_password (
    id TINYINT UNSIGNED PRIMARY KEY,
    salt CHAR(32) CHARACTER SET ascii NOT NULL,
    password_hash CHAR(128) CHARACTER SET ascii NOT NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS admin_audit (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    occurred_at BIGINT UNSIGNED NOT NULL,
    actor VARCHAR(32) NOT NULL,
    action VARCHAR(32) NOT NULL,
    target VARCHAR(64) NOT NULL,
    reason VARCHAR(200) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  `CREATE TABLE IF NOT EXISTS user_suspensions (
    user_id INT UNSIGNED PRIMARY KEY,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS operation_settings (
    id TINYINT UNSIGNED PRIMARY KEY,
    value JSON NOT NULL
  ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS daily_game_metrics (
    day_key CHAR(10) CHARACTER SET ascii PRIMARY KEY,
    started INT UNSIGNED NOT NULL DEFAULT 0,
    finished INT UNSIGNED NOT NULL DEFAULT 0,
    rejoined INT UNSIGNED NOT NULL DEFAULT 0
  ) ENGINE=InnoDB`,
];

export function databaseOptions(env = process.env) {
  const options = {
    user: env.MYSQL_USER || 'werewolf',
    password: env.MYSQL_PASSWORD || '',
    database: env.MYSQL_DATABASE || 'werewolf',
  };
  if (env.MYSQL_SOCKET_PATH) return { ...options, socketPath: env.MYSQL_SOCKET_PATH };
  options.host = env.MYSQL_HOST || '127.0.0.1';
  options.port = Number(env.MYSQL_PORT || 3306);
  if (env.MYSQL_SSL === '1') {
    options.ssl = { rejectUnauthorized: true, verifyIdentity: true };
    if (env.MYSQL_SSL_CA_FILE) options.ssl.ca = readFileSync(env.MYSQL_SSL_CA_FILE);
  }
  if (env.MYSQL_SERVER_PUBLIC_KEY_FILE) options.serverPublicKey = readFileSync(env.MYSQL_SERVER_PUBLIC_KEY_FILE);
  return options;
}

export async function openDb(options = databaseOptions()) {
  const pool = mysql.createPool({
    ...options, charset: 'utf8mb4', connectionLimit: 10, queueLimit: 100,
    connectTimeout: 5000, maxPreparedStatements: 64,
  });
  try {
    for (const sql of schema) await pool.query(sql);
  } catch (error) {
    await pool.end();
    throw error;
  }
  return pool;
}

export async function transaction(pool, work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}
