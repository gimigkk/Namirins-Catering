import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { appendMeals, finalizeSession, markExhaustedIfDone, lockCustomer, removeReplacement } from '../services/deliveries.js';
import { loadScheduledMenusForDate } from '../services/menus.js';
import { loadSkipCutoffs } from '../services/skip-cutoffs.js';
import { isCalendarDate, todayWib } from '../services/wib.js';

const STATUSES = new Set(['SCHEDULED', 'SKIPPED', 'DELIVERED', 'CANCELLED']);
const SESSIONS = new Set(['morning', 'afternoon']);
const MAX_BIGINT = 9223372036854775807n;

function requestError(status, code, message) {
  return Object.assign(new Error(message), { status, code, details: {} });
}

export function createAdminManifestRouter({
  db,
  guards,
  sse,
  deliveries = { finalizeSession, markExhaustedIfDone, lockCustomer },
  currentDate = todayWib,
  enqueueAnalyticsFinalization,
}) {
  const router = Router();
  router.use(guards.requireAuth, guards.requireAdmin);

  function publishManifestUpdated() {
    try {
      sse?.publish?.('manifest.updated', { id: randomUUID(), ts: new Date().toISOString() });
    } catch {
      // SSE failures must not fail a committed write.
    }
  }

  router.get('/manifest', async (req, res) => {
    const requested = req.query.date;
    const date = requested === undefined || requested === '' ? currentDate() : requested;
    if (!isCalendarDate(date)) {
      throw requestError(400, 'INVALID_DATE', 'Tanggal manifest harus berformat YYYY-MM-DD.');
    }
    const { rows } = await db.query(
      `SELECT d.id, d.subscription_id, d.customer_id,
              to_char(d.delivery_date, 'YYYY-MM-DD') AS delivery_date,
              d.session, d.status, d.source,
              u.full_name, u.dorm_cluster, u.room_detail, u.allergens, u.dietary_notes
         FROM catering_deliveries d
         JOIN users u ON u.id = d.customer_id
        WHERE d.delivery_date = $1
        ORDER BY d.session, u.dorm_cluster, u.full_name, d.id`,
      [date],
    );
    const [scheduled_menus, skip_cutoffs] = await Promise.all([
      loadScheduledMenusForDate(db, date),
      loadSkipCutoffs(db),
    ]);
    res.json({ date, deliveries: rows, scheduled_menus, skip_cutoffs });
  });

  router.patch('/deliveries/:id', async (req, res) => {
    const id = req.params.id;
    if (!/^[1-9]\d{0,18}$/.test(id) || BigInt(id) > MAX_BIGINT) {
      throw requestError(400, 'INVALID_DELIVERY_ID', 'ID pengantaran tidak valid.');
    }
    const status = req.body?.status;
    if (!STATUSES.has(status)) {
      throw requestError(400, 'INVALID_STATUS', 'Status pengantaran tidak valid.');
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const {rows:[target]}=await client.query('SELECT customer_id FROM catering_deliveries WHERE id=$1',[id]);
      if(!target)throw requestError(404,'DELIVERY_NOT_FOUND','Pengantaran tidak ditemukan.');
      await lockCustomer(client,target.customer_id);
      const { rows: [before] } = await client.query(
        `SELECT d.id, d.status, d.subscription_id, d.delivery_date::text AS delivery_date, d.session, p.delivery_days, p.sessions_allowed
           FROM catering_deliveries d JOIN subscriptions s ON s.id = d.subscription_id JOIN packages p ON p.id = s.package_id
          WHERE d.id = $1 AND s.status IN ('ACTIVE', 'EXHAUSTED')`,
        [id],
      );
      if (before?.status === 'SKIPPED' && status !== 'SKIPPED') await removeReplacement(client, before);
      const { rows: [delivery] } = await client.query(
        `UPDATE catering_deliveries
            SET status = $2, source = 'ADMIN_MANUAL', updated_at = NOW()
          WHERE id = $1
          RETURNING id, subscription_id, customer_id,
                    to_char(delivery_date, 'YYYY-MM-DD') AS delivery_date,
                    session, status, source, updated_at`,
        [id, status],
      );
      if (!delivery) {
        throw requestError(404, 'DELIVERY_NOT_FOUND', 'Pengantaran tidak ditemukan.');
      }
      if (before && status === 'SKIPPED' && before.status !== 'SKIPPED') {
        await appendMeals(client, {
          subscriptionId: before.subscription_id, customerId: target.customer_id, packageRow: before,
          startDate: before.delivery_date, afterSession: before.session, source: 'ADMIN_MANUAL', count: 1,
        });
      }
      if (status === 'DELIVERED' || status === 'CANCELLED') {
        await deliveries.markExhaustedIfDone(client, delivery.subscription_id);
      } else {
        // The order has a meal to come again. Without this the student cannot see the order or skip the meal.
        await client.query("UPDATE subscriptions SET status = 'ACTIVE' WHERE id = $1 AND status = 'EXHAUSTED'", [delivery.subscription_id]);
      }
      await client.query('COMMIT');
      publishManifestUpdated();
      res.json({ delivery });
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23505') {
        throw requestError(409, 'DELIVERY_SLOT_CONFLICT', 'Slot pengantaran aktif sudah ada.');
      }
      throw error;
    } finally {
      client.release();
    }
  });

  router.post('/deliveries/finalize-session', async (req, res) => {
    const { date, session } = req.body ?? {};
    if (!isCalendarDate(date)) {
      throw requestError(400, 'INVALID_DATE', 'Tanggal harus berformat YYYY-MM-DD.');
    }
    if (!SESSIONS.has(session)) {
      throw requestError(400, 'INVALID_SESSION', 'Sesi harus morning atau afternoon.');
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await deliveries.finalizeSession(client, { date, session });
      await enqueueAnalyticsFinalization?.(client, date, session);
      await client.query('COMMIT');
      publishManifestUpdated();
      res.json({ date, session });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  return router;
}
