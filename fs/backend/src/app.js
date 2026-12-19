import express from 'express';
import { errorHandler } from './middleware/errors.js';

export function createApp(database) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));
  app.get('/api/v1/health', async (_req, res) => {
    try {
      await database.query('SELECT 1');
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ error: {
        code: 'DATABASE_UNAVAILABLE', message: 'Database belum tersedia.', details: {},
      } });
    }
  });
  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.', details: {} } });
  });
  app.use(errorHandler);
  return app;
}
