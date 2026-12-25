import { isBeforeCutoff, todayWib } from './wib.js';

export async function getRemainingQuota(client, customerId) {
  const { rows } = await client.query(`
    SELECT COUNT(*)::int AS remaining_quota FROM catering_deliveries
    WHERE customer_id = $1 AND status = 'SCHEDULED'
  `, [customerId]);
  return rows[0].remaining_quota;
}

export async function lockCustomer(client, customerId) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('cust:' || $1::text))", [customerId]);
}

// Call inside the customer transaction. A skipped last meal must still anchor its replacement.
export async function appendMeals(client, {
  subscriptionId, customerId, packageRow, startDate, source, count, afterSession, now = new Date(),
}) {
  const days = new Set(packageRow.delivery_days.filter(day => day >= 1 && day <= 7));
  const sessions = ['morning', 'afternoon'].filter(s => packageRow.sessions_allowed.includes(s));
  if (!days.size || !sessions.length || !Number.isInteger(count) || count <= 0) {
    throw Object.assign(new Error('Jadwal paket tidak valid.'), {
      status: 409, code: 'INVALID_PACKAGE_SCHEDULE', details: {},
    });
  }

  const { rows } = await client.query(`
    SELECT delivery_date::text AS delivery_date, session, status FROM catering_deliveries
    WHERE customer_id = $1 AND delivery_date >= $2
      AND status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED')
  `, [customerId, startDate]);
  // Lexical session order is the reverse of meal order.
  const slot = (date, session) => date + (session === 'morning' ? '1' : '2');
  let last = afterSession ? slot(startDate, afterSession) : startDate;
  const occupied = new Set();
  for (const row of rows) {
    const key = slot(row.delivery_date, row.session);
    occupied.add(key);
    if (row.status === 'SCHEDULED' && key > last) last = key;
  }

  const dates = [];
  const meals = [];
  const cursor = new Date(last.slice(0, 10) + 'T00:00:00Z');
  while (dates.length < count) {
    const date = cursor.toISOString().slice(0, 10);
    if (days.has(cursor.getUTCDay() || 7)) {
      for (const session of sessions) {
        const key = slot(date, session);
        if (key <= last || occupied.has(key) || !isBeforeCutoff(session, date, now)) continue;
        dates.push(date);
        meals.push(session);
        if (dates.length === count) break;
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  const result = await client.query(`
    INSERT INTO catering_deliveries (subscription_id, customer_id, delivery_date, session, source)
    SELECT $1, $2, d, meal, $3 FROM unnest($4::date[], $5::text[]) AS slots(d, meal)
  `, [subscriptionId, customerId, source, dates, meals]);
  return result.rowCount;
}

/** Every skipped meal has one replacement at the end of its order. Call before the skipped meal gets another status. */
export async function removeReplacement(client, target) {
  const { rows: [tail] } = await client.query(`
    SELECT id FROM catering_deliveries
    WHERE subscription_id = $1 AND status = 'SCHEDULED'
      AND (delivery_date > $2 OR (delivery_date = $2 AND session = 'afternoon' AND $3 = 'morning'))
    ORDER BY delivery_date DESC, (session = 'afternoon') DESC
    LIMIT 1 FOR UPDATE
  `, [target.subscription_id, target.delivery_date, target.session]);
  if (!tail || String(tail.id) === String(target.id)) {
    throw Object.assign(new Error('Tidak ada jadwal pengganti yang dapat dibatalkan.'), {
      status: 409, code: 'NO_SCHEDULED_TAIL', details: {},
    });
  }
  await client.query('DELETE FROM catering_deliveries WHERE id = $1', [tail.id]);
}

export async function scheduleSubscriptionDeliveries(client, {
  subscriptionId, customerId, packageRow, startDate, source = 'SYSTEM',
}) {
  await lockCustomer(client, customerId);
  const { rows: [sub] } = await client.query(`
    SELECT start_date::text AS start_date, total_meals FROM subscriptions WHERE id = $1 AND customer_id = $2
  `, [subscriptionId, customerId]);
  if (!sub) {
    throw Object.assign(new Error('Langganan tidak ditemukan.'), {
      status: 404, code: 'SUBSCRIPTION_NOT_FOUND', details: {},
    });
  }
  const first = [todayWib(), sub.start_date, startDate].filter(Boolean).sort().at(-1);
  return appendMeals(client, {
    subscriptionId, customerId, packageRow, startDate: first, source, count: sub.total_meals,
  });
}

export async function markExhaustedIfDone(client, subscriptionId) {
  const result = await client.query(`
    UPDATE subscriptions SET status = 'EXHAUSTED'
    WHERE id = $1 AND status = 'ACTIVE' AND NOT EXISTS (
      SELECT 1 FROM catering_deliveries WHERE subscription_id = $1 AND status = 'SCHEDULED'
    )
  `, [subscriptionId]);
  return result.rowCount;
}

async function finishScheduled(client, condition, params) {
  const { rows } = await client.query(`
    SELECT DISTINCT customer_id FROM catering_deliveries
    WHERE status = 'SCHEDULED' AND ${condition} ORDER BY customer_id
  `, params);
  if (!rows.length) return 0;
  // Acquire locks in stable order and restrict the update to these customers.
  const ids = rows.map(row => row.customer_id);
  for (const id of ids) await lockCustomer(client, id);
  const changed = await client.query(`
    UPDATE catering_deliveries SET status = 'DELIVERED', updated_at = NOW()
    WHERE status = 'SCHEDULED' AND ${condition} AND customer_id = ANY($${params.length + 1}::uuid[])
    RETURNING subscription_id
  `, [...params, ids]);
  for (const id of new Set(changed.rows.map(row => row.subscription_id))) {
    await markExhaustedIfDone(client, id);
  }
  return changed.rowCount;
}

export function finalizeSession(client, { date, session }) {
  return finishScheduled(client, 'delivery_date = $1 AND session = $2', [date, session]);
}

export async function inTransaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export function expirePastScheduled(client, todayWib) {
  const expire = tx => finishScheduled(tx, 'delivery_date < $1', [todayWib]);
  // The cron supplies a pool. Transaction callers already hold a checked-out client.
  return typeof client.totalCount === 'number' ? inTransaction(client, expire) : expire(client);
}
