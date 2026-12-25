import express from 'express';
import { normalizePhone } from '../services/phone.js';

const PHONE_PATTERN = /^[0-9]{10,15}$/;

function sendAeUnavailable(res) {
  return res.status(503).json({
    error: {
      code: 'AE_UNAVAILABLE',
      message: 'Layanan AE tidak tersedia.',
      details: {},
    },
  });
}

export function createAdminWaRouter({ guards, ae, db, sse }) {
  const router = express.Router();
  router.use(guards.requireAuth, guards.requireAdmin);

  router.post('/wa/pair-code', async (req, res, next) => {
    const phone = normalizePhone(req.body?.phone_number);
    if (!PHONE_PATTERN.test(phone)) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nomor telepon tidak valid.',
          details: {},
        },
      });
    }
    try {
      const result = await ae.requestPairCode(phone);
      return res.json({ code: result?.code });
    } catch (error) {
      if (error?.code === 'AE_UNAVAILABLE') return sendAeUnavailable(res);
      return next(error);
    }
  });

  router.get('/wa/qr', async (_req, res, next) => {
    try {
      const result = await ae.getQr();
      return res.json({ mimetype: result?.mimetype, data: result?.data });
    } catch (error) {
      if (error?.code === 'AE_UNAVAILABLE') return sendAeUnavailable(res);
      return next(error);
    }
  });

  router.get('/wa/status', async (_req, res, next) => {
    try {
      const result = await ae.getStatus();
      return res.json({ status: result?.status, me_phone: result?.me_phone ?? null });
    } catch (error) {
      if (error?.code === 'AE_UNAVAILABLE') return sendAeUnavailable(res);
      return next(error);
    }
  });

  router.post('/wa/logout', async (_req, res, next) => {
    try {
      await ae.logout();
      const payload = { status: 'STOPPED', me_phone: null, detail: null };
      if (db?.query) {
        await db.query(
          `INSERT INTO app_config (key, value, updated_at)
           VALUES ('wa_status', $1::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [JSON.stringify(payload)],
        );
      }
      sse?.publish?.('wa.status', { id: payload.status, ts: new Date().toISOString() });
      return res.json({ status: payload.status, me_phone: null });
    } catch (error) {
      if (error?.code === 'AE_UNAVAILABLE') return sendAeUnavailable(res);
      return next(error);
    }
  });

  return router;
}

export default createAdminWaRouter;
