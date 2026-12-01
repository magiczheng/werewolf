import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { openDb } from '../../server/db.js';

// Only the explicitly configured test server is used. Each fixture owns a new schema.
export async function createTestDb() {
  if (!process.env.TEST_MYSQL_PORT) throw new Error('Set TEST_MYSQL_PORT to a dedicated MySQL test instance');
  const options = {
    host: process.env.TEST_MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.TEST_MYSQL_PORT),
    user: process.env.TEST_MYSQL_USER || 'root',
    password: process.env.TEST_MYSQL_PASSWORD || '',
  };
  const publicKeyFile = process.env.TEST_MYSQL_SERVER_PUBLIC_KEY_FILE;
  if (publicKeyFile) options.serverPublicKey = readFileSync(publicKeyFile);
  const database = 'werewolf_test_' + randomBytes(12).toString('hex');
  const admin = await mysql.createConnection(options);
  try {
    await admin.query('CREATE DATABASE ?? CHARACTER SET utf8mb4', [database]);
    const db = await openDb({ ...options, database });
    return {
      db, options: { ...options, database },
      async close() {
        await db.end();
        try { await admin.query('DROP DATABASE ??', [database]); }
        finally { await admin.end(); }
      },
    };
  } catch (error) {
    try { await admin.query('DROP DATABASE IF EXISTS ??', [database]); }
    finally { await admin.end(); }
    throw error;
  }
}

export async function testDb(t) {
  const fixture = await createTestDb();
  t.after(() => fixture.close());
  return fixture.db;
}
