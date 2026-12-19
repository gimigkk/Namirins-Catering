import { randomUUID } from 'node:crypto';
import express from 'express';
import Joi from 'joi';
import { appendMeals, getRemainingQuota, inTransaction, lockCustomer } from '../services/deliveries.js';
import { isBeforeCutoff, todayWib } from '../services/wib.js';

const profileColumns = 'id, full_name, phone, dorm_cluster, room_detail, dietary_notes, allergens';
const profileSchema = Joi.object({
  full_name: Joi.string().trim().max(120),
  dorm_cluster: Joi.string().trim().max(64),
  room_detail: Joi.string().trim().max(64).allow('', null),
  dietary_notes: Joi.string().trim().max(2000).allow(''),
  allergens: Joi.array().items(Joi.string().trim().max(64)),
}).min(1);
const subscriptionSchema = Joi.object({
  package_id: Joi.string().guid().required(),
  start_date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((date, helpers) => {
    const parsed = new Date(date);
    return date.startsWith('0000') || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date
      ? helpers.error('any.invalid') : date;
  }),
});
const skipSchema = Joi.object({
  delivery_id: Joi.alternatives().try(
    Joi.number().integer().positive().strict(),
    Joi.string().pattern(/^[1-9]\d{0,18}$/).custom((id, helpers) =>
      BigInt(id) <= 9223372036854775807n ? id : helpers.error('any.invalid')),
  ).required(),
});

function failure(status, code, message, details = {}) {
  return Object.assign(new Error(message), { status, code, details });
}

function validate(schema, body) {
  const { value, error } = schema.required().validate(body, { abortEarly: false });
  if (error) {
    throw failure(400, 'VALIDATION_ERROR', 'Data tidak valid.', {
      fields: error.details.map(item => item.path.join('.')),
    });
  }
  return value;
}

async function removeTail(client, customerId, target) {
  const { rows: [tail] } = await client.query(`
    SELECT id FROM catering_deliveries
    WHERE customer_id = $1 AND subscription_id = $2 AND status = 'SCHEDULED'
      AND (delivery_date > $3 OR (delivery_date = $3 AND session = 'afternoon' AND $4 = 'morning'))
    ORDER BY delivery_date DESC, (session = 'afternoon') DESC
    LIMIT 1 FOR UPDATE
  `, [customerId, target.subscription_id, target.delivery_date, target.session]);
  if (!tail || String(tail.id) === String(target.id)) {
    throw failure(409, 'NO_SCHEDULED_TAIL', 'Tidak ada jadwal pengganti yang dapat dibatalkan.');
  }
  await client.query('DELETE FROM catering_deliveries WHERE id = $1', [tail.id]);
}

async function changeSkip(client, customerId, id, cancel, now) {
  await lockCustomer(client, customerId);
  const { rows: [target] } = await client.query(`
    SELECT d.id, d.subscription_id, d.delivery_date::text AS delivery_date, d.session, d.status,
           p.delivery_days, p.sessions_allowed
    FROM catering_deliveries d
    JOIN subscriptions s ON s.id = d.subscription_id AND s.customer_id = d.customer_id
    JOIN packages p ON p.id = s.package_id
    WHERE d.id = $1 AND d.customer_id = $2 AND s.status = 'ACTIVE' FOR UPDATE OF d
  `, [id, customerId]);
  if (!target) throw failure(404, 'DELIVERY_NOT_FOUND', 'Pengantaran tidak ditemukan.');
  if (target.status !== (cancel ? 'SKIPPED' : 'SCHEDULED')) {
    throw failure(409, 'INVALID_DELIVERY_STATUS', 'Status pengantaran tidak sesuai.');
  }
  if (!isBeforeCutoff(target.session, target.delivery_date, now())) {
    const morning = target.session === 'morning';
    throw failure(409, morning ? 'MORNING_CUTOFF_EXCEEDED' : 'AFTERNOON_CUTOFF_EXCEEDED',
      `Batas waktu skip makan ${morning ? 'pagi (00:00 WIB)' : 'sore (12:00 WIB)'} sudah terlewat.`);
  }

  if (cancel) await removeTail(client, customerId, target);
  const { rows: [delivery] } = await client.query(`
    UPDATE catering_deliveries SET status = $2, source = 'WEB_PORTAL', updated_at = NOW()
    WHERE id = $1 RETURNING id, subscription_id, delivery_date::text AS delivery_date, session, status, source
  `, [id, cancel ? 'SCHEDULED' : 'SKIPPED']);
  if (!cancel) {
    await appendMeals(client, {
      subscriptionId: target.subscription_id, customerId, packageRow: target,
      startDate: target.delivery_date, afterSession: target.session, source: 'WEB_PORTAL', count: 1,
    });
  }
  return delivery;
}

export function createStudentRouter({ db, guards, sse, now = () => new Date() }) {
  const router = express.Router();
  router.use(guards.requireAuth, (req, res, next) => {
    if (req.user.role !== 'STUDENT') throw failure(403, 'FORBIDDEN', 'Khusus pelanggan.');
    res.locals.customerId = req.user.id ?? req.user.sub;
    next();
  });

  router.get('/dashboard', async (_req, res) => {
    const { customerId } = res.locals;
    const { rows: [profile] } = await db.query(`SELECT ${profileColumns} FROM users WHERE id = $1`, [customerId]);
    const { rows: [subscription] } = await db.query(`
      SELECT s.id, s.package_id, s.status, s.total_meals, s.start_date::text AS start_date, p.name AS package_name
      FROM subscriptions s JOIN packages p ON p.id = s.package_id
      WHERE s.customer_id = $1 AND s.status = 'ACTIVE' ORDER BY s.start_date, s.created_at LIMIT 1
    `, [customerId]);
    const remaining_quota = await getRemainingQuota(db, customerId);
    const { rows: deliveries } = await db.query(`
      SELECT id, subscription_id, delivery_date::text AS delivery_date, session, status, source
      FROM catering_deliveries WHERE customer_id = $1 AND delivery_date >= $2
        AND status IN ('SCHEDULED', 'SKIPPED') ORDER BY delivery_date, (session = 'afternoon')
    `, [customerId, todayWib(now())]);
    const { rows: skip_history } = await db.query(`
      SELECT id, subscription_id, delivery_date::text AS delivery_date, session, status, source, updated_at
      FROM catering_deliveries WHERE customer_id = $1 AND status = 'SKIPPED' ORDER BY updated_at DESC
    `, [customerId]);
    res.json({ profile, subscription: subscription ?? null, remaining_quota, deliveries, skip_history });
  });

  router.post('/subscriptions', async (req, res) => {
    const { package_id, start_date } = validate(subscriptionSchema, req.body);
    const { rows: [subscription] } = await db.query(`
      INSERT INTO subscriptions (customer_id, package_id, status, total_meals, start_date)
      SELECT $1, id, 'PENDING_PAYMENT', meals_included, $3 FROM packages WHERE id = $2 AND is_active
      RETURNING id, package_id, status, total_meals, start_date::text AS start_date
    `, [res.locals.customerId, package_id, start_date ?? todayWib(now())]);
    if (!subscription) throw failure(404, 'PACKAGE_NOT_FOUND', 'Paket tidak tersedia.');
    res.status(201).json({ subscription });
  });

  async function mutate(req, res) {
    const cancel = req.method === 'DELETE';
    const { delivery_id } = validate(skipSchema, cancel ? { delivery_id: req.params.deliveryId } : req.body);
    const delivery = await inTransaction(db, client =>
      changeSkip(client, res.locals.customerId, delivery_id, cancel, now));
    sse?.publish('manifest.updated', { id: randomUUID(), ts: now().toISOString() });
    res.json({ delivery });
  }
  router.post('/skips', mutate);
  router.delete('/skips/:deliveryId', mutate);

  router.patch('/profile', async (req, res) => {
    const patch = validate(profileSchema, req.body);
    const fields = Object.keys(patch);
    const assignments = fields.map((field, index) => `${field} = $${index + 2}`);
    const { rows: [profile] } = await db.query(`
      UPDATE users SET ${assignments.join(', ')}, updated_at = NOW()
      WHERE id = $1 AND role = 'STUDENT' RETURNING ${profileColumns}
    `, [res.locals.customerId, ...Object.values(patch)]);
    if (!profile) throw failure(404, 'PROFILE_NOT_FOUND', 'Profil tidak ditemukan.');
    res.json({ profile });
  });
  return router;
}
