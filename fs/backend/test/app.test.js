import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../src/app.js';

async function serve(t, database) {
  const server = createApp(database).listen(0, '127.0.0.1');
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
  const response = await fetch(`${url}/internal/not-implemented`);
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
