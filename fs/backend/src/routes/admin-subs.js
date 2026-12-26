import express from 'express';
import { randomUUID } from 'node:crypto';
import Joi from 'joi';
import { lockCustomer, scheduleSubscriptionDeliveries } from '../services/deliveries.js';
import { loadMenuLabelMap, resolveLabelsFromMap } from '../services/menus.js';
import { todayWib } from '../services/wib.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const rejectSchema = Joi.object({
  reason: Joi.string().trim().max(300).allow('', null),
  allow_reupload: Joi.boolean().default(false),
}).default({ reason: null, allow_reupload: false });

function httpError(status, code, message, details = {}) {
  return Object.assign(new Error(message), { status, code, details });
}

// Every order flow takes the customer lock before the order row. The reverse order deadlocks with
// a student reopening the same order, whose payment row references the locked subscription.
async function lockSubscription(client, id) {
  const { rows: [owner] } = await client.query('SELECT customer_id FROM subscriptions WHERE id = $1', [id]);
  if (!owner) throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Langganan tidak ditemukan.', {});
  await lockCustomer(client, owner.customer_id);
  const { rows: [sub] } = await client.query(
    'SELECT id, customer_id, package_id, status FROM subscriptions WHERE id = $1 FOR UPDATE', [id],
  );
  return sub;
}

export function createAdminSubsRouter({
  db,
  guards,
  sse,
  scheduleDeliveries = scheduleSubscriptionDeliveries,
  currentDate = todayWib,
}) {
  const router = express.Router();
  router.use(guards.requireAuth, guards.requireAdmin);

  router.get('/subscriptions', async (_req, res) => {
    const { rows } = await db.query(`
      SELECT
        s.id, s.customer_id, s.package_id, s.status, s.total_meals,
        s.start_date::text AS start_date, s.approved_by, s.approved_at, s.created_at,
        u.full_name AS customer_name, u.phone, u.dorm_cluster,
        p.name AS package_name, p.price_idr,
        sp.reference_code,
        COALESCE(sp.amount_idr, p.price_idr) AS amount_idr,
        COALESCE(sp.payment_method, 'QRIS') AS payment_method,
        COALESCE(sp.payment_status, 'UNPAID') AS payment_status,
        (sp.proof_bytes IS NOT NULL) AS has_proof,
        sp.proof_mime, sp.proof_size, sp.proof_uploaded_at,
        COALESCE(sp.customer_note, '') AS customer_note,
        COALESCE(sp.menu_preferences, '[]'::jsonb) AS menu_preferences,
        sp.reject_reason,
        (SELECT COUNT(*)::int FROM catering_deliveries d
          WHERE d.subscription_id = s.id AND d.status = 'SCHEDULED') AS remaining_quota
      FROM subscriptions s
      JOIN users u ON u.id = s.customer_id
      JOIN packages p ON p.id = s.package_id
      LEFT JOIN subscription_payments sp ON sp.subscription_id = s.id
      WHERE s.status = 'PENDING_PAYMENT'
      ORDER BY s.created_at ASC
    `);
    const labelMap = await loadMenuLabelMap(db);
    res.json({
      subscriptions: rows.map((row) => {
        const prefs = Array.isArray(row.menu_preferences) ? row.menu_preferences : [];
        return {
          ...row,
          menu_preferences: prefs,
          menu_preference_labels: resolveLabelsFromMap(prefs, labelMap),
        };
      }),
    });
  });

  router.get('/subscriptions/:id/proof', async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Langganan tidak ditemukan.', {});
    }
    const { rows: [row] } = await db.query(
      'SELECT proof_mime, proof_bytes FROM subscription_payments WHERE subscription_id = $1',
      [id],
    );
    if (!row?.proof_bytes || !row.proof_mime) {
      throw httpError(404, 'PROOF_NOT_FOUND', 'Bukti pembayaran belum diunggah.', {});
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

  router.post('/subscriptions/:id/approve', async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Langganan tidak ditemukan.', {});
    }
    const adminId = req.user?.id ?? req.user?.sub ?? null;
    const client = await db.connect();
    let subscription;
    try {
      await client.query('BEGIN');
      const sub = await lockSubscription(client, id);
      if (sub.status !== 'PENDING_PAYMENT') {
        throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Hanya langganan PENDING_PAYMENT yang dapat disetujui.', {
          status: sub.status,
        });
      }

      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [sub.customer_id]);
      const pkgResult = await client.query('SELECT * FROM packages WHERE id = $1', [sub.package_id]);
      const packageRow = pkgResult.rows[0];
      if (!packageRow) {
        throw httpError(404, 'PACKAGE_NOT_FOUND', 'Paket tidak ditemukan.', {});
      }

      const updatedResult = await client.query(
        `UPDATE subscriptions
         SET status = 'ACTIVE', approved_by = $2, approved_at = NOW()
         WHERE id = $1 AND status = 'PENDING_PAYMENT'
         RETURNING *, start_date::text AS start_date`,
        [id, adminId],
      );
      subscription = updatedResult.rows[0];
      if (!subscription) {
        throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Langganan sudah diproses.', {});
      }

      await client.query(
        `UPDATE subscription_payments
         SET payment_status = 'VERIFIED', verified_by = $2, verified_at = NOW(),
             reject_reason = NULL, updated_at = NOW()
         WHERE subscription_id = $1`,
        [id, adminId],
      );

      const startResult = await client.query(
        `SELECT MAX(delivery_date)::text AS start_date
         FROM catering_deliveries
         WHERE customer_id = $1 AND status = 'SCHEDULED'`,
        [sub.customer_id],
      );
      const startDate = startResult.rows[0]?.start_date ?? currentDate();

      await scheduleDeliveries(client, {
        subscriptionId: sub.id,
        customerId: sub.customer_id,
        packageRow,
        startDate,
        source: 'SYSTEM',
      });

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    res.json({ subscription });
  });

  router.post('/subscriptions/:id/reject', async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Langganan tidak ditemukan.', {});
    }
    const { value: body, error } = rejectSchema.validate(req.body ?? {}, { abortEarly: false });
    if (error) {
      throw httpError(400, 'VALIDATION_ERROR', 'Data penolakan tidak valid.', {
        fields: error.details.map((item) => item.path.join('.')),
      });
    }
    const reason = body.reason && body.reason.length ? body.reason : null;
    const allowReupload = Boolean(body.allow_reupload);
    const adminId = req.user?.id ?? req.user?.sub ?? null;

    const client = await db.connect();
    let subscription;
    try {
      await client.query('BEGIN');
      const sub = await lockSubscription(client, id);
      if (sub.status !== 'PENDING_PAYMENT') {
        throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Hanya langganan PENDING_PAYMENT yang dapat ditolak.', {
          status: sub.status,
        });
      }
      if (allowReupload) {
        const currentResult = await client.query('SELECT *, start_date::text AS start_date FROM subscriptions WHERE id = $1', [id]);
        subscription = currentResult.rows[0];
      } else {
        const updatedResult = await client.query(
          `UPDATE subscriptions SET status = 'CANCELLED'
           WHERE id = $1 AND status = 'PENDING_PAYMENT'
           RETURNING *, start_date::text AS start_date`,
          [id],
        );
        subscription = updatedResult.rows[0];
        if (!subscription) {
          throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Langganan sudah diproses.', {});
        }
      }
      await client.query(
        `UPDATE subscription_payments
         SET payment_status = 'REJECTED', reject_reason = $2,
             verified_by = $3, verified_at = NOW(), updated_at = NOW()
         WHERE subscription_id = $1`,
        [id, reason, adminId],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    res.json({ subscription, allow_reupload: allowReupload });
  });

  return router;
}
