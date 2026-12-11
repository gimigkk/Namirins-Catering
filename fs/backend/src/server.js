import './env.js';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createPool } from './db/pool.js';

let pool;
try {
  const config = readConfig();
  pool = createPool(config.databaseUrl);
  const server = createApp(pool).listen(4000, '0.0.0.0', () => console.log('fs-api listening on :4000'));
  server.on('error', async () => {
    console.error('fs-api could not listen on :4000.');
    process.exitCode = 1;
    await pool.end();
  });
  const shutdown = () => {
    const timeout = setTimeout(() => process.exit(1), 10000);
    timeout.unref();
    server.close(async () => {
      await pool.end();
      clearTimeout(timeout);
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch {
  console.error('fs-api could not start. Check DATABASE_URL and DEV_OTP_BYPASS configuration.');
  process.exitCode = 1;
  if (pool) await pool.end();
}
