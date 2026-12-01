import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createTestDb } from '../support/mysql.js';

const fixture = await createTestDb();
const { host, port, user, password, database } = fixture.options;
const child = spawn(process.execPath, ['server/index.js'], {
  stdio: 'inherit',
  env: {
    ...process.env, PORT: '3199', AUTH_RATE_LIMIT: '1000',
    MYSQL_HOST: host, MYSQL_PORT: String(port), MYSQL_USER: user, MYSQL_PASSWORD: password, MYSQL_DATABASE: database,
    MYSQL_SOCKET_PATH: '', MYSQL_SSL: '0', MYSQL_SERVER_PUBLIC_KEY_FILE: process.env.TEST_MYSQL_SERVER_PUBLIC_KEY_FILE || '',
    WECHAT_APP_ID: '', WECHAT_APP_SECRET: '', MULTI_ACCOUNT: '1', SEED_ACCOUNTS: '1', SKIP_ROLE_REVEAL: '0',
  },
});
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => child.kill(signal));
try {
  const [code, signal] = await once(child, 'exit');
  process.exitCode = code ?? (signal === 'SIGTERM' ? 0 : 1);
} finally {
  await fixture.close();
}
