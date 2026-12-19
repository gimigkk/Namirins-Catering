import express from 'express';
import { randomUUID } from 'node:crypto';
import { scheduleSubscriptionDeliveries } from '../services/deliveries.js';
import { todayWib } from '../services/wib.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function httpError(status, code, message, details = {}) {
  return Object.assign(new Error(message), { status, code, details });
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
        (SELECT COUNT(*)::int FROM catering_deliveries d
          WHERE d.subscription_id = s.id AND d.status = 'SCHEDULED') AS remaining_quota
      FROM subscriptions s
      JOIN users u ON u.id = s.customer_id
      JOIN packages p ON p.id = s.package_id
      WHERE s.status = 'PENDING_PAYMENT'
      ORDER BY s.created_at ASC
    `);
    res.json({ subscriptions: rows });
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
      const subResult = await client.query(
        `SELECT id, customer_id, package_id, status
         FROM subscriptions WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const sub = subResult.rows[0];
      if (!sub) {
        throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Langganan tidak ditemukan.', {});
      }
      if (sub.status !== 'PENDING_PAYMENT') {
        throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Hanya langganan PENDING_PAYMENT yang dapat disetujui.', {
          status: sub.status,
        });
      }

      await client.query(`SELECT pg_advisory_xact_lock(hashtext('cust:' || $1::text))`, [sub.customer_id]);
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
         RETURNING *`,
        [id, adminId],
      );
      subscription = updatedResult.rows[0];
      if (!subscription) {
        throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Langganan sudah diproses.', {});
      }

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
    const client = await db.connect();
    let subscription;
    try {
      await client.query('BEGIN');
      const subResult = await client.query(
        'SELECT id, status FROM subscriptions WHERE id = $1 FOR UPDATE',
        [id],
      );
      const sub = subResult.rows[0];
      if (!sub) {
        throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Langganan tidak ditemukan.', {});
      }
      if (sub.status !== 'PENDING_PAYMENT') {
        throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Hanya langganan PENDING_PAYMENT yang dapat ditolak.', {
          status: sub.status,
        });
      }
      const updatedResult = await client.query(
        `UPDATE subscriptions SET status = 'CANCELLED'
         WHERE id = $1 AND status = 'PENDING_PAYMENT'
         RETURNING *`,
        [id],
      );
      subscription = updatedResult.rows[0];
      if (!subscription) {
        throw httpError(409, 'SUBSCRIPTION_NOT_PENDING', 'Langganan sudah diproses.', {});
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    res.json({ subscription });
  });

  return router;
}
