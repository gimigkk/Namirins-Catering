import express from 'express';
import Joi from 'joi';
import { normalizePhone } from '../services/phone.js';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const CONFIG_KEYS = ['bot_mode_override', 'bot_schedule', 'today_menu', 'sop_faq', 'payment_notification_phone', 'wa_status'];
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function defaultConfig() {
  return {
    bot_mode_override: 'PASSIVE',
    bot_schedule: [],
    today_menu: { morning: '', afternoon: '' },
    sop_faq: '',
    payment_notification_phone: '',
    wa_status: { session: 'default', status: 'STOPPED', me_phone: null, detail: null },
  };
}

const configSchema = Joi.object({
  payment_notification_phone: Joi.string().trim().max(32).allow('').custom((value, helpers) => {
    const phone = normalizePhone(value);
    return /^\+?[0-9][0-9 -]*$/.test(value) && !value.startsWith('+0') && /^628\d{7,12}$/.test(phone)
      ? phone : helpers.error('any.invalid');
  }),
  bot_mode_override: Joi.string().valid('AUTO', 'PASSIVE', 'AGENTIC'),
  bot_schedule: Joi.array().max(100).items(Joi.object({
    id: Joi.string().trim().min(1).max(64).required(),
    label: Joi.string().trim().min(1).max(120).required(),
    days: Joi.array().items(Joi.string().valid(...DAYS)).min(1).unique().required(),
    start: Joi.string().pattern(TIME_PATTERN).required(),
    end: Joi.string().pattern(TIME_PATTERN).required(),
    enabled: Joi.boolean().default(true),
  })),
  today_menu: Joi.object({
    morning: Joi.string().max(6000).allow('').default(''),
    afternoon: Joi.string().max(6000).allow('').default(''),
  }),
  sop_faq: Joi.string().max(20000).allow(''),
  wa_status: Joi.object({
    session: Joi.string().trim().min(1).max(64).default('default'),
    status: Joi.string().trim().min(1).max(64).required(),
    me_phone: Joi.string().max(32).allow(null).empty('').default(null),
    detail: Joi.any().default(null),
  }),
}).unknown(false).required();

async function readConfig(db) {
  const config = defaultConfig();
  const { rows } = await db.query('SELECT key, value FROM app_config');
  for (const row of rows ?? []) {
    if (CONFIG_KEYS.includes(row.key)) config[row.key] = row.value;
  }
  return config;
}

export function createAdminConfigRouter({ db, guards, sse }) {
  const router = express.Router();
  router.use(guards.requireAuth, guards.requireAdmin);

  router.get('/config', async (_req, res) => {
    res.json(await readConfig(db));
  });

  router.put('/config', async (req, res) => {
    const { value: updates, error } = configSchema.validate(req.body, { abortEarly: false });
    if (error) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Konfigurasi tidak valid.',
          details: {
            fields: error.details.map(({ path, message }) => ({
              field: path.join('.'),
              message,
            })),
          },
        },
      });
    }

    const current = await readConfig(db);
    const keys = Object.keys(updates);
    if (keys.length > 0) {
      const placeholders = keys.map((_, index) =>
        `($${index * 2 + 1}, $${index * 2 + 2}::jsonb, NOW())`);
      await db.query(
        `INSERT INTO app_config (key, value, updated_at) VALUES ${placeholders.join(', ')}
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        keys.flatMap((key) => [key, JSON.stringify(updates[key])]),
      );
    }

    const updated = { ...current };
    for (const key of keys) updated[key] = updates[key];
    if (updates.wa_status && !isDeepStrictEqual(current.wa_status, updates.wa_status)) {
      sse?.publish?.('wa.status', { id: randomUUID(), ts: new Date().toISOString() });
    }
    return res.json(updated);
  });

  return router;
}

export default createAdminConfigRouter;
