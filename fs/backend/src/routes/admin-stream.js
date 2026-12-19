import { Router } from 'express';

export function createAdminStreamRouter({ guards, sse }) {
  const router = Router();
  router.get('/stream', guards.requireAdmin, sse.handler);
  return router;
}
