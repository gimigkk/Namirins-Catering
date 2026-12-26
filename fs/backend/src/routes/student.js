import { randomUUID } from 'node:crypto';
import express from 'express';
import { enqueuePaymentNotice } from '../services/payment-notice.js';
import Joi from 'joi';
import { appendMeals, getRemainingQuota, inTransaction, lockCustomer, removeReplacement } from '../services/deliveries.js';
import { createIpLimiter } from '../services/otp.js';
import {
  ALLOWED_PROOF_MIMES,
  MAX_PENDING_SUBSCRIPTIONS,
  MAX_PROOF_BYTES,
  detectImageMime,
  generateReferenceCode,
  loadPaymentInfo,
} from '../services/payment-proof.js';
import {
  formatMenuItem,
  loadMenuLabelMap,
  loadMenuOptionsForShowcase,
  loadTodayAndUpcomingMenus,
  resolveLabelsFromMap,
} from '../services/menus.js';
import { formatCutoffLabel, loadSkipCutoffs } from '../services/skip-cutoffs.js';
import { isBeforeCutoff, isCalendarDate, todayWib } from '../services/wib.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_START_DAYS_AHEAD = 30;
const profileColumns = 'id, full_name, phone, dorm_cluster, room_detail, dietary_notes, allergens';
const profileSchema = Joi.object({
  full_name: Joi.string().trim().max(120),
  dorm_cluster: Joi.string().trim().max(64),
  room_detail: Joi.string().trim().max(255).allow('', null),
  dietary_notes: Joi.string().trim().max(2000).allow(''),
  allergens: Joi.array().items(Joi.string().trim().max(64)),
}).min(1);
const dateString = Joi.string().custom((date, helpers) => (isCalendarDate(date) ? date : helpers.error('any.invalid')));
const subscriptionSchema = Joi.object({
  package_id: Joi.string().guid().required(),
  start_date: dateString,
});
const checkoutPatchSchema = Joi.object({
  customer_note: Joi.string().trim().max(300).allow(''),
  payment_method: Joi.string().valid('QRIS', 'WA_MANUAL'),
  start_date: dateString,
  menu_preferences: Joi.array().items(Joi.string().trim().min(1).max(64)).max(20).unique(),
}).min(1);
const skipSchema = Joi.object({
  delivery_id: Joi.alternatives().try(
    Joi.number().integer().positive().strict(),
    Joi.string().pattern(/^[1-9]\d{0,18}$/).custom((id, helpers) =>
      BigInt(id) <= 9223372036854775807n ? id : helpers.error('any.invalid')),
  ).required(),
});

function assertStartDateWindow(date, today) {
  if (!date) return today;
  const maxDate = new Date(`${today}T00:00:00Z`);
  maxDate.setUTCDate(maxDate.getUTCDate() + MAX_START_DAYS_AHEAD);
  const maxIso = maxDate.toISOString().slice(0, 10);
  if (date < today || date > maxIso) {
    throw failure(400, 'INVALID_START_DATE', `Tanggal mulai harus antara ${today} dan ${maxIso}.`, {
      fields: ['start_date'],
    });
  }
  return date;
}

function assertUuid(id) {
  if (!UUID_RE.test(String(id || ''))) {
    throw failure(404, 'SUBSCRIPTION_NOT_FOUND', 'Pesanan tidak ditemukan.');
  }
  return id;
}

function hasCompleteAddress(user) {
  const cluster = String(user?.dorm_cluster || '').trim();
  const room = String(user?.room_detail || '').trim();
  return Boolean(cluster && cluster.toUpperCase() !== 'UNASSIGNED' && room);
}

function assertCompleteAddress(user) {
  if (!hasCompleteAddress(user)) {
    throw failure(
      400,
      'ADDRESS_REQUIRED',
      'Lengkapi klaster pengantaran dan kamar/detail lokasi di profil sebelum checkout.',
      { fields: ['dorm_cluster', 'room_detail'] },
    );
  }
}

async function createPaymentRow(client, { subscriptionId, customerId, amountIdr, now }) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const code = generateReferenceCode(now());
    try {
      await client.query('SAVEPOINT payment_ref');
      const { rows: [payment] } = await client.query(`
        INSERT INTO subscription_payments (subscription_id, customer_id, reference_code, amount_idr, payment_method, payment_status)
        VALUES ($1, $2, $3, $4, 'QRIS', 'UNPAID')
        ON CONFLICT (subscription_id) DO NOTHING
        RETURNING id, reference_code, amount_idr, payment_method, payment_status,
          (proof_bytes IS NOT NULL) AS has_proof, proof_uploaded_at, customer_note, reject_reason
      `, [subscriptionId, customerId, code, amountIdr]);
      await client.query('RELEASE SAVEPOINT payment_ref');
      if (payment) return payment;
      const { rows: [existing] } = await client.query(`
        SELECT id, reference_code, amount_idr, payment_method, payment_status,
          (proof_bytes IS NOT NULL) AS has_proof, proof_uploaded_at, customer_note, reject_reason
        FROM subscription_payments WHERE subscription_id = $1
      `, [subscriptionId]);
      return existing;
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT payment_ref');
      if (error?.code === '23505' && attempt < 3) continue;
      throw error;
    }
  }
  throw failure(500, 'REFERENCE_CODE_ERROR', 'Gagal membuat kode pesanan.');
}

async function loadCheckoutRow(db, subscriptionId, customerId) {
  const { rows: [row] } = await db.query(`
    SELECT
      s.id, s.package_id, s.status, s.total_meals, s.start_date::text AS start_date, s.created_at,
      p.code AS package_code, p.name AS package_name, p.price_idr AS current_price_idr,
      p.sessions_allowed, p.delivery_days,
      u.full_name AS customer_name, u.phone AS customer_phone, u.dorm_cluster, u.room_detail,
      u.dietary_notes AS customer_dietary_notes, u.allergens AS customer_allergens,
      sp.reference_code,
      COALESCE(sp.amount_idr, p.price_idr) AS amount_idr,
      COALESCE(sp.payment_method, 'QRIS') AS payment_method,
      COALESCE(sp.payment_status, 'UNPAID') AS payment_status,
      (sp.proof_bytes IS NOT NULL) AS has_proof,
      sp.proof_mime, sp.proof_size, sp.proof_uploaded_at,
      COALESCE(sp.customer_note, '') AS customer_note,
      COALESCE(sp.menu_preferences, '[]'::jsonb) AS menu_preferences,
      sp.reject_reason
    FROM subscriptions s
    JOIN packages p ON p.id = s.package_id
    JOIN users u ON u.id = s.customer_id
    LEFT JOIN subscription_payments sp ON sp.subscription_id = s.id
    WHERE s.id = $1 AND s.customer_id = $2
  `, [subscriptionId, customerId]);
  if (!row) return null;
  const prefs = Array.isArray(row.menu_preferences) ? row.menu_preferences : [];
  const labelMap = await loadMenuLabelMap(db);
  return { ...row, menu_preferences: prefs, menu_preference_labels: resolveLabelsFromMap(prefs, labelMap) };
}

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
  const cutoffs = await loadSkipCutoffs(client);
  if (!isBeforeCutoff(target.session, target.delivery_date, now(), cutoffs)) {
    const morning = target.session === 'morning';
    throw failure(409, morning ? 'MORNING_CUTOFF_EXCEEDED' : 'AFTERNOON_CUTOFF_EXCEEDED',
      `Batas waktu skip makan ${morning ? 'pagi' : 'sore'} (${formatCutoffLabel(cutoffs, target.session)}) sudah terlewat.`);
  }

  if (cancel) await removeReplacement(client, target);
  const { rows: [delivery] } = await client.query(`
    UPDATE catering_deliveries SET status = $2, source = 'WEB_PORTAL', updated_at = NOW()
    WHERE id = $1 RETURNING id, subscription_id, delivery_date::text AS delivery_date, session, status, source
  `, [id, cancel ? 'SCHEDULED' : 'SKIPPED']);
  if (!cancel) {
    await appendMeals(client, {
      subscriptionId: target.subscription_id, customerId, packageRow: target,
      startDate: target.delivery_date, afterSession: target.session, source: 'WEB_PORTAL', count: 1, now: now(),
    });
  }
  return delivery;
}

export function createStudentRouter({ db, config, guards, sse, now = () => new Date() }) {
  const router = express.Router();
  const limitProofUpload = createIpLimiter({ max: 20, windowMs: 15 * 60 * 1000 });
  const rawProofParser = express.raw({ type: ALLOWED_PROOF_MIMES, limit: MAX_PROOF_BYTES });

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
    const { rows: rawDeliveries } = await db.query(`
      SELECT d.id, d.subscription_id, d.delivery_date::text AS delivery_date, d.session, d.status, d.source,
             mi.id AS mi_id, mi.code AS mi_code, mi.name AS mi_name, mi.category AS mi_category,
             mi.description AS mi_description, mi.allergens AS mi_allergens,
             mi.default_photo_slot AS mi_default_photo_slot,
             (mi.photo_bytes IS NOT NULL) AS mi_has_photo,
             mi.photo_updated_at AS mi_photo_updated_at, mi.is_active AS mi_is_active
      FROM catering_deliveries d
      LEFT JOIN menu_schedule ms ON ms.menu_date = d.delivery_date AND ms.session = d.session
      LEFT JOIN menu_items mi ON mi.id = ms.menu_item_id
      WHERE d.customer_id = $1 AND d.delivery_date >= $2
        AND d.status IN ('SCHEDULED', 'SKIPPED')
      ORDER BY d.delivery_date, (d.session = 'afternoon')
    `, [customerId, todayWib(now())]);
    const deliveries = rawDeliveries.map((row) => ({
      id: row.id,
      subscription_id: row.subscription_id,
      delivery_date: row.delivery_date,
      session: row.session,
      status: row.status,
      source: row.source,
      menu_item: row.mi_id ? formatMenuItem({
        id: row.mi_id,
        code: row.mi_code,
        name: row.mi_name,
        category: row.mi_category,
        description: row.mi_description,
        allergens: row.mi_allergens,
        default_photo_slot: row.mi_default_photo_slot,
        has_photo: row.mi_has_photo,
        photo_updated_at: row.mi_photo_updated_at,
        is_active: row.mi_is_active,
      }) : null,
    }));
    const { rows: skip_history } = await db.query(`
      SELECT id, subscription_id, delivery_date::text AS delivery_date, session, status, source, updated_at
      FROM catering_deliveries WHERE customer_id = $1 AND status = 'SKIPPED' ORDER BY updated_at DESC
    `, [customerId]);
    const { rows: pending_subscriptions } = await db.query(`
      SELECT
        s.id, s.package_id, s.status, s.total_meals, s.start_date::text AS start_date, s.created_at,
        p.name AS package_name,
        sp.reference_code,
        COALESCE(sp.amount_idr, p.price_idr) AS amount_idr,
        COALESCE(sp.payment_method, 'QRIS') AS payment_method,
        COALESCE(sp.payment_status, 'UNPAID') AS payment_status,
        (sp.proof_bytes IS NOT NULL) AS has_proof,
        sp.proof_uploaded_at, sp.reject_reason
      FROM subscriptions s
      JOIN packages p ON p.id = s.package_id
      LEFT JOIN subscription_payments sp ON sp.subscription_id = s.id
      WHERE s.customer_id = $1 AND s.status = 'PENDING_PAYMENT'
      ORDER BY s.created_at DESC
    `, [customerId]);
    const payment_info = await loadPaymentInfo(db, config);
    const [menu_options, { today_menu }, skip_cutoffs] = await Promise.all([
      loadMenuOptionsForShowcase(db),
      loadTodayAndUpcomingMenus(db, todayWib(now()), 1),
      loadSkipCutoffs(db),
    ]);
    res.json({
      profile,
      subscription: subscription ?? null,
      remaining_quota,
      deliveries,
      skip_history,
      pending_subscriptions,
      payment_info,
      menu_options,
      today_menu,
      skip_cutoffs,
    });
  });

  router.post('/subscriptions', async (req, res) => {
    const { package_id, start_date } = validate(subscriptionSchema, req.body);
    const chosenStart = assertStartDateWindow(start_date, todayWib(now()));
    const { customerId } = res.locals;

    const result = await inTransaction(db, async (client) => {
      await lockCustomer(client, customerId);
      const { rows: pendingRows } = await client.query(`
        SELECT s.id, s.package_id, s.status, s.total_meals, s.start_date::text AS start_date,
          p.price_idr, sp.id AS payment_id, sp.reference_code, sp.amount_idr,
          sp.payment_method, sp.payment_status, (sp.proof_bytes IS NOT NULL) AS has_proof
        FROM subscriptions s
        JOIN packages p ON p.id = s.package_id
        LEFT JOIN subscription_payments sp ON sp.subscription_id = s.id
        WHERE s.customer_id = $1 AND s.status = 'PENDING_PAYMENT'
        ORDER BY s.created_at DESC
      `, [customerId]);

      const reusable = pendingRows.find(
        (row) => row.package_id === package_id && (!row.payment_status || row.payment_status === 'UNPAID'),
      );
      if (reusable) {
        let payment = reusable;
        if (!reusable.payment_id) {
          payment = await createPaymentRow(client, {
            subscriptionId: reusable.id,
            customerId,
            amountIdr: reusable.price_idr,
            now,
          });
        }
        return {
          reused: true,
          subscription: {
            id: reusable.id,
            package_id: reusable.package_id,
            status: reusable.status,
            total_meals: reusable.total_meals,
            start_date: reusable.start_date,
            reference_code: payment.reference_code,
            amount_idr: payment.amount_idr,
            payment_method: payment.payment_method,
            payment_status: payment.payment_status,
            has_proof: Boolean(payment.has_proof),
          },
        };
      }

      if (pendingRows.length >= MAX_PENDING_SUBSCRIPTIONS) {
        throw failure(
          409,
          'TOO_MANY_PENDING',
          `Kamu masih memiliki ${MAX_PENDING_SUBSCRIPTIONS} pesanan menunggu pembayaran. Selesaikan atau batalkan salah satunya terlebih dahulu.`,
        );
      }

      const { rows: [pkg] } = await client.query(
        'SELECT id, meals_included, price_idr FROM packages WHERE id = $1 AND is_active',
        [package_id],
      );
      if (!pkg) throw failure(404, 'PACKAGE_NOT_FOUND', 'Paket tidak tersedia.');

      const { rows: [sub] } = await client.query(`
        INSERT INTO subscriptions (customer_id, package_id, status, total_meals, start_date)
        VALUES ($1, $2, 'PENDING_PAYMENT', $3, $4)
        RETURNING id, package_id, status, total_meals, start_date::text AS start_date
      `, [customerId, pkg.id, pkg.meals_included, chosenStart]);

      const payment = await createPaymentRow(client, {
        subscriptionId: sub.id,
        customerId,
        amountIdr: pkg.price_idr,
        now,
      });

      return {
        reused: false,
        subscription: {
          ...sub,
          reference_code: payment.reference_code,
          amount_idr: payment.amount_idr,
          payment_method: payment.payment_method,
          payment_status: payment.payment_status,
          has_proof: Boolean(payment.has_proof),
        },
      };
    });

    res.status(result.reused ? 200 : 201).json(result);
  });

  router.get('/subscriptions/:id/checkout', async (req, res) => {
    const id = assertUuid(req.params.id);
    const checkout = await loadCheckoutRow(db, id, res.locals.customerId);
    if (!checkout) throw failure(404, 'SUBSCRIPTION_NOT_FOUND', 'Pesanan tidak ditemukan.');
    const payment_info = await loadPaymentInfo(db, config);
    const [menu_options, { today_menu }, skip_cutoffs] = await Promise.all([
      loadMenuOptionsForShowcase(db),
      loadTodayAndUpcomingMenus(db, todayWib(now()), 1),
      loadSkipCutoffs(db),
    ]);
    res.json({ checkout, payment_info, menu_options, today_menu, skip_cutoffs });
  });

  router.patch('/subscriptions/:id/checkout', async (req, res) => {
    const id = assertUuid(req.params.id);
    const patch = validate(checkoutPatchSchema, req.body);
    const { customerId } = res.locals;

    const checkout = await inTransaction(db, async (client) => {
      await lockCustomer(client, customerId);
      const { rows: [sub] } = await client.query(`
        SELECT s.id, s.status, p.price_idr
        FROM subscriptions s
        JOIN packages p ON p.id = s.package_id
        WHERE s.id = $1 AND s.customer_id = $2
        FOR UPDATE OF s
      `, [id, customerId]);
      if (!sub) throw failure(404, 'SUBSCRIPTION_NOT_FOUND', 'Pesanan tidak ditemukan.');
      if (sub.status !== 'PENDING_PAYMENT') {
        throw failure(409, 'INVALID_STATUS', 'Pesanan ini sudah diproses dan tidak dapat diubah.');
      }
      const payment = await createPaymentRow(client, {
        subscriptionId: sub.id,
        customerId,
        amountIdr: sub.price_idr,
        now,
      });
      if (patch.start_date) {
        if (payment.payment_status === 'SUBMITTED' || payment.payment_status === 'VERIFIED') {
          throw failure(409, 'INVALID_STATUS', 'Tanggal mulai tidak dapat diubah setelah bukti pembayaran dikirim.');
        }
        const validStart = assertStartDateWindow(patch.start_date, todayWib(now()));
        await client.query('UPDATE subscriptions SET start_date = $2 WHERE id = $1', [sub.id, validStart]);
      }
      const updates = [];
      const values = [sub.id];
      if (Object.hasOwn(patch, 'customer_note')) {
        values.push(patch.customer_note);
        updates.push(`customer_note = $${values.length}`);
      }
      if (Object.hasOwn(patch, 'payment_method')) {
        values.push(patch.payment_method);
        updates.push(`payment_method = $${values.length}`);
      }
      if (Object.hasOwn(patch, 'menu_preferences')) {
        if (patch.menu_preferences.length > 0) {
          const labelMap = await loadMenuLabelMap(client);
          const invalid = patch.menu_preferences.filter((code) => !labelMap.has(code));
          if (invalid.length > 0) {
            throw failure(400, 'VALIDATION_ERROR', 'Pilihan menu tidak ditemukan.');
          }
        }
        values.push(JSON.stringify(patch.menu_preferences));
        updates.push(`menu_preferences = $${values.length}::jsonb`);
      }
      if (updates.length) {
        await client.query(`
          UPDATE subscription_payments SET ${updates.join(', ')}, updated_at = NOW()
          WHERE subscription_id = $1
        `, values);
      }
      return loadCheckoutRow(client, sub.id, customerId);
    });

    res.json({ checkout });
  });

  router.put('/subscriptions/:id/proof', limitProofUpload, rawProofParser, async (req, res) => {
    const id = assertUuid(req.params.id);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw failure(400, 'INVALID_IMAGE', 'File bukti harus berupa gambar JPG, PNG, atau WebP.');
    }
    if (req.body.length > MAX_PROOF_BYTES) {
      throw failure(413, 'PAYLOAD_TOO_LARGE', 'Ukuran foto bukti maksimal 3 MB.');
    }
    const mime = detectImageMime(req.body);
    if (!mime) {
      throw failure(400, 'INVALID_IMAGE', 'Format gambar tidak valid. Gunakan foto JPG, PNG, atau WebP.');
    }

    const { customerId } = res.locals;
    const payment = await inTransaction(db, async (client) => {
      await lockCustomer(client, customerId);
      const { rows: [sub] } = await client.query(`
        SELECT s.id, s.status, p.price_idr
        FROM subscriptions s
        JOIN packages p ON p.id = s.package_id
        WHERE s.id = $1 AND s.customer_id = $2
        FOR UPDATE OF s
      `, [id, customerId]);
      if (!sub) throw failure(404, 'SUBSCRIPTION_NOT_FOUND', 'Pesanan tidak ditemukan.');
      if (sub.status !== 'PENDING_PAYMENT') {
        throw failure(409, 'INVALID_STATUS', 'Pesanan ini sudah diproses dan tidak menerima unggahan bukti baru.');
      }
      const { rows: [userAddress] } = await client.query(
        'SELECT dorm_cluster, room_detail FROM users WHERE id = $1',
        [customerId],
      );
      assertCompleteAddress(userAddress);
      await createPaymentRow(client, {
        subscriptionId: sub.id,
        customerId,
        amountIdr: sub.price_idr,
        now,
      });
      // The subscription row above serializes retries and replacements.
      const { rows: [duplicate] } = await client.query(`
        SELECT id, subscription_id, reference_code, amount_idr, payment_method, payment_status,
          proof_mime, proof_size, true AS has_proof, proof_uploaded_at, customer_note, reject_reason
        FROM subscription_payments
        WHERE subscription_id = $1 AND payment_status = 'SUBMITTED' AND proof_bytes = $2
      `, [id, req.body]);
      if (duplicate) return duplicate;
      const { rows: [updated] } = await client.query(`
        UPDATE subscription_payments
        SET proof_mime = $2, proof_bytes = $3, proof_size = $4,
            proof_uploaded_at = clock_timestamp(), payment_status = 'SUBMITTED',
            reject_reason = NULL, updated_at = NOW()
        WHERE subscription_id = $1
        RETURNING id, subscription_id, reference_code, amount_idr, payment_method, payment_status,
          proof_mime, proof_size, (proof_bytes IS NOT NULL) AS has_proof,
          proof_uploaded_at, customer_note, reject_reason
      `, [sub.id, mime, req.body, req.body.length]);
      await enqueuePaymentNotice(client, updated, config);
      return updated;
    });

    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: now().toISOString() });
    res.json({ payment });
  });

  router.get('/subscriptions/:id/proof', async (req, res) => {
    const id = assertUuid(req.params.id);
    const { rows: [row] } = await db.query(`
      SELECT proof_mime, proof_bytes FROM subscription_payments
      WHERE subscription_id = $1 AND customer_id = $2
    `, [id, res.locals.customerId]);
    if (!row?.proof_bytes || !row.proof_mime) {
      throw failure(404, 'PROOF_NOT_FOUND', 'Bukti pembayaran belum diunggah.');
    }
    res
      .status(200)
      .set('Content-Type', row.proof_mime)
      .set('Content-Disposition', 'inline')
      .set('X-Content-Type-Options', 'nosniff')
      .set('Cache-Control', 'private, no-store')
      .set('Content-Length', String(row.proof_bytes.length))
      .send(row.proof_bytes);
  });

  router.delete('/subscriptions/:id', async (req, res) => {
    const id = assertUuid(req.params.id);
    const { customerId } = res.locals;
    const subscription = await inTransaction(db, async (client) => {
      await lockCustomer(client, customerId);
      const { rows: [sub] } = await client.query(`
        SELECT id, status FROM subscriptions WHERE id = $1 AND customer_id = $2 FOR UPDATE
      `, [id, customerId]);
      if (!sub) throw failure(404, 'SUBSCRIPTION_NOT_FOUND', 'Pesanan tidak ditemukan.');
      if (sub.status !== 'PENDING_PAYMENT') {
        throw failure(409, 'INVALID_STATUS', 'Hanya pesanan menunggu pembayaran yang dapat dibatalkan.');
      }
      const { rows: [cancelled] } = await client.query(`
        UPDATE subscriptions SET status = 'CANCELLED' WHERE id = $1
        RETURNING id, package_id, status, total_meals, start_date::text AS start_date
      `, [sub.id]);
      await client.query(`
        UPDATE subscription_payments
        SET payment_status = 'REJECTED',
            reject_reason = COALESCE(reject_reason, 'Dibatalkan oleh pelanggan.'),
            updated_at = NOW()
        WHERE subscription_id = $1 AND payment_status <> 'VERIFIED'
      `, [sub.id]);
      return cancelled;
    });
    res.json({ subscription });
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
