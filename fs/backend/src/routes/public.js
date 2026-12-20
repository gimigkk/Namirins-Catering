import express from 'express';

export function createPublicRouter({ db }) {
  const router = express.Router();
  router.get('/packages', async (_req, res) => {
    const { rows } = await db.query(`
      SELECT id, code, name, tier, meals_included, sessions_allowed, delivery_days, price_idr
      FROM packages WHERE is_active = TRUE ORDER BY price_idr, code
    `);
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({ packages: rows });
  });
  return router;
}
