import { randomBytes } from 'node:crypto';
import { PNG } from 'pngjs';
import { AVATAR_SIZE } from '../shared/avatar.js';

const bytes = AVATAR_SIZE * AVATAR_SIZE * 3;

export function prepareAvatar(pixels) {
  if (typeof pixels !== 'string' || pixels.length !== bytes / 3 * 4 || !/^[A-Za-z0-9+/]+$/.test(pixels)) return null;
  const data = PNG.sync.write({ width: AVATAR_SIZE, height: AVATAR_SIZE, data: Buffer.from(pixels, 'base64') },
    { colorType: 2, inputColorType: 2, deflateLevel: 3 });
  return { key: randomBytes(16).toString('hex'), data };
}

export async function writeAvatar(connection, userId, avatar) {
  if (!avatar) {
    await connection.execute('DELETE FROM user_avatars WHERE user_id = ?', [userId]);
    return;
  }
  await connection.execute(
    `INSERT INTO user_avatars (user_id, avatar_key, image) VALUES (?, ?, ?) AS new_avatar
     ON DUPLICATE KEY UPDATE avatar_key = new_avatar.avatar_key, image = new_avatar.image`,
    [userId, avatar.key, avatar.data]);
}

export function serveAvatar(db) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-cache');
    const key = req.params.key;
    if (!/^[0-9a-f]{32}$/.test(key)) return res.sendStatus(404);
    try {
      const [[avatar]] = await db.execute('SELECT image FROM user_avatars WHERE avatar_key = ?', [key]);
      if (!avatar) return res.sendStatus(404);
      res.type('png').set('X-Content-Type-Options', 'nosniff').set('ETag', '"' + key + '"').send(avatar.image);
    } catch (error) { next(error); }
  };
}
