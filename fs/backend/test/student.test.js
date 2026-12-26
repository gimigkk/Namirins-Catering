import assert from 'node:assert/strict';
import test from 'node:test';
import { createPublicRouter } from '../src/routes/public.js';
import { createStudentRouter } from '../src/routes/student.js';
import { isBeforeCutoff, todayWib } from '../src/services/wib.js';
import {
  expirePastScheduled, finalizeSession, getRemainingQuota, scheduleSubscriptionDeliveries,
} from '../src/services/deliveries.js';

const customer = '11111111-1111-4111-8111-111111111111';
const packageId = '22222222-2222-4222-8222-222222222222';
const saturday = '2026-12-19';
const packageRow = { delivery_days: [1, 2, 6], sessions_allowed: ['afternoon', 'morning'], meals_included: 3 };
const target = {
  ...packageRow, id: '7', subscription_id: 'sub', delivery_date: saturday, session: 'morning', status: 'SCHEDULED',
};

// Dispatch through Express without requiring a listening socket.
function request(router, method, url, body) {
  return new Promise((resolve, reject) => {
    const res = {
      locals: {}, statusCode: 200, headers: {},
      set(key, value) { this.headers[key.toLowerCase()] = value; return this; },
      status(code) { this.statusCode = code; return this; },
      json(data) { resolve({ status: this.statusCode, data, headers: this.headers }); },
    };
    router({ method, url, body, headers: {} }, res, err => reject(err ?? new Error('Route missing')));
  });
}

function fixture(respond, { role = 'STUDENT', time = '2026-12-19T01:29:59Z' } = {}) {
  const calls = [];
  const events = [];
  const db = {
    async connect() { return db; },
    release() { calls.push({ sql: 'release' }); },
    async query(text, params) {
      const sql = text.trim().replace(/\s+/g, ' ');
      calls.push({ sql, params });
      if (/^(BEGIN|COMMIT|ROLLBACK|SELECT pg_advisory_xact_lock)/.test(sql)) return { rows: [] };
      const rows = respond(sql, params);
      return { rows, rowCount: rows.length };
    },
  };
  const router = createStudentRouter({
    db, now: () => new Date(time),
    guards: { requireAuth(req, _res, next) { req.user = { sub: customer, role }; next(); } },
    sse: { publish(type) { events.push(type); } },
  });
  return { db, calls, events, send: (...args) => request(router, ...args) };
}

test('WIB midnight, strict meal boundaries, offsets and past dates', () => {
  assert.equal(todayWib('2026-12-18T17:00:00Z'), saturday);
  assert.equal(todayWib('2026-12-18T16:59:59Z'), '2026-12-18');
  assert.equal(isBeforeCutoff('morning', saturday, '2026-12-18T13:59:59.999Z'), true);
  assert.equal(isBeforeCutoff('morning', saturday, '2026-12-18T21:00:00+07:00'), false);
  assert.equal(isBeforeCutoff('afternoon', saturday, '2026-12-19T04:59:59Z'), true);
  assert.equal(isBeforeCutoff('afternoon', saturday, '2026-12-19T05:00:00Z'), false);
  assert.equal(isBeforeCutoff('afternoon', saturday, '2026-12-19T17:00:00Z'), false);
  assert.equal(isBeforeCutoff('morning', saturday, '2026-12-18T13:00:00Z'), true);
});

test('public packages are active and ordered by price', async () => {
  const { db } = fixture(sql => {
    assert.match(sql, /FROM packages WHERE is_active = TRUE ORDER BY price_idr/);
    return [packageRow];
  });
  const result = await request(createPublicRouter({ db }), 'GET', '/packages');
  assert.deepEqual(result.data, { packages: [packageRow] });
  assert.equal(result.headers['cache-control'], 'public, max-age=60, stale-while-revalidate=300');
});

test('dashboard scopes profile, subscription, quota, upcoming meals and skip history to student', async () => {
  const { send, db } = fixture((sql, params) => {
    if (sql.includes("FROM app_config WHERE key = 'payment_info'")) return [];
    if (sql.includes("key = 'skip_cutoffs'")) return [];
    if (sql.includes('FROM menu_schedule ms')) {
      return [
        { menu_date: saturday, session: 'morning', menu_item_id: 'mi-1', code: 'menu-katsu-mentai', name: 'Chicken Katsu Mentai', category: 'Bento', description: '', allergens: [], default_photo_slot: 'hero-1', has_photo: false, photo_updated_at: null, is_active: true },
      ];
    }
    if (sql.includes('FROM menu_items')) {
      return [
        { id: 'mi-1', code: 'menu-katsu-mentai', name: 'Chicken Katsu Mentai', category: 'Bento', description: '', allergens: [], default_photo_slot: 'hero-1', has_photo: false, photo_updated_at: null, is_active: true },
      ];
    }
    assert.equal(params[0], customer);
    assert.doesNotMatch(sql, /password_hash|SELECT \*/);
    if (sql.includes('FROM users')) return [{ full_name: 'Test' }];
    if (sql.includes("status = 'PENDING_PAYMENT'")) {
      assert.match(sql, /LEFT JOIN subscription_payments/);
      assert.match(sql, /\(sp\.proof_bytes IS NOT NULL\) AS has_proof/);
      assert.doesNotMatch(sql, /,\s*sp\.proof_bytes\s*(,|FROM)/i);
      return [];
    }
    if (sql.includes('FROM subscriptions')) {
      assert.match(sql, /status = 'ACTIVE'/);
      return [{ id: 'sub' }];
    }
    if (sql.includes('COUNT(*)')) {
      assert.match(sql, /customer_id = \$1 AND status = 'SCHEDULED'/);
      return [{ remaining_quota: 2 }];
    }
    if (sql.includes('delivery_date >= ')) {
      assert.equal(params[1], saturday);
      return [target];
    }
    assert.match(sql, /status = 'SKIPPED'/);
    return [{ id: '2' }];
  });
  assert.equal(await getRemainingQuota(db, customer), 2);
  const res = (await send('GET', '/dashboard')).data;
  assert.deepEqual({
    profile: res.profile,
    subscription: res.subscription,
    remaining_quota: res.remaining_quota,
    deliveries: res.deliveries,
    skip_history: res.skip_history,
    pending_subscriptions: res.pending_subscriptions,
  }, {
    profile: { full_name: 'Test' }, subscription: { id: 'sub' }, remaining_quota: 2,
    deliveries: [{
      id: target.id,
      subscription_id: target.subscription_id,
      delivery_date: target.delivery_date,
      session: target.session,
      status: target.status,
      source: target.source,
      menu_item: null,
    }],
    skip_history: [{ id: '2' }], pending_subscriptions: [],
  });
  assert.equal(res.payment_info.is_placeholder, false);
  assert.equal(res.payment_info.merchant_name, 'Namirims');
  assert.equal(res.payment_info.nmid, 'ID1025382308589');
  assert.equal(res.payment_info.qris_image_url, '/qris-namirims.jpg');
  assert.equal(res.menu_options.length, 1);
  assert.deepEqual(res.today_menu, { morning: 'Chicken Katsu Mentai', afternoon: '' });
  assert.deepEqual(res.skip_cutoffs, {
    morning_time: '21:00',
    morning_day_offset: -1,
    afternoon_time: '12:00',
    afternoon_day_offset: 0,
  });
});

test('subscription uses active package meal count, defaults to WIB today and creates payment snapshot without slots', async () => {
  const { send, calls } = fixture((sql, params) => {
    if (sql.includes('FROM subscriptions s JOIN packages p')) return [];
    if (sql.includes('FROM packages WHERE id = $1 AND is_active')) {
      assert.deepEqual(params, [packageId]);
      return [{ id: packageId, meals_included: 5, price_idr: 80000 }];
    }
    if (sql.startsWith('INSERT INTO subscriptions')) {
      assert.deepEqual(params, [customer, packageId, 5, saturday]);
      return [{ id: 'sub-1', package_id: packageId, status: 'PENDING_PAYMENT', total_meals: 5, start_date: saturday }];
    }
    if (sql.startsWith('INSERT INTO subscription_payments')) {
      assert.equal(params[0], 'sub-1');
      assert.equal(params[1], customer);
      assert.match(params[2], /^NMR-20261219-[A-Z0-9]{4}$/);
      assert.equal(params[3], 80000);
      return [{
        id: 'pay-1', reference_code: params[2], amount_idr: 80000,
        payment_method: 'QRIS', payment_status: 'UNPAID', has_proof: false,
      }];
    }
    if (/^(SAVEPOINT|RELEASE SAVEPOINT|ROLLBACK TO SAVEPOINT)/.test(sql)) return [];
    return [];
  });
  const result = await send('POST', '/subscriptions', { package_id: packageId });
  assert.equal(result.status, 201);
  assert.equal(result.data.reused, false);
  assert.equal(result.data.subscription.status, 'PENDING_PAYMENT');
  assert.equal(result.data.subscription.amount_idr, 80000);
  await assert.rejects(send('POST', '/subscriptions', { package_id: packageId, start_date: '2026-02-30' }), { status: 400 });
  assert.equal(calls.filter((c) => c.sql.startsWith('INSERT INTO subscriptions')).length, 1);
});

test('profile updates only permitted fields, validates lengths and supports clearing allergens', async () => {
  const { send, calls } = fixture((sql, params) => {
    assert.match(sql, /SET full_name = \$2, allergens = \$3, updated_at = NOW\(\) WHERE id = \$1/);
    assert.deepEqual(params, [customer, 'Test', []]);
    return [{ full_name: 'Test', allergens: [] }];
  });
  assert.deepEqual((await send('PATCH', '/profile', { full_name: ' Test ', allergens: [] })).data,
    { profile: { full_name: 'Test', allergens: [] } });
  for (const body of [{}, { role: 'ADMIN' }, { room_detail: 'x'.repeat(256) }, { allergens: [' '] }, { allergens: 'egg' }]) {
    await assert.rejects(send('PATCH', '/profile', body), { status: 400 });
  }
  assert.equal(calls.length, 1);
  const admin = fixture(assert.fail, { role: 'ADMIN' });
  await assert.rejects(admin.send('GET', '/dashboard'), { status: 403 });
});

test('skip locks customer, skips occupied Monday morning after Saturday afternoon and appends one meal', async () => {
  const { send, calls, events } = fixture((sql, params) => {
    if (sql.includes("key = 'skip_cutoffs'")) return [];
    if (sql.includes('FOR UPDATE OF d')) {
      assert.match(sql, /d.id = \$1 AND d.customer_id = \$2/);
      assert.deepEqual(params, [7, customer]);
      return [target];
    }
    if (sql.startsWith('UPDATE')) {
      assert.match(sql, /source = 'WEB_PORTAL'/);
      assert.equal(params[1], 'SKIPPED');
      return [{ id: '7', status: 'SKIPPED' }];
    }
    if (sql.startsWith('SELECT')) {
      assert.match(sql, /status IN \('SCHEDULED', 'SKIPPED', 'DELIVERED'\)/);
      return [{ ...target, session: 'afternoon' }, { ...target, delivery_date: '2026-12-21', status: 'SKIPPED' }];
    }
    assert.match(sql, /INSERT INTO catering_deliveries/);
    assert.deepEqual(params, ['sub', customer, 'WEB_PORTAL', ['2026-12-21'], ['afternoon']]);
    return [];
  }, { time: '2026-12-18T13:59:59Z' });
  assert.equal((await send('POST', '/skips', { delivery_id: 7 })).data.delivery.status, 'SKIPPED');
  assert.equal(calls[0].sql, 'BEGIN');
  assert.match(calls[1].sql, /pg_advisory_xact_lock.*cust:/);
  assert.deepEqual(calls[1].params, [customer]);
  assert.equal(calls.length, 9);
  assert.deepEqual(calls.slice(-2).map(c => c.sql), ['COMMIT', 'release']);
  assert.deepEqual(events, ['manifest.updated']);
});

test('unskip deletes only the latest scheduled replacement of the same subscription', async () => {
  const { send, calls } = fixture((sql, params) => {
    if (sql.includes("key = 'skip_cutoffs'")) return [];
    if (sql.includes('FOR UPDATE OF d')) return [{ ...target, status: 'SKIPPED' }];
    if (sql.startsWith('SELECT id')) {
      assert.match(sql, /subscription_id = \$1 AND status = 'SCHEDULED'.*ORDER BY delivery_date DESC, \(session = 'afternoon'\) DESC LIMIT 1 FOR UPDATE/);
      assert.deepEqual(params, ['sub', saturday, 'morning']);
      return [{ id: '12' }];
    }
    if (sql.startsWith('DELETE')) {
      assert.deepEqual(params, ['12']);
      return [];
    }
    assert.deepEqual(params, ['7', 'SCHEDULED']);
    return [target];
  }, { time: '2026-12-18T13:59:59Z' });
  assert.equal((await send('DELETE', '/skips/7')).data.delivery.status, 'SCHEDULED');
  assert.equal(calls.filter(c => c.sql.startsWith('DELETE')).length, 1);
});

test('missing or identical tail, incorrect state, ownership and cutoff failures roll back', async () => {
  const skipped = { ...target, status: 'SKIPPED' };
  for (const [row, tail, code, time] of [
    [skipped, [], 'NO_SCHEDULED_TAIL', '2026-12-18T13:59:59Z'], [skipped, [{ id: 7 }], 'NO_SCHEDULED_TAIL', '2026-12-18T13:59:59Z'],
    [target, [], 'INVALID_DELIVERY_STATUS', '2026-12-18T13:59:59Z'], [null, [], 'DELIVERY_NOT_FOUND', '2026-12-18T13:59:59Z'],
    [skipped, [], 'MORNING_CUTOFF_EXCEEDED', '2026-12-18T14:00:00Z'],
    [{ ...skipped, session: 'afternoon' }, [], 'AFTERNOON_CUTOFF_EXCEEDED', '2026-12-19T05:00:00Z'],
  ]) {
    const { send, calls, events } = fixture(sql => sql.includes("key = 'skip_cutoffs'") ? [] : sql.includes('FOR UPDATE OF d') ? [row] : tail, { time });
    await assert.rejects(send('DELETE', '/skips/7'), { code });
    assert.deepEqual(calls.slice(-2).map(c => c.sql), ['ROLLBACK', 'release']);
    assert.ok(!calls.some(c => /^(DELETE|UPDATE|INSERT)/.test(c.sql)));
    assert.deepEqual(events, []);
  }
});

test('approval respects requested start, schedules after morning and rolls into the next allowed day', async () => {
  const date = '2099-01-03'; // Saturday
  const { db, calls } = fixture((sql, params) => {
    if (sql.includes('FROM subscriptions')) return [{ start_date: date, total_meals: packageRow.meals_included }];
    if (sql.startsWith('SELECT')) {
      assert.equal(params[1], date);
      return [{ ...target, delivery_date: date }];
    }
    assert.deepEqual(params.slice(3), [[date, '2099-01-05', '2099-01-05'], ['afternoon', 'morning', 'afternoon']]);
    return [];
  });
  await scheduleSubscriptionDeliveries(db, { subscriptionId: 'sub', customerId: customer, packageRow, startDate: '2099-01-01' });
  assert.match(calls.at(-1).sql, /INSERT INTO catering_deliveries/);
});

test('finalization and expiry lock affected customers and check exhaustion only for changed subscriptions', async () => {
  for (const cron of [false, true]) {
    const { db, calls } = fixture(sql => {
      if (sql.startsWith('SELECT DISTINCT')) return [{ customer_id: customer }];
      if (sql.startsWith('UPDATE catering')) {
        assert.match(sql, cron ? /delivery_date < \$1/ : /delivery_date = \$1 AND session = \$2/);
        assert.match(sql, /status = 'DELIVERED'.*WHERE status = 'SCHEDULED'/);
        return [{ subscription_id: 'sub' }, { subscription_id: 'sub' }];
      }
      assert.match(sql, /SET status = 'EXHAUSTED'.*NOT EXISTS.*status = 'SCHEDULED'/);
      return [];
    });
    const result = cron ? await expirePastScheduled({ totalCount: 1, connect: db.connect }, saturday)
      : await finalizeSession(db, { date: saturday, session: 'morning' });
    assert.equal(result, 2);
    assert.equal(calls.filter(c => c.sql.startsWith('UPDATE subscriptions')).length, 1);
    assert.match(calls[cron ? 2 : 1].sql, /pg_advisory_xact_lock/);
    if (cron) assert.equal(calls.at(-2).sql, 'COMMIT');
  }
});

test('skipping the final afternoon cannot reuse earlier morning, and an insert failure rolls back the skip', async () => {
  const { send, calls, events } = fixture((sql, params) => {
    if (sql.includes('FOR UPDATE OF d')) return [{ ...target, session: 'afternoon' }];
    if (sql.startsWith('UPDATE')) return [{ ...target, status: 'SKIPPED' }];
    if (sql.startsWith('SELECT')) return [];
    assert.deepEqual(params.slice(3), [['2026-12-21'], ['morning']]);
    throw new Error('insert failed');
  });
  await assert.rejects(send('POST', '/skips', { delivery_id: '7' }), /insert failed/);
  assert.deepEqual(calls.slice(-2).map(c => c.sql), ['ROLLBACK', 'release']);
  assert.deepEqual(events, []);
});

test('repeating a completed session does no writes', async () => {
  const { db, calls } = fixture(() => []);
  assert.equal(await finalizeSession(db, { date: saturday, session: 'afternoon' }), 0);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /SELECT DISTINCT customer_id.*status = 'SCHEDULED'/);
});

test('malformed delivery IDs and wrong skip state cannot change the schedule', async () => {
  const { send, calls } = fixture(() => [{ ...target, status: 'SKIPPED' }]);
  for (const delivery_id of [0, -1, 1.5, '9223372036854775808', '1x']) {
    await assert.rejects(send('POST', '/skips', { delivery_id }), { status: 400 });
  }
  assert.equal(calls.length, 0);
  await assert.rejects(send('POST', '/skips', { delivery_id: '7' }), { status: 409 });
  assert.equal(calls.at(-2).sql, 'ROLLBACK');
});
