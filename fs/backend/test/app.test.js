import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcrypt';
import { createApp } from '../src/app.js';
import { testConfig } from '../src/config.js';

async function serve(t, database, config) {
  const server = createApp(database, config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('health fails closed when PostgreSQL is unavailable without leaking its error', async (t) => {
  const url = await serve(t, { query: async () => { throw new Error('private-database-detail'); } });
  const response = await fetch(`${url}/api/v1/health`);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'DATABASE_UNAVAILABLE');
});

test('unknown routes return the JSON envelope instead of Express HTML', async (t) => {
  const url = await serve(t, {});
  const response = await fetch(`${url}/api/v1/not-implemented`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.', details: {} },
  });
});

test('malformed and oversized JSON never echo request bodies', async (t) => {
  const url = await serve(t, {});
  for (const [body, status, code] of [['{"private":', 400, 'INVALID_JSON'], [JSON.stringify({ private: 'x'.repeat(40000) }), 413, 'PAYLOAD_TOO_LARGE']]) {
    const response = await fetch(`${url}/api/v1/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
    assert.equal(response.status, status);
    assert.equal((await response.json()).error.code, code);
  }
});

test('public health and catalog work without a session', async (t) => {
  const packages = [{ id: 1, code: 'TEST' }];
  const url = await serve(t, { query: async () => ({ rows: packages }) });
  assert.deepEqual(await (await fetch(`${url}/api/v1/health`)).json(), { status: 'ok' });
  assert.deepEqual(await (await fetch(`${url}/api/v1/packages`)).json(), { packages });
});

test('anonymous requests cannot access student, admin or session data', async (t) => {
  const url = await serve(t, {});
  for (const path of ['auth/me', 'student/dashboard', 'admin/hitl', 'admin/manifest', 'admin/stream']) {
    const response = await fetch(`${url}/api/v1/${path}`);
    assert.equal(response.status, 401, path);
    assert.ok((await response.json()).error.code);
  }
});

test('internal routes check the key and fall through for unknown authorized paths', async (t) => {
  const url = await serve(t, { query: async () => ({ rows: [] }) });
  const path = `${url}/internal/chat/pending-episodes`;
  assert.equal((await fetch(path)).status, 401);
  const headers = { 'X-Internal-Api-Key': testConfig.internalApiKey };
  const response = await fetch(path, { headers });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), []);
  assert.equal((await fetch(`${url}/internal/not-implemented`, { headers })).status, 404);
});

test('service errors retain their status and structured details', async (t) => {
  const error = { code: 'CONFLICT', message: 'Conflict', details: { version: 2 } };
  const url = await serve(t, { query: async () => {
    throw Object.assign(new Error(error.message), error, { status: 409 });
  } });
  const response = await fetch(`${url}/api/v1/packages`);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error });
});

test('login cookie identifies a student but cannot grant admin access', async (t) => {
  const password = 'synthetic-password';
  const student = {
    id: '16baf86a-15b7-4b9e-9166-970abfc47bfd', role: 'STUDENT',
    phone: '628000000001', full_name: 'Test Student', is_active: true,
    phone_verified: true, password_hash: await bcrypt.hash(password, 4),
  };
  const config = { ...testConfig, cookieName: 'integration_session' };
  const url = await serve(t, { query: async () => ({ rows: [student] }) }, config);
  const login = await fetch(`${url}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: student.phone, password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /^integration_session=/);
  assert.match(cookie, /HttpOnly/i);
  const headers = { Cookie: cookie.split(';')[0] };
  const me = await fetch(`${url}/api/v1/auth/me`, { headers });
  assert.equal(me.status, 200);
  const { user } = await me.json();
  assert.equal(user.role, 'STUDENT');
  assert.equal(user.password_hash, undefined);
  const admin = await fetch(`${url}/api/v1/admin/hitl`, { headers });
  assert.equal(admin.status, 403);
});

test('public catalog is briefly cacheable while auth, health and private APIs are no-store', async (t) => {
  const url = await serve(t, { query: async () => ({ rows: [] }) });
  const pkgs = await fetch(`${url}/api/v1/packages`);
  assert.equal(pkgs.headers.get('cache-control'), 'public, max-age=60, stale-while-revalidate=300');
  for (const path of ['/api/v1/health', '/api/v1/auth/me', '/api/v1/student/dashboard', '/api/v1/admin/hitl', '/internal/chat/pending-episodes']) {
    const res = await fetch(`${url}${path}`);
    assert.equal(res.headers.get('cache-control'), 'no-store', path);
  }
});

test('login rate-limits repeated attempts per IP and phone without blocking another account', async (t) => {
  const url = await serve(t, { query: async () => ({ rows: [] }) });
  const attempt = (phone) => fetch(`${url}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, password: 'wrong-password' }),
  });
  for (let i = 0; i < 10; i++) {
    assert.equal((await attempt('628111111111')).status, 401);
  }
  const blocked = await attempt('628111111111');
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error.code, 'RATE_LIMITED');
  // Another student sharing the same IP / campus NAT can still try logging in.
  assert.equal((await attempt('628222222222')).status, 401);
});
