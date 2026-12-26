import express from 'express';
import Joi from 'joi';
import { randomUUID } from 'node:crypto';
import { createIpLimiter } from '../services/otp.js';
import { ALLOWED_PROOF_MIMES, MAX_PROOF_BYTES, detectImageMime } from '../services/payment-proof.js';
import { isCalendarDate } from '../services/wib.js';
import {
  MENU_ITEM_SELECT,
  addDaysIso,
  copyWeekMenuSchedule,
  formatMenuItem,
  listMenuItems,
  loadMenuScheduleRange,
} from '../services/menus.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createMenuSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).required(),
  category: Joi.string().trim().min(1).max(60).default('Bento'),
  description: Joi.string().trim().min(1).max(280).required(),
  allergens: Joi.array().items(Joi.string().trim().min(1).max(40)).max(20).unique().default([]),
}).unknown(false).required();

const patchMenuSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120),
  category: Joi.string().trim().min(1).max(60),
  description: Joi.string().trim().min(1).max(280),
  allergens: Joi.array().items(Joi.string().trim().min(1).max(40)).max(20).unique(),
  is_active: Joi.boolean(),
}).min(1).unknown(false).required();

const putScheduleSchema = Joi.object({
  menu_date: Joi.string().pattern(DATE_RE).required(),
  session: Joi.string().valid('morning', 'afternoon').required(),
  menu_item_id: Joi.string().pattern(UUID_RE).allow(null).required(),
}).unknown(false).required();

const copyWeekSchema = Joi.object({
  target_week_start: Joi.string().pattern(DATE_RE).required(),
  overwrite: Joi.boolean().default(false),
}).unknown(false).required();

const rawPhotoParser = express.raw({ type: ALLOWED_PROOF_MIMES, limit: MAX_PROOF_BYTES });
const limitPhotoUpload = createIpLimiter({ max: 60, windowMs: 15 * 60 * 1000 });

function validationError(res, message, error) {
  return res.status(400).json({
    error: {
      code: 'VALIDATION_ERROR',
      message,
      details: error ? { fields: error.details.map(({ path, message: msg }) => ({ field: path.join('.'), message: msg })) } : {},
    },
  });
}

function daySpan(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
}

export function createAdminMenusRouter({ db, guards, sse }) {
  const router = express.Router();
  router.use(guards.requireAuth, guards.requireAdmin);

  router.get('/menus', async (req, res) => {
    const includeInactive = req.query.include_inactive === 'true';
    const items = await listMenuItems(db, { includeInactive });
    res.json({ items });
  });

  router.post('/menus', async (req, res) => {
    const { value, error } = createMenuSchema.validate(req.body, { abortEarly: false });
    if (error) return validationError(res, 'Data menu tidak valid.', error);

    const { rows: [row] } = await db.query(
      `INSERT INTO menu_items (name, category, description, allergens)
       VALUES ($1, $2, $3, $4)
       RETURNING ${MENU_ITEM_SELECT}`,
      [value.name, value.category, value.description, value.allergens],
    );
    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    return res.status(201).json({ item: formatMenuItem(row) });
  });

  router.patch('/menus/:id', async (req, res) => {
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: { code: 'INVALID_ID', message: 'ID menu tidak valid.', details: {} } });
    const { value, error } = patchMenuSchema.validate(req.body, { abortEarly: false });
    if (error) return validationError(res, 'Perubahan menu tidak valid.', error);

    const fields = Object.keys(value);
    const sets = fields.map((field, idx) => `${field} = $${idx + 2}`);
    sets.push('updated_at = NOW()');
    const { rows: [row] } = await db.query(
      `UPDATE menu_items SET ${sets.join(', ')} WHERE id = $1 RETURNING ${MENU_ITEM_SELECT}`,
      [id, ...fields.map((field) => value[field])],
    );
    if (!row) return res.status(404).json({ error: { code: 'MENU_NOT_FOUND', message: 'Menu tidak ditemukan.', details: {} } });
    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    return res.json({ item: formatMenuItem(row) });
  });

  router.put('/menus/:id/photo', limitPhotoUpload, rawPhotoParser, async (req, res) => {
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: { code: 'INVALID_ID', message: 'ID menu tidak valid.', details: {} } });
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      return res.status(400).json({ error: { code: 'INVALID_PHOTO', message: 'Pilih foto JPG, PNG, atau WebP.', details: {} } });
    }
    if (buffer.length > MAX_PROOF_BYTES) {
      return res.status(413).json({ error: { code: 'PHOTO_TOO_LARGE', message: 'Ukuran foto maksimal 3 MB.', details: {} } });
    }
    const mime = detectImageMime(buffer);
    if (!mime) {
      return res.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Format foto harus JPG, PNG, atau WebP.', details: {} } });
    }

    const { rows: [row] } = await db.query(
      `UPDATE menu_items
          SET photo_mime = $2, photo_bytes = $3, photo_size = $4,
              photo_updated_at = clock_timestamp(), updated_at = NOW()
        WHERE id = $1
        RETURNING ${MENU_ITEM_SELECT}`,
      [id, mime, buffer, buffer.length],
    );
    if (!row) return res.status(404).json({ error: { code: 'MENU_NOT_FOUND', message: 'Menu tidak ditemukan.', details: {} } });
    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    return res.json({ item: formatMenuItem(row) });
  });

  router.delete('/menus/:id/photo', async (req, res) => {
    const { id } = req.params;
    if (!UUID_RE.test(id)) return res.status(400).json({ error: { code: 'INVALID_ID', message: 'ID menu tidak valid.', details: {} } });
    const { rows: [row] } = await db.query(
      `UPDATE menu_items
          SET photo_mime = NULL, photo_bytes = NULL, photo_size = NULL,
              photo_updated_at = NULL, updated_at = NOW()
        WHERE id = $1
        RETURNING ${MENU_ITEM_SELECT}`,
      [id],
    );
    if (!row) return res.status(404).json({ error: { code: 'MENU_NOT_FOUND', message: 'Menu tidak ditemukan.', details: {} } });
    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    return res.json({ item: formatMenuItem(row) });
  });

  router.get('/menu-schedule', async (req, res) => {
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? (from ? addDaysIso(from, 6) : '')).trim();
    if (!isCalendarDate(from) || !isCalendarDate(to) || to < from || daySpan(from, to) > 31) {
      return res.status(400).json({ error: { code: 'INVALID_DATE_RANGE', message: 'Rentang tanggal tidak valid (maks 31 hari).', details: {} } });
    }
    const slots = await loadMenuScheduleRange(db, from, to);
    return res.json({ from, to, slots });
  });

  router.put('/menu-schedule', async (req, res) => {
    const { value, error } = putScheduleSchema.validate(req.body, { abortEarly: false });
    if (error || !isCalendarDate(value.menu_date)) {
      return validationError(res, 'Slot jadwal menu tidak valid.', error);
    }

    if (value.menu_item_id === null) {
      await db.query('DELETE FROM menu_schedule WHERE menu_date = $1::date AND session = $2', [value.menu_date, value.session]);
      sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
      return res.json({ slot: { menu_date: value.menu_date, session: value.session, menu_item_id: null, menu_item: null } });
    }

    const { rows: [menuRow] } = await db.query(
      `SELECT ${MENU_ITEM_SELECT} FROM menu_items WHERE id = $1 AND is_active = TRUE`,
      [value.menu_item_id],
    );
    if (!menuRow) {
      return res.status(404).json({ error: { code: 'MENU_NOT_FOUND', message: 'Menu aktif tidak ditemukan di katalog.', details: {} } });
    }
    await db.query(
      `INSERT INTO menu_schedule (menu_date, session, menu_item_id, updated_by, updated_at)
       VALUES ($1::date, $2, $3, $4, NOW())
       ON CONFLICT (menu_date, session) DO UPDATE
         SET menu_item_id = EXCLUDED.menu_item_id, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [value.menu_date, value.session, value.menu_item_id, req.user?.id ?? null],
    );
    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    return res.json({
      slot: {
        menu_date: value.menu_date,
        session: value.session,
        menu_item_id: value.menu_item_id,
        menu_item: formatMenuItem(menuRow),
      },
    });
  });

  router.post('/menu-schedule/copy-week', async (req, res) => {
    const { value, error } = copyWeekSchema.validate(req.body, { abortEarly: false });
    if (error || !isCalendarDate(value.target_week_start)) {
      return validationError(res, 'Tanggal awal minggu tidak valid.', error);
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await copyWeekMenuSchedule(client, value.target_week_start, req.user?.id, {
        overwrite: value.overwrite,
      });
      await client.query('COMMIT');
      sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
      return res.json(result);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });

  return router;
}

export default createAdminMenusRouter;
