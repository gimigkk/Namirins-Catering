import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import express from 'express';
import { createAdminManifestRouter } from '../src/routes/admin-manifest.js';
import { msUntilNextMidnightWib, startMidnightCron } from '../src/services/manifest.js';
import { listenSafely } from '../test-support/serve.js';

const passGuards = {
  requireAuth: (_req, _res, next) => next(),
  requireAdmin: (_req, _res, next) => next(),
};

function createFakeDb({ manifestRows = [], updateRows = [], updateError } = {}) {
  const calls = { dbQueries: [], clientQueries: [], connects: 0, releases: 0 };
  const client = {
    async query(text, params) {
      calls.clientQueries.push({ text, params });
      if (text.startsWith('SELECT customer_id FROM catering_deliveries')) return {rows:updateRows.length||updateError?[{customer_id:updateRows[0]?.customer_id??'cust-1'}]:[]};
      if (text.startsWith('UPDATE')) {
        if (updateError) throw updateError;
        return { rows: updateRows };
      }
      return { rows: [] };
    },
    release() {
      calls.releases += 1;
    },
  };
  return {
    client,
    calls,
    db: {
      async query(text, params) {
        calls.dbQueries.push({ text, params });
        if (text.includes('menu_schedule') || text.includes('app_config')) return { rows: [] };
        return { rows: manifestRows };
      },
      async connect() {
        calls.connects += 1;
        return client;
      },
    },
  };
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

function createTestApp(options) {
  const app = express();
  app.use(express.json());
  app.use('/api/v1/admin', createAdminManifestRouter({ guards: passGuards, ...options }));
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

test('GET /admin/manifest defaults to today WIB and validates explicit dates', async (t) => {
  const rows = [{
    id: 1,
    subscription_id: 'sub-1',
    customer_id: 'cust-1',
    delivery_date: '2026-12-19',
    session: 'morning',
    status: 'SCHEDULED',
    source: 'SYSTEM',
    full_name: 'Sinta Nurhaliza',
    dorm_cluster: 'Asrama IPB',
    room_detail: 'Asrama Sylvaplat 204',
    allergens: ['kacang'],
    dietary_notes: 'Alergi kacang tanah',
  }];
  const { db, calls } = createFakeDb({ manifestRows: rows });
  const url = await serve(t, createTestApp({ db, currentDate: () => '2026-12-19' }));

  const defaultResponse = await fetch(`${url}/api/v1/admin/manifest`);
  assert.equal(defaultResponse.status, 200);
  assert.deepEqual(await defaultResponse.json(), {
    date: '2026-12-19',
    deliveries: rows,
    scheduled_menus: { morning: null, afternoon: null },
    skip_cutoffs: { morning_time: '21:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 },
  });
  const manifestQueries = calls.dbQueries.filter((q) => q.text.includes('JOIN users'));
  assert.equal(manifestQueries.length, 1);
  assert.deepEqual(manifestQueries[0].params, ['2026-12-19']);
  assert.match(manifestQueries[0].text, /d\.delivery_date = \$1/);

  const explicitResponse = await fetch(`${url}/api/v1/admin/manifest?date=2026-12-20`);
  assert.equal(explicitResponse.status, 200);
  assert.equal((await explicitResponse.json()).date, '2026-12-20');
  const explicitQueries = calls.dbQueries.filter((q) => q.text.includes('JOIN users'));
  assert.deepEqual(explicitQueries[1].params, ['2026-12-20']);

  for (const invalidDate of ['2026-02-30', '19-12-2026', '2026-12-19T00:00:00Z']) {
    const response = await fetch(`${url}/api/v1/admin/manifest?date=${encodeURIComponent(invalidDate)}`);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'INVALID_DATE');
  }
  assert.equal(calls.dbQueries.filter((q) => q.text.includes('JOIN users')).length, 2);
});

test('PATCH /admin/deliveries/:id sets ADMIN_MANUAL, exhausts on terminal status, and publishes SSE', async (t) => {
  const updated = {
    id: '7',
    subscription_id: 'sub-1',
    customer_id: 'cust-1',
    delivery_date: '2026-12-19',
    session: 'morning',
    status: 'DELIVERED',
    source: 'ADMIN_MANUAL',
    updated_at: '2026-12-19T02:00:00.000Z',
  };
  const { db, client, calls } = createFakeDb({ updateRows: [updated] });
  const exhausted = [];
  const sse = createFakeSse();
  const deliveries = {
    async markExhaustedIfDone(dbClient, subscriptionId) {
      exhausted.push({ client: dbClient, subscriptionId });
    },
    async finalizeSession() {
      throw new Error('not expected');
    },
  };
  const url = await serve(t, createTestApp({ db, sse, deliveries }));

  const response = await fetch(`${url}/api/v1/admin/deliveries/7`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'DELIVERED' }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { delivery: updated });
  assert.equal(calls.clientQueries[0].text,'BEGIN');
  assert.match(calls.clientQueries[2].text,/pg_advisory_xact_lock/);
  assert.match(calls.clientQueries[4].text, /source = 'ADMIN_MANUAL'/);
  assert.deepEqual(calls.clientQueries[4].params, ['7', 'DELIVERED']);
  assert.equal(calls.clientQueries[5].text,'COMMIT');
  assert.equal(calls.releases, 1);
  assert.deepEqual(exhausted, [{ client, subscriptionId: 'sub-1' }]);
  assert.equal(sse.events.length, 1);
  assert.equal(sse.events[0].type, 'manifest.updated');
  assert.equal(typeof sse.events[0].data.id, 'string');
  assert.equal(typeof sse.events[0].data.ts, 'string');
});

test('PATCH /admin/deliveries/:id does not exhaust on non-terminal statuses', async (t) => {
  const updated = { id: '8', subscription_id: 'sub-2', status: 'SKIPPED', source: 'ADMIN_MANUAL' };
  const { db, calls } = createFakeDb({ updateRows: [updated] });
  const exhausted = [];
  const sse = createFakeSse();
  const url = await serve(t, createTestApp({
    db,
    sse,
    deliveries: {
      async markExhaustedIfDone(...args) {
        exhausted.push(args);
      },
      async finalizeSession() {},
    },
  }));

  const response = await fetch(`${url}/api/v1/admin/deliveries/8`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'SKIPPED' }),
  });
  assert.equal(response.status, 200);
  assert.equal(exhausted.length, 0);
  assert.equal(calls.clientQueries[4].params[1], 'SKIPPED');
  assert.equal(sse.events.length, 1);
});

test('PATCH /admin/deliveries/:id validates input, rolls back missing rows, and maps slot conflicts', async (t) => {
  const { db, calls } = createFakeDb();
  const sse = createFakeSse();
  const url = await serve(t, createTestApp({ db, sse, deliveries: { async markExhaustedIfDone() {}, async finalizeSession() {} } }));

  const badId = await fetch(`${url}/api/v1/admin/deliveries/not-a-number`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'DELIVERED' }),
  });
  assert.equal(badId.status, 400);
  assert.equal((await badId.json()).error.code, 'INVALID_DELIVERY_ID');

  const badStatus = await fetch(`${url}/api/v1/admin/deliveries/9`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'EATEN' }),
  });
  assert.equal(badStatus.status, 400);
  assert.equal((await badStatus.json()).error.code, 'INVALID_STATUS');
  assert.equal(calls.connects, 0);

  const missing = await fetch(`${url}/api/v1/admin/deliveries/9`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'DELIVERED' }),
  });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'DELIVERY_NOT_FOUND');
  assert.equal(calls.clientQueries.at(-1).text, 'ROLLBACK');
  assert.equal(sse.events.length, 0);

  const conflict = createFakeDb({ updateError: Object.assign(new Error('duplicate'), { code: '23505' }) });
  const conflictUrl = await serve(t, createTestApp({ db: conflict.db, sse, deliveries: { async markExhaustedIfDone() {}, async finalizeSession() {} } }));
  const conflictResponse = await fetch(`${conflictUrl}/api/v1/admin/deliveries/9`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'SCHEDULED' }),
  });
  assert.equal(conflictResponse.status, 409);
  assert.equal((await conflictResponse.json()).error.code, 'DELIVERY_SLOT_CONFLICT');
  assert.equal(conflict.calls.clientQueries.at(-1).text, 'ROLLBACK');
  assert.equal(sse.events.length, 0);
});

test('POST /admin/deliveries/finalize-session delegates once per call and is idempotent at the route', async (t) => {
  const { db, client, calls } = createFakeDb();
  const finalizeCalls = [];
  const sse = createFakeSse();
  const url = await serve(t, createTestApp({
    db,
    sse,
    deliveries: {
      async markExhaustedIfDone() {
        throw new Error('not expected');
      },
      async finalizeSession(dbClient, payload) {
        finalizeCalls.push({ client: dbClient, payload });
        return { updated: 2 };
      },
    },
  }));

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(`${url}/api/v1/admin/deliveries/finalize-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-12-19', session: 'morning' }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { date: '2026-12-19', session: 'morning' });
  }
  assert.equal(finalizeCalls.length, 2);
  assert.deepEqual(finalizeCalls[0], { client, payload: { date: '2026-12-19', session: 'morning' } });
  assert.equal(calls.clientQueries.filter(({ text }) => text === 'BEGIN').length, 2);
  assert.equal(calls.clientQueries.filter(({ text }) => text === 'COMMIT').length, 2);
  assert.equal(calls.releases, 2);
  assert.equal(sse.events.length, 2);
  assert.ok(sse.events.every(({ type }) => type === 'manifest.updated'));
});

test('POST /admin/deliveries/finalize-session validates input and rolls back on failure', async (t) => {
  const { db, calls } = createFakeDb();
  const sse = createFakeSse();
  let fail = false;
  const url = await serve(t, createTestApp({
    db,
    sse,
    deliveries: {
      async markExhaustedIfDone() {},
      async finalizeSession() {
        if (fail) throw new Error('database exploded');
      },
    },
  }));

  for (const body of [{ date: '2026-02-30', session: 'morning' }, { date: '2026-12-19', session: 'brunch' }, {}]) {
    const response = await fetch(`${url}/api/v1/admin/deliveries/finalize-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
  }
  assert.equal(calls.connects, 0);

  fail = true;
  const failed = await fetch(`${url}/api/v1/admin/deliveries/finalize-session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: '2026-12-19', session: 'morning' }),
  });
  assert.equal(failed.status, 500);
  assert.equal(calls.clientQueries.at(-1).text, 'ROLLBACK');
  assert.equal(sse.events.length, 0);
});

test('admin guards protect manifest routes before handlers run', async (t) => {
  const db = {
    async query() {
      throw new Error('handler must not run');
    },
    async connect() {
      throw new Error('handler must not run');
    },
  };
  const app = express();
  app.use(express.json());
  app.use('/api/v1/admin', createAdminManifestRouter({
    db,
    guards: {
      requireAuth: (_req, _res, next) => next(),
      requireAdmin: (_req, res) => res.status(403).json({ error: { code: 'FORBIDDEN' } }),
    },
  }));
  const url = await serve(t, app);
  const response = await fetch(`${url}/api/v1/admin/manifest`);
  assert.equal(response.status, 403);
});

test('msUntilNextMidnightWib calculates the next 00:00 WIB regardless of server timezone', () => {
  assert.equal(msUntilNextMidnightWib(new Date('2026-12-19T16:30:00.000Z')), 30 * 60 * 1000);
  assert.equal(msUntilNextMidnightWib(new Date('2026-12-19T16:59:59.999Z')), 1);
  assert.equal(msUntilNextMidnightWib(new Date('2026-12-19T17:00:00.000Z')), 24 * 60 * 60 * 1000);
  assert.equal(msUntilNextMidnightWib(new Date('2026-12-19T00:00:00.000Z')), 17 * 60 * 60 * 1000);
});

test('startMidnightCron runs at 00:00 WIB, reschedules daily, and stops', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-19T16:30:00.000Z') });
  const calls = [];
  const errors = [];
  const cron = startMidnightCron({
    db: { name: 'db' },
    logger: { error: (...args) => errors.push(args) },
    expire: async (db, date) => {
      calls.push({ db, date, now: new Date().toISOString() });
    },
    today: () => '2026-12-20',
  });
  t.after(() => cron.stop());

  t.mock.timers.tick(30 * 60 * 1000 - 1);
  await flush();
  assert.equal(calls.length, 0);

  t.mock.timers.tick(1);
  await flush();
  assert.deepEqual(calls, [{
    db: { name: 'db' },
    date: '2026-12-20',
    now: '2026-12-19T17:00:00.000Z',
  }]);

  t.mock.timers.tick(24 * 60 * 60 * 1000 - 1);
  await flush();
  assert.equal(calls.length, 1);

  t.mock.timers.tick(1);
  await flush();
  assert.equal(calls.length, 2);
  assert.equal(calls[1].now, '2026-12-20T17:00:00.000Z');
  assert.equal(errors.length, 0);

  cron.stop();
  t.mock.timers.tick(24 * 60 * 60 * 1000);
  await flush();
  assert.equal(calls.length, 2);
});

test('startMidnightCron logs expiry failures and keeps its daily schedule', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-19T16:30:00.000Z') });
  let attempts = 0;
  const errors = [];
  const cron = startMidnightCron({
    db: {},
    logger: { error: (...args) => errors.push(args) },
    expire: async () => {
      attempts += 1;
      throw new Error('database down');
    },
    today: () => '2026-12-20',
  });
  t.after(() => cron.stop());

  t.mock.timers.tick(30 * 60 * 1000);
  await flush();
  assert.equal(attempts, 1);
  assert.equal(errors.length, 1);
  assert.match(errors[0][0], /Midnight manifest cron failed/);

  t.mock.timers.tick(24 * 60 * 60 * 1000);
  await flush();
  assert.equal(attempts, 2);
});
