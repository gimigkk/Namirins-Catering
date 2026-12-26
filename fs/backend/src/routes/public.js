import express from 'express';
import { listMenuItems } from '../services/menus.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  router.get('/menus', async (_req, res) => {
    const items = await listMenuItems(db, { includeInactive: false });
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({ items });
  });

  router.get('/menus/:id/photo', async (req, res) => {
    const { id } = req.params;
    if (!UUID_RE.test(id)) {
      return res.status(404).json({ error: { code: 'PHOTO_NOT_FOUND', message: 'Foto menu tidak ditemukan.', details: {} } });
    }
    const { rows: [row] } = await db.query(
      'SELECT photo_mime, photo_bytes FROM menu_items WHERE id = $1',
      [id],
    );
    if (!row?.photo_bytes || !row.photo_mime) {
      return res.status(404).json({ error: { code: 'PHOTO_NOT_FOUND', message: 'Foto menu tidak ditemukan.', details: {} } });
    }
    const cacheHeader = req.query.v ? 'public, max-age=31536000, immutable' : 'public, max-age=300';
    return res
      .status(200)
      .set('Content-Type', row.photo_mime)
      .set('Content-Disposition', 'inline')
      .set('X-Content-Type-Options', 'nosniff')
      .set('Cache-Control', cacheHeader)
      .set('Content-Length', String(row.photo_bytes.length))
      .send(row.photo_bytes);
  });

  return router;
}
