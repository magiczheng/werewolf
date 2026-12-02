import { buildSettings } from './engine.js';

export const defaultOperations = { pauseCreation: false, announcement: '', board: null };

export async function readOperations(db) {
  const [[row]] = await db.query('SELECT value FROM operation_settings WHERE id = 1');
  return row?.value || defaultOperations;
}

export function parseOperations(input) {
  if (typeof input?.pauseCreation !== 'boolean' || typeof input.announcement !== 'string' ||
      input.announcement.trim().length > 220) throw new Error('公告最多 220 字，请检查运营设置');
  return {
    pauseCreation: input.pauseCreation,
    announcement: input.announcement.trim(),
    board: input.board ? buildSettings(input.board) : null,
  };
}

const DAY = 86400000;
const CHINA_OFFSET = 8 * 3600000;
const dayKey = time => new Date(time + CHINA_OFFSET).toISOString().slice(0, 10);

export async function recordMetrics(connection, { started, finished, rejoined }) {
  if (!started && !finished && !rejoined) return;
  await connection.execute(
    `INSERT INTO daily_game_metrics (day_key, started, finished, rejoined) VALUES (?, ?, ?, ?) AS delta
     ON DUPLICATE KEY UPDATE started = daily_game_metrics.started + delta.started,
     finished = daily_game_metrics.finished + delta.finished, rejoined = daily_game_metrics.rejoined + delta.rejoined`,
    [dayKey(Date.now()), started, finished, rejoined]);
}

export async function readMetrics(db) {
  const today = Math.floor((Date.now() + CHINA_OFFSET) / DAY) * DAY - CHINA_OFFSET;
  const firstDay = today - 13 * DAY;
  const [accounts] = await db.execute(
    `SELECT FLOOR((created_at + ?) / ?) AS signupDay, COUNT(*) AS accounts FROM users
     WHERE created_at >= ? AND (email IS NOT NULL OR wechat_openid IS NOT NULL) GROUP BY signupDay`,
    [CHINA_OFFSET, DAY, firstDay]);
  const [metrics] = await db.execute('SELECT * FROM daily_game_metrics WHERE day_key >= ?', [dayKey(firstDay)]);
  const signups = new Map(accounts.map(row => [Number(row.signupDay), Number(row.accounts)]));
  const games = new Map(metrics.map(row => [row.day_key, row]));
  return Array.from({ length: 14 }, (_, index) => {
    const time = firstDay + index * DAY;
    const day = dayKey(time);
    const { started = 0, finished = 0, rejoined = 0 } = games.get(day) || {};
    return { day, accounts: signups.get((time + CHINA_OFFSET) / DAY) || 0, started, finished, rejoined };
  }).reverse();
}
