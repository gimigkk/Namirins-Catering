import './env.js';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { createPool } from './db/pool.js';
import { startAnalyticsWorkers } from './services/analytics-workers.js';
import { startMidnightCron } from './services/manifest.js';

let pool;
try {
  const config = readConfig();
  pool = createPool(config.databaseUrl);
  const app = createApp(pool, config);
  const { outbox, sse } = app.locals;
  let cron;
  let analytics;
  let stopping = false;

  const server = app.listen(config.port, '0.0.0.0', () => {
    if (stopping) return;
    outbox.start();
    analytics = startAnalyticsWorkers(pool);
    cron = startMidnightCron({
      db: pool,
      logger: { error: () => console.error('Midnight manifest cron failed.') },
    });
    console.log(`fs-api listening on :${config.port}`);
  });

  async function shutdown() {
    if (stopping) return;
    stopping = true;
    // Above the slowest message (status plus send), below the 15 s that Compose and infra/rollout.sh wait.
    const timeout = setTimeout(() => process.exit(1), 13000);
    timeout.unref();
    const outboxIdle = outbox.stop();
    cron?.stop();
    sse.close();
    const analyticsIdle = analytics?.stop();
    // Browsers and proxies keep connections open after their last answer.
    const idle = globalThis.setInterval(() => server.closeIdleConnections(), 100);
    await new Promise((resolve) => server.close(resolve));
    globalThis.clearInterval(idle);
    await Promise.all([outboxIdle, analyticsIdle]);
    await pool.end();
    clearTimeout(timeout);
  }

  server.once('error', () => {
    console.error(`fs-api could not listen on :${config.port}.`);
    process.exitCode = 1;
    return shutdown();
  });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch {
  console.error('fs-api could not start. Check configuration and PostgreSQL settings.');
  process.exitCode = 1;
  if (pool) await pool.end();
}
