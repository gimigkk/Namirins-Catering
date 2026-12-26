import { DEFAULT_FAQS } from '../src/services/faqs.js';
import assert from 'node:assert/strict';
import express from 'express';
import test from 'node:test';
import { createAdminConfigRouter } from '../src/routes/admin-config.js';
import { createAdminWaRouter } from '../src/routes/admin-wa.js';
import { createAeClient } from '../src/services/ae-client.js';
import { listenSafely } from '../test-support/serve.js';

const allow = (_req, _res, next) => next();
const guards = { requireAuth: allow, requireAdmin: allow };

function createFakeDb(initial = {}) {
  const rows = new Map(Object.entries(initial));
  const queries = [];
  return {
    rows,
    queries,
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.startsWith('SELECT key, value FROM app_config')) {
        return { rows: [...rows].map(([key, value]) => ({ key, value })) };
      }
      if (sql.startsWith('INSERT INTO app_config')) {
        for (let index = 0; index < params.length; index += 2) {
          rows.set(params[index], JSON.parse(params[index + 1]));
        }
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
}

async function serve(t, router) {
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
  const server = await listenSafely(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function send(url, method, body) {
  return fetch(url, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test('GET /admin/config returns stored values merged with defaults', async (t) => {
  const db = createFakeDb({ bot_mode_override: 'AGENTIC' });
  const base = await serve(t, createAdminConfigRouter({ db, guards, sse: {} }));
  const response = await fetch(`${base}/api/v1/admin/config`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    bot_mode_override: 'AGENTIC',
    bot_faqs: DEFAULT_FAQS,
    bot_schedule: [],
    skip_cutoffs: {
      morning_time: '21:00',
      morning_day_offset: -1,
      afternoon_time: '12:00',
      afternoon_day_offset: 0,
    },
    payment_notification_phone: '',
    wa_status: { session: 'default', status: 'STOPPED', me_phone: null, detail: null },
  });
});

test('admin can set and clear a private payment recipient independently of WhatsApp pairing', async (t) => {
  const db = createFakeDb({ wa_status: { me_phone: '628111111111' } });
  const url = await serve(t, createAdminConfigRouter({ db, guards, sse: {} })) + '/api/v1/admin/config';
  const update = (phone) => send(url, 'PUT', { payment_notification_phone: phone });
  for (const phone of ['0812-3456-7890', '+62 812 3456 7890', '6281234567890']) {
    assert.equal((await update(phone)).status, 200);
    assert.equal((await (await fetch(url)).json()).payment_notification_phone, '6281234567890');
  }
  for (const phone of ['0812', '081234567890abc', '6281234567890@g.us', '+12025550100', null]) {
    assert.equal((await update(phone)).status, 400);
  }
  assert.equal(db.rows.get('payment_notification_phone'), '6281234567890');
  assert.equal((await (await update('')).json()).payment_notification_phone, '');
  assert.equal(db.rows.get('wa_status').me_phone, '628111111111');
});

test('PUT /admin/config upserts allowed keys and returns merged config', async (t) => {
  const db = createFakeDb({
    bot_mode_override: 'PASSIVE',
    wa_status: { session: 'default', status: 'WORKING', me_phone: '628111111111', detail: null },
  });
  const sse = { published: [], publish(type, data) { this.published.push({ type, data }); } };
  const base = await serve(t, createAdminConfigRouter({ db, guards, sse }));
  const payload = {
    bot_mode_override: 'AGENTIC',
    bot_schedule: [{
      id: 'malam',
      label: 'Shift Malam',
      days: ['MON', 'TUE'],
      start: '21:00',
      end: '08:00',
      enabled: true,
    }],
    skip_cutoffs: {
      morning_time: '22:00',
      morning_day_offset: -1,
      afternoon_time: '13:00',
      afternoon_day_offset: 0,
    },
    wa_status: { session: 'default', status: 'WORKING', me_phone: '628111111111', detail: null },
  };

  const response = await send(`${base}/api/v1/admin/config`, 'PUT', payload);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.bot_mode_override, 'AGENTIC');
  assert.deepEqual(body.bot_schedule, payload.bot_schedule);
  assert.deepEqual(body.skip_cutoffs, payload.skip_cutoffs);
  assert.deepEqual(db.rows.get('bot_schedule'), payload.bot_schedule);
  assert.deepEqual(db.rows.get('wa_status'), payload.wa_status);
  assert.equal(sse.published.length, 1);
  assert.equal(sse.published[0].type, 'manifest.updated');

  const partial = await send(`${base}/api/v1/admin/config`, 'PUT', { bot_mode_override: 'AUTO' });
  assert.equal(partial.status, 200);
  const partialBody = await partial.json();
  assert.equal(partialBody.bot_mode_override, 'AUTO');
  assert.deepEqual(partialBody.skip_cutoffs, payload.skip_cutoffs);
  assert.equal(db.rows.get('bot_mode_override'), 'AUTO');
});

test('PUT /admin/config publishes wa.status only when WA status changes', async (t) => {
  const db = createFakeDb({
    wa_status: { session: 'default', status: 'WORKING', me_phone: '628111111111', detail: null },
  });
  const sse = { published: [], publish(type, data) { this.published.push({ type, data }); } };
  const base = await serve(t, createAdminConfigRouter({ db, guards, sse }));
  const waStatus = { status: 'SCAN_QR_CODE', me_phone: null };

  const changed = await send(`${base}/api/v1/admin/config`, 'PUT', { wa_status: waStatus });
  assert.equal(changed.status, 200);
  assert.equal(sse.published.length, 1);
  assert.equal(sse.published[0].type, 'wa.status');
  assert.equal(typeof sse.published[0].data.id, 'string');
  assert.ok(sse.published[0].data.ts);
  assert.deepEqual(await changed.json().then((body) => body.wa_status), {
    session: 'default',
    status: 'SCAN_QR_CODE',
    me_phone: null,
    detail: null,
  });

  const same = await send(`${base}/api/v1/admin/config`, 'PUT', {
    wa_status: { session: 'default', status: 'SCAN_QR_CODE', me_phone: null, detail: null },
  });
  assert.equal(same.status, 200);
  assert.equal(sse.published.length, 1);
});

test('PUT /admin/config rejects unknown keys and invalid values without writing', async (t) => {
  const db = createFakeDb();
  const base = await serve(t, createAdminConfigRouter({ db, guards, sse: {} }));

  const unknown = await send(`${base}/api/v1/admin/config`, 'PUT', {
    bot_mode_override: 'AGENTIC',
    admin_only: true,
  });
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).error.code, 'VALIDATION_ERROR');

  const invalid = await send(`${base}/api/v1/admin/config`, 'PUT', {
    bot_schedule: [{
      id: 'x',
      label: 'X',
      days: ['FUNDAY'],
      start: '25:00',
      end: '08:00',
      enabled: true,
    }],
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR');
  assert.equal(db.queries.length, 0);
});

test('admin WA proxy normalizes phone and passes through AE payloads', async (t) => {
  const calls = [];
  const ae = {
    async requestPairCode(phone) {
      calls.push(phone);
      return { code: 'ABCD-ABCD' };
    },
    async getQr() {
      return { mimetype: 'image/png', data: 'qrcode', ignored: true };
    },
    async getStatus() {
      return { status: 'WORKING', me_phone: '628123456789', ignored: true };
    },
    async logout() {
      calls.push('logout');
      return { status: 'STOPPED', me_phone: null };
    },
  };
  const dbQueries = [];
  const sseEvents = [];
  const base = await serve(t, createAdminWaRouter({
    guards,
    ae,
    db: { query: async (sql, params) => { dbQueries.push({ sql, params }); } },
    sse: { publish: (type, payload) => { sseEvents.push({ type, payload }); } },
  }));

  const pair = await send(`${base}/api/v1/admin/wa/pair-code`, 'POST', {
    phone_number: '0812-3456-7890',
  });
  assert.equal(pair.status, 200);
  assert.deepEqual(await pair.json(), { code: 'ABCD-ABCD' });
  assert.deepEqual(calls, ['6281234567890']);

  const invalid = await send(`${base}/api/v1/admin/wa/pair-code`, 'POST', {
    phone_number: '12345',
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'VALIDATION_ERROR');
  assert.deepEqual(calls, ['6281234567890']);

  const qr = await fetch(`${base}/api/v1/admin/wa/qr`);
  assert.equal(qr.status, 200);
  assert.deepEqual(await qr.json(), { mimetype: 'image/png', data: 'qrcode' });

  const status = await fetch(`${base}/api/v1/admin/wa/status`);
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { status: 'WORKING', me_phone: '628123456789' });

  const logout = await send(`${base}/api/v1/admin/wa/logout`, 'POST');
  assert.equal(logout.status, 200);
  assert.deepEqual(await logout.json(), { status: 'STOPPED', me_phone: null });
  assert.deepEqual(calls, ['6281234567890', 'logout']);
  assert.equal(dbQueries.length, 1);
  assert.equal(sseEvents.length, 1);
  assert.equal(sseEvents[0].type, 'wa.status');
});

test('admin WA proxy maps AE unavailability to a stable 503 error', async (t) => {
  const unavailable = async () => {
    throw Object.assign(new Error('down'), { status: 503, code: 'AE_UNAVAILABLE', details: {} });
  };
  const ae = { requestPairCode: unavailable, getQr: unavailable, getStatus: unavailable, logout: unavailable };
  const base = await serve(t, createAdminWaRouter({ guards, ae }));

  for (const [path, method, body] of [
    ['/wa/pair-code', 'POST', { phone_number: '08123456789' }],
    ['/wa/qr', 'GET'],
    ['/wa/status', 'GET'],
    ['/wa/logout', 'POST'],
  ]) {
    const response = await send(`${base}/api/v1/admin${path}`, method, body);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'AE_UNAVAILABLE');
  }
});

test('admin config and WA routers require both auth and admin guards', async (t) => {
  const deny = (_req, res) => res.status(401).json({ error: { code: 'UNAUTHENTICATED' } });
  const denied = { requireAuth: deny, requireAdmin: allow };
  const configBase = await serve(t, createAdminConfigRouter({
    db: createFakeDb(),
    guards: denied,
    sse: {},
  }));
  assert.equal((await fetch(`${configBase}/api/v1/admin/config`)).status, 401);

  const forbidden = (_req, res) => res.status(403).json({ error: { code: 'FORBIDDEN' } });
  const waBase = await serve(t, createAdminWaRouter({
    guards: { requireAuth: allow, requireAdmin: forbidden },
    ae: {},
  }));
  assert.equal((await fetch(`${waBase}/api/v1/admin/wa/status`)).status, 403);
});

test('AE client sends contract requests with internal key and parses JSON', async (t) => {
  const calls = [];
  const payloads = {
    '/internal/wa/send': { wamid: 'true_1', dry_run: false },
    '/internal/wa/pair-code': { code: 'ABCD-ABCD' },
    '/internal/wa/qr': { mimetype: 'image/png', data: 'abc' },
    '/internal/wa/status': { status: 'WORKING', me_phone: '628111111111' },
    '/internal/wa/logout': { status: 'STOPPED', me_phone: null },
    '/health': { status: 'ok', llama_ok: true, waha_status: 'WORKING' },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => payloads[new URL(url).pathname] };
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const client = createAeClient({
    baseUrl: 'http://ae-api:8000/',
    internalApiKey: 'secret-key',
    timeoutMs: 1000,
  });

  assert.deepEqual(
    await client.sendWaMessage({ chatId: '628111111111@c.us', text: 'Halo' }),
    payloads['/internal/wa/send'],
  );
  assert.deepEqual(await client.requestPairCode('628111111111'), payloads['/internal/wa/pair-code']);
  assert.deepEqual(await client.getQr(), payloads['/internal/wa/qr']);
  assert.deepEqual(await client.getStatus(), payloads['/internal/wa/status']);
  assert.deepEqual(await client.logout(), payloads['/internal/wa/logout']);
  assert.deepEqual(await client.health(), payloads['/health']);
  assert.equal(calls.length, 6);

  assert.equal(calls[0].url, 'http://ae-api:8000/internal/wa/send');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['X-Internal-Api-Key'], 'secret-key');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    chat_id: '628111111111@c.us',
    text: 'Halo',
    send_seen: true,
  });
  assert.equal(calls[1].url, 'http://ae-api:8000/internal/wa/pair-code');
  assert.deepEqual(JSON.parse(calls[1].options.body), { phone_number: '628111111111' });
  assert.equal(calls[2].url, 'http://ae-api:8000/internal/wa/qr');
  assert.equal(calls[2].options.method, 'GET');
  assert.equal(calls[3].url, 'http://ae-api:8000/internal/wa/status');
  assert.equal(calls[4].url, 'http://ae-api:8000/internal/wa/logout');
  assert.equal(calls[4].options.method, 'POST');
  assert.equal(calls[5].url, 'http://ae-api:8000/health');
});

test('AE client maps network, timeout, HTTP and JSON failures to AE_UNAVAILABLE', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const client = createAeClient({
    baseUrl: 'http://ae-api:8000',
    internalApiKey: 'secret-key',
    timeoutMs: 20,
  });
  const isUnavailable = (error) => error.status === 503 && error.code === 'AE_UNAVAILABLE';

  globalThis.fetch = async () => { throw new Error('connect ECONNREFUSED'); };
  await assert.rejects(() => client.getStatus(), isUnavailable);

  globalThis.fetch = () => new Promise(() => {});
  await assert.rejects(() => client.health(), isUnavailable);

  globalThis.fetch = async () => ({ ok: false, status: 502, json: async () => ({ detail: 'WAHA down' }) });
  await assert.rejects(() => client.getQr(), isUnavailable);

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => { throw new SyntaxError('bad json'); },
  });
  await assert.rejects(() => client.requestPairCode('628111111111'), isUnavailable);
});
