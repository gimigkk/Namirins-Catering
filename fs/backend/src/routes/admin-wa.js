import express from 'express';

const PHONE_PATTERN = /^[0-9]{10,15}$/;

function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
}

function sendAeUnavailable(res) {
  return res.status(503).json({
    error: {
      code: 'AE_UNAVAILABLE',
      message: 'Layanan AE tidak tersedia.',
      details: {},
    },
  });
}

export function createAdminWaRouter({ guards, ae }) {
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

  return router;
}

export default createAdminWaRouter;
