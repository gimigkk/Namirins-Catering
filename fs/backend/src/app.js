import express from 'express';
import cookieParser from 'cookie-parser';
import { errorHandler } from './middleware/errors.js';
import { testConfig } from './config.js';
import { createAuthGuards } from './middleware/auth.js';
import { createAeClient } from './services/ae-client.js';
import { createOutboxWorker } from './services/outbox.js';
import { createSseHub } from './services/sse.js';
import { createPublicRouter } from './routes/public.js';
import { createAuthRouter } from './routes/auth.js';
import { createStudentRouter } from './routes/student.js';
import { createAdminHitlRouter } from './routes/admin-hitl.js';
import { createAdminManifestRouter } from './routes/admin-manifest.js';
import { createAdminSubsRouter } from './routes/admin-subs.js';
import { createAdminCustomersRouter } from './routes/admin-customers.js';
import { createAdminAuditRouter } from './routes/admin-audit.js';
import { createAdminConfigRouter } from './routes/admin-config.js';
import { createAdminMenusRouter } from './routes/admin-menus.js';
import { createAdminWaRouter } from './routes/admin-wa.js';
import { enqueueFinalization } from './services/analytics-snapshots.js';
import { createAdminAnalyticsRouter } from './routes/admin-analytics.js';
import { createAdminStreamRouter } from './routes/admin-stream.js';
import { createInternalRouter } from './routes/internal.js';

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function createApp(database, config = testConfig) {
  const app = express();
  const ae = createAeClient({
    baseUrl: config.aeApiUrl,
    internalApiKey: config.internalApiKey,
    timeoutMs: config.aeTimeoutMs,
  });
  const sse = createSseHub();
  const guards = createAuthGuards({ db: database, config });
  const outbox = createOutboxWorker({
    db: database, ae,
    logger: { warn: console.warn, error: () => console.error('Outbox worker run failed.') },
  });
  const services = { db: database, config, guards, sse, ae, outbox };
  Object.assign(app.locals, { sse, outbox });

  app.disable('x-powered-by');
  // Only Caddy publishes this private service and replaces X-Forwarded-For.
  if (config.nodeEnv === 'production') app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '32kb' }));
  app.get('/api/v1/health', noStore, async (_req, res) => {
    try {
      await database.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ error: {
        code: 'DATABASE_UNAVAILABLE', message: 'Database belum tersedia.', details: {},
      } });
    }
  });

  app.use('/api/v1', createPublicRouter(services));
  app.use('/api/v1/auth', noStore, createAuthRouter(services));
  app.use('/api/v1/student', noStore, createStudentRouter(services));
  app.use('/api/v1/admin/hitl', noStore, createAdminHitlRouter(services));
  app.use('/api/v1/admin', noStore, createAdminManifestRouter({ ...services, enqueueAnalyticsFinalization: enqueueFinalization }));
  app.use('/api/v1/admin', noStore, createAdminSubsRouter(services));
  app.use('/api/v1/admin', noStore, createAdminCustomersRouter(services));
  app.use('/api/v1/admin', noStore, createAdminAuditRouter(services));
  app.use('/api/v1/admin', noStore, createAdminConfigRouter(services));
  app.use('/api/v1/admin', noStore, createAdminMenusRouter(services));
  app.use('/api/v1/admin', noStore, createAdminWaRouter(services));
  app.use('/api/v1/admin', noStore, createAdminAnalyticsRouter(services));
  app.use('/api/v1/admin', noStore, createAdminStreamRouter(services));
  app.use('/internal', noStore, createInternalRouter(services));

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.', details: {} } });
  });
  app.use(errorHandler);
  return app;
}
