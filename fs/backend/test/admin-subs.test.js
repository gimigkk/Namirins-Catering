import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createAdminSubsRouter } from '../src/routes/admin-subs.js';
import { createAdminCustomersRouter } from '../src/routes/admin-customers.js';
import { createAdminAuditRouter } from '../src/routes/admin-audit.js';
import { listenSafely } from '../test-support/serve.js';

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const SUB_ID = '22222222-2222-4222-8222-222222222222';
const CUSTOMER_ID = '33333333-3333-4333-8333-333333333333';
const PACKAGE_ID = '44444444-4444-4444-8444-444444444444';

function adminGuards(req, _res, next) {
  req.user = { id: ADMIN_ID, role: 'ADMIN' };
  next();
}

function createTestApp(router) {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/admin', router);
  app.use((error, _req, res, _next) => {
    res.status(error.status || 500).json({
      error: {
        code: error.code || 'INTERNAL_ERROR',
        message: error.message,
        details: error.details || {},
      },
    });
  });
  return app;
}

async function serve(t, app) {
  const server = await listenSafely(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function createFakeSse() {
  const events = [];
  return {
    events,
    publish(type, data) {
      events.push({ type, data });
    },
  };
}

function createScriptedDb({ dbQuery, clientQuery }) {
  const calls = { dbQueries: [], clientQueries: [], released: 0, connected: 0 };
  const client = {
    async query(text, params) {
      calls.clientQueries.push({ text, params });
      return clientQuery ? clientQuery(text, params) : { rows: [] };
    },
    release() {
      calls.released += 1;
    },
  };
  return {
    calls,
    db: {
      async query(text, params) {
        calls.dbQueries.push({ text, params });
        return dbQuery ? dbQuery(text, params) : { rows: [] };
      },
      async connect() {
        calls.connected += 1;
        return client;
      },
    },
  };
}

test('approve locks customer, activates subscription, schedules deliveries, and publishes SSE', async (t) => {
  const subscription = {
    id: SUB_ID, customer_id: CUSTOMER_ID, package_id: PACKAGE_ID, status: 'PENDING_PAYMENT',
  };
  const approved = { ...subscription, status: 'ACTIVE', approved_by: ADMIN_ID, approved_at: '2026-12-19T02:00:00.000Z' };
  const packageRow = {
    id: PACKAGE_ID, name: 'Paket Hemat', meals_included: 10,
    delivery_days: [1, 2, 3, 4, 5, 6], sessions_allowed: ['morning', 'afternoon'],
  };
  const scheduled = [];
  const scheduledClient = [];
  const { db, calls } = createScriptedDb({
    clientQuery(text) {
      if (text.includes('FROM subscriptions')) return { rows: [subscription] };
      if (text.includes('FROM packages')) return { rows: [packageRow] };
      if (text.includes('UPDATE subscriptions')) return { rows: [approved] };
      if (text.includes('MAX(delivery_date)')) return { rows: [{ start_date: '2026-12-22' }] };
      return { rows: [] };
    },
  });
  const sse = createFakeSse();
  const router = createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
    sse,
    scheduleDeliveries: async (client, payload) => {
      scheduled.push({ payload });
      scheduledClient.push(client);
    },
  });
  const url = await serve(t, createTestApp(router));

  const response = await fetch(`${url}/api/v1/admin/subscriptions/${SUB_ID}/approve`, { method: 'POST' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).subscription.status, 'ACTIVE');
  assert.equal(calls.connected, 1);
  assert.equal(calls.released, 1);
  assert.deepEqual(
    calls.clientQueries.map((call) => call.text.trim().split(/\s+/)[0]),
    ['BEGIN', 'SELECT', 'SELECT', 'SELECT', 'SELECT', 'SELECT', 'UPDATE', 'UPDATE', 'SELECT', 'COMMIT'],
  );
  assert.match(calls.clientQueries[2].text, /pg_advisory_xact_lock/);
  assert.deepEqual(calls.clientQueries[2].params, [CUSTOMER_ID]);
  assert.match(calls.clientQueries[3].text, /FROM subscriptions WHERE id = \$1 FOR UPDATE/);
  assert.match(calls.clientQueries[4].text, /FROM users WHERE id = \$1 FOR UPDATE/);
  assert.deepEqual(calls.clientQueries[6].params, [SUB_ID, ADMIN_ID]);
  assert.match(calls.clientQueries[6].text, /status = 'ACTIVE'/);
  assert.match(calls.clientQueries[7].text, /UPDATE subscription_payments/);
  assert.deepEqual(calls.clientQueries[7].params, [SUB_ID, ADMIN_ID]);
  assert.equal(scheduled.length, 1);
  assert.equal(typeof scheduledClient[0].query, 'function');
  assert.deepEqual(scheduled[0].payload, {
    subscriptionId: SUB_ID,
    customerId: CUSTOMER_ID,
    packageRow,
    startDate: '2026-12-22',
    source: 'SYSTEM',
  });
  assert.equal(sse.events.length, 1);
  assert.equal(sse.events[0].type, 'manifest.updated');
  assert.match(sse.events[0].data.id, /^[0-9a-f-]{36}$/);
  assert.ok(!Number.isNaN(Date.parse(sse.events[0].data.ts)));
});

test('approve falls back to today WIB when customer has no scheduled slot', async (t) => {
  const subscription = { id: SUB_ID, customer_id: CUSTOMER_ID, package_id: PACKAGE_ID, status: 'PENDING_PAYMENT' };
  const scheduled = [];
  let releaseCalls = 0;
  const client = {
    async query(text) {
      if (text.includes('FROM subscriptions')) return { rows: [subscription] };
      if (text.includes('FROM packages')) return { rows: [{ id: PACKAGE_ID, name: 'Paket', delivery_days: [1], sessions_allowed: ['morning'] }] };
      if (text.includes('UPDATE subscriptions')) return { rows: [{ ...subscription, status: 'ACTIVE' }] };
      if (text.includes('MAX(delivery_date)')) return { rows: [{ start_date: null }] };
      return { rows: [] };
    },
    release() {
      releaseCalls += 1;
    },
  };
  const db = { async connect() { return client; }, async query() { return { rows: [] }; } };
  const url = await serve(t, createTestApp(createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
    scheduleDeliveries: async (_client, payload) => scheduled.push(payload),
    currentDate: () => '2026-12-19',
  })));

  const response = await fetch(`${url}/api/v1/admin/subscriptions/${SUB_ID}/approve`, { method: 'POST' });
  assert.equal(response.status, 200);
  assert.equal(scheduled[0].startDate, '2026-12-19');
  assert.equal(releaseCalls, 1);
});

test('approve rejects non-pending subscription, rolls back, and does not schedule', async (t) => {
  const scheduled = [];
  const { db, calls } = createScriptedDb({
    clientQuery(text) {
      if (text.includes('FROM subscriptions')) {
        return { rows: [{ id: SUB_ID, customer_id: CUSTOMER_ID, package_id: PACKAGE_ID, status: 'ACTIVE' }] };
      }
      return { rows: [] };
    },
  });
  const sse = createFakeSse();
  const url = await serve(t, createTestApp(createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
    sse,
    scheduleDeliveries: async (_client, payload) => scheduled.push(payload),
  })));

  const response = await fetch(`${url}/api/v1/admin/subscriptions/${SUB_ID}/approve`, { method: 'POST' });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'SUBSCRIPTION_NOT_PENDING');
  assert.equal(scheduled.length, 0);
  assert.equal(sse.events.length, 0);
  assert.equal(calls.clientQueries.at(-1).text, 'ROLLBACK');
  assert.equal(calls.released, 1);
});

test('approve rolls back and skips SSE when scheduling fails', async (t) => {
  const subscription = { id: SUB_ID, customer_id: CUSTOMER_ID, package_id: PACKAGE_ID, status: 'PENDING_PAYMENT' };
  const { db, calls } = createScriptedDb({
    clientQuery(text) {
      if (text.includes('FROM subscriptions')) return { rows: [subscription] };
      if (text.includes('FROM packages')) return { rows: [{ id: PACKAGE_ID }] };
      if (text.includes('UPDATE subscriptions')) return { rows: [{ ...subscription, status: 'ACTIVE' }] };
      if (text.includes('MAX(delivery_date)')) return { rows: [{ start_date: '2026-12-19' }] };
      return { rows: [] };
    },
  });
  const sse = createFakeSse();
  const url = await serve(t, createTestApp(createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
    sse,
    scheduleDeliveries: async () => {
      throw Object.assign(new Error('slot conflict'), { status: 409, code: 'SLOT_CONFLICT' });
    },
  })));

  const response = await fetch(`${url}/api/v1/admin/subscriptions/${SUB_ID}/approve`, { method: 'POST' });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'SLOT_CONFLICT');
  assert.equal(calls.clientQueries.at(-1).text, 'ROLLBACK');
  assert.equal(sse.events.length, 0);
});

test('approve returns 404 for unknown subscription and releases client', async (t) => {
  const { db, calls } = createScriptedDb({ clientQuery: () => ({ rows: [] }) });
  const url = await serve(t, createTestApp(createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));
  const response = await fetch(`${url}/api/v1/admin/subscriptions/${SUB_ID}/approve`, { method: 'POST' });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'SUBSCRIPTION_NOT_FOUND');
  assert.equal(calls.clientQueries.at(-1).text, 'ROLLBACK');
  assert.equal(calls.released, 1);
});

test('reject cancels a pending subscription without creating deliveries', async (t) => {
  const cancelled = { id: SUB_ID, customer_id: CUSTOMER_ID, package_id: PACKAGE_ID, status: 'CANCELLED' };
  const { db, calls } = createScriptedDb({
    clientQuery(text) {
      if (text.startsWith('SELECT') && text.includes('FROM subscriptions')) {
        return { rows: [{ id: SUB_ID, status: 'PENDING_PAYMENT' }] };
      }
      if (text.startsWith('UPDATE subscriptions')) return { rows: [cancelled] };
      return { rows: [] };
    },
  });
  const url = await serve(t, createTestApp(createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const response = await fetch(`${url}/api/v1/admin/subscriptions/${SUB_ID}/reject`, { method: 'POST' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).subscription.status, 'CANCELLED');
  assert.equal(calls.connected, 1);
  assert.equal(calls.released, 1);
  const texts = calls.clientQueries.map((call) => call.text);
  assert.ok(texts.includes('BEGIN'));
  assert.ok(texts.includes('COMMIT'));
  assert.ok(!texts.some((text) => /catering_deliveries|INSERT/i.test(text)));
});

test('reject refuses a non-pending subscription without mutating it', async (t) => {
  const { db, calls } = createScriptedDb({
    clientQuery(text) {
      if (text.startsWith('SELECT') && text.includes('FROM subscriptions')) {
        return { rows: [{ id: SUB_ID, status: 'CANCELLED' }] };
      }
      return { rows: [] };
    },
  });
  const url = await serve(t, createTestApp(createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const response = await fetch(`${url}/api/v1/admin/subscriptions/${SUB_ID}/reject`, { method: 'POST' });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'SUBSCRIPTION_NOT_PENDING');
  assert.equal(calls.clientQueries.at(-1).text, 'ROLLBACK');
});

test('GET /admin/subscriptions returns pending queue rows with quota', async (t) => {
  const rows = [{
    id: SUB_ID, customer_id: CUSTOMER_ID, customer_name: 'Fauzan Kamil', phone: '6281290112205',
    package_name: 'Paket Hemat', status: 'PENDING_PAYMENT', total_meals: 10, remaining_quota: 0,
  }];
  const { db, calls } = createScriptedDb({ dbQuery: (text) => ({ rows: text.includes('FROM menu_items') ? [] : rows }) });
  const url = await serve(t, createTestApp(createAdminSubsRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const response = await fetch(`${url}/api/v1/admin/subscriptions`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    subscriptions: rows.map((row) => ({ ...row, menu_preferences: [], menu_preference_labels: [] })),
  });
  const subQueries = calls.dbQueries.filter((q) => q.text.includes('PENDING_PAYMENT'));
  assert.equal(subQueries.length, 1);
  assert.match(subQueries[0].text, /COUNT\(\*\)::int/);
});

test('POST /admin/customers normalizes phone and empty email, stores hashed unusable password', async (t) => {
  let inserted;
  const { db, calls } = createScriptedDb({
    async dbQuery(text, params) {
      inserted = { text, params };
      return {
        rows: [{
          id: CUSTOMER_ID, role: 'STUDENT', phone: params[0], email: params[1], full_name: params[3],
          dorm_cluster: params[4], room_detail: params[5], dietary_notes: params[6], allergens: params[7],
        }],
      };
    },
  });
  const url = await serve(t, createTestApp(createAdminCustomersRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const response = await fetch(`${url}/api/v1/admin/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      full_name: '  Budi Santoso  ', phone: '+62 812-9011-2202', email: '',
      dorm_cluster: 'Asrama Cifor', room_detail: 'Kos Cifor C-12', dietary_notes: 'Tanpa udang',
      allergens: ['udang'],
    }),
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.customer.phone, '6281290112202');
  assert.equal(body.customer.email, null);
  assert.equal(body.customer.full_name, 'Budi Santoso');
  assert.equal(inserted.params.length, 8);
  assert.equal(inserted.params[0], '6281290112202');
  assert.equal(inserted.params[1], null);
  assert.match(inserted.params[2], /^\$2[aby]\$/);
  assert.notEqual(inserted.params[2], null);
  assert.match(inserted.text, /VALUES \('STUDENT'/);
  assert.ok(!JSON.stringify(body).includes('password_hash'));
  assert.equal(calls.dbQueries.length, 1);
});

test('POST /admin/customers normalizes leading zero phone and rejects invalid phone before insert', async (t) => {
  let captured;
  const { db, calls } = createScriptedDb({
    dbQuery(_text, params) {
      captured = params;
      return { rows: [{ id: CUSTOMER_ID, phone: params[0] }] };
    },
  });
  const url = await serve(t, createTestApp(createAdminCustomersRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const ok = await fetch(`${url}/api/v1/admin/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name: 'Sinta', phone: '0812 9011 2201' }),
  });
  assert.equal(ok.status, 201);
  assert.equal(captured[0], '6281290112201');
  assert.equal(captured[1], null);
  assert.equal(captured[4], 'UNASSIGNED');
  assert.deepEqual(captured[7], []);

  const bad = await fetch(`${url}/api/v1/admin/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name: 'Raka', phone: '12345' }),
  });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, 'INVALID_PHONE');
  assert.equal(calls.dbQueries.length, 1);

  const missing = await fetch(`${url}/api/v1/admin/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '081290112201' }),
  });
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).error.code, 'VALIDATION_ERROR');
  assert.equal(calls.dbQueries.length, 1);
});

test('PATCH /admin/customers/:id normalizes partial fields and returns customer', async (t) => {
  const updated = {
    id: CUSTOMER_ID, role: 'STUDENT', phone: '6281290112203', email: null,
    full_name: 'Raka Pratama', dorm_cluster: 'Asrama IPB', room_detail: 'Asrama A1-308',
    dietary_notes: '', allergens: ['kacang'],
  };
  let update;
  const { db } = createScriptedDb({
    dbQuery(text, params) {
      update = { text, params };
      return { rows: [updated] };
    },
  });
  const url = await serve(t, createTestApp(createAdminCustomersRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const response = await fetch(`${url}/api/v1/admin/customers/${CUSTOMER_ID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '0812-9011-2203', email: '', allergens: ['kacang'] }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { customer: updated });
  assert.match(update.text, /phone = \$1/);
  assert.match(update.text, /email = \$2/);
  assert.match(update.text, /allergens = \$3/);
  assert.match(update.text, /updated_at = NOW\(\)/);
  assert.deepEqual(update.params, ['6281290112203', null, ['kacang'], CUSTOMER_ID]);

  const empty = await fetch(`${url}/api/v1/admin/customers/${CUSTOMER_ID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(empty.status, 400);
  assert.equal((await empty.json()).error.code, 'VALIDATION_ERROR');
});

test('PATCH /admin/customers/:id returns 404 for unknown customer', async (t) => {
  const { db } = createScriptedDb({ dbQuery: () => ({ rows: [] }) });
  const url = await serve(t, createTestApp(createAdminCustomersRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));
  const response = await fetch(`${url}/api/v1/admin/customers/${CUSTOMER_ID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name: 'Tidak Ada' }),
  });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'CUSTOMER_NOT_FOUND');
});

test('POST /admin/customers maps duplicate phone to 409 envelope', async (t) => {
  const { db } = createScriptedDb({
    dbQuery() {
      const error = new Error('duplicate key');
      error.code = '23505';
      error.constraint = 'users_phone_key';
      throw error;
    },
  });
  const url = await serve(t, createTestApp(createAdminCustomersRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));
  const response = await fetch(`${url}/api/v1/admin/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name: 'Sinta', phone: '081290112201' }),
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'PHONE_ALREADY_EXISTS');
});

test('GET /admin/customers joins active subscription and derived quota', async (t) => {
  const rows = [{
    id: CUSTOMER_ID, full_name: 'Budi Santoso', phone: '6281290112202',
    package_name: 'Paket Hemat', remaining_quota: 4, allergens: ['udang'],
  }];
  const { db, calls } = createScriptedDb({ dbQuery: () => ({ rows }) });
  const url = await serve(t, createTestApp(createAdminCustomersRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const response = await fetch(`${url}/api/v1/admin/customers`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { customers: rows });
  const sql = calls.dbQueries[0].text;
  assert.match(sql, /u\.role = 'STUDENT'/);
  assert.match(sql, /subscription_status/);
  assert.match(sql, /remaining_quota/);
  assert.match(sql, /d\.status = 'SCHEDULED'/);
});

test('GET /admin/audit-logs runs read-only UNION ALL query and respects limit', async (t) => {
  const rows = [{
    id: 'subscription:1', source: 'SUBSCRIPTION', title: 'Langganan Diaktifkan · Sinta',
    detail: 'Paket Nikmat (20 porsi)', actor: 'Admin Dapur', timestamp: '2026-12-19T01:00:00.000Z',
  }];
  const { db, calls } = createScriptedDb({ dbQuery: () => ({ rows }) });
  const url = await serve(t, createTestApp(createAdminAuditRouter({
    db,
    guards: { requireAuth: adminGuards, requireAdmin: adminGuards },
  })));

  const response = await fetch(`${url}/api/v1/admin/audit-logs?limit=7`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { logs: rows });
  const { text, params } = calls.dbQueries[0];
  assert.deepEqual(params, [7]);
  assert.match(text, /UNION ALL/);
  assert.match(text, /FROM hitl_drafts d/);
  assert.match(text, /FROM subscriptions s/);
  assert.match(text, /FROM catering_deliveries d/);
  assert.match(text, /d\.resolved_at IS NOT NULL/);
  assert.match(text, /s\.approved_at IS NOT NULL/);
  assert.match(text, /d\.source = 'ADMIN_MANUAL'/);
  assert.match(text, /ORDER BY timestamp DESC/);
  assert.match(text, /LIMIT \$1/);
  assert.ok(!/\b(INSERT|UPDATE|DELETE)\b/.test(text));

  const fallback = await fetch(`${url}/api/v1/admin/audit-logs?limit=bogus`);
  assert.equal(fallback.status, 200);
  assert.deepEqual(calls.dbQueries[1].params, [50]);

  const clamped = await fetch(`${url}/api/v1/admin/audit-logs?limit=9999`);
  assert.equal(clamped.status, 200);
  assert.deepEqual(calls.dbQueries[2].params, [200]);
});

test('admin routers enforce requireAuth and requireAdmin guards', async (t) => {
  let checked = 0;
  const deny = {
    requireAuth(_req, res, next) {
      checked += 1;
      next();
    },
    requireAdmin(_req, res) {
      checked += 1;
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Admin only.', details: {} } });
    },
  };
  const { db } = createScriptedDb({});
  for (const router of [
    createAdminSubsRouter({ db, guards: deny }),
    createAdminCustomersRouter({ db, guards: deny }),
    createAdminAuditRouter({ db, guards: deny }),
  ]) {
    const url = await serve(t, createTestApp(router));
    const response = await fetch(`${url}/api/v1/admin/audit-logs`);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'FORBIDDEN');
  }
  assert.equal(checked, 6);
});
