import express from 'express';
import { listAuditLogs } from '../services/audit.js';

export function createAdminAuditRouter({ db, guards }) {
  const router = express.Router();
  router.use(guards.requireAuth, guards.requireAdmin);

  router.get('/audit-logs', async (req, res) => {
    const parsed = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50;
    const limit = Number.isInteger(parsed) ? Math.min(Math.max(parsed, 1), 200) : 50;
    const logs = await listAuditLogs(db, limit);
    res.json({ logs });
  });

  return router;
}
