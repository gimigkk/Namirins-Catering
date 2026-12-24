import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test, { after, afterEach } from 'node:test';
import pg from 'pg';
import {
  createDatabase, deliveriesOf, makeAdmin, makePackage, makeSubscription, makeUser, startApp,
} from '../test-support/harness.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const { db, control, name } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const admin = await makeAdmin(db);

// Observe every statement of the application: record SQLSTATEs, and optionally hold one transaction at a chosen point.
const sqlErrors = [];
let hold = null;
const { query } = pg.Client.prototype;
pg.Client.prototype.query = function observed(...args) {
  const result = query.apply(this, args);
  if (typeof result?.then !== 'function') return result;
  const text = String(args[0]?.text ?? args[0]);
  return result.then(async (value) => {
    if (hold?.pattern.test(text)) {
      const { wait } = hold;
      hold = null;
      await wait();
    }
    return value;
  }, (error) => {
    sqlErrors.push(`${error.code} ${error.message} <- ${text.trim().replace(/\s+/g, ' ').slice(0, 90)}`);
    throw error;
  });
};
after(() => { pg.Client.prototype.query = query; });
afterEach(() => { hold = null; sqlErrors.length = 0; });

async function until(condition, message, timeoutMs = 4000) {
  const deadline = performance.now() + timeoutMs;
  while (!await condition()) {
    if (performance.now() > deadline) assert.fail(`timed out waiting until ${message}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
const waiting = async () => (await control.query(
  "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [name],
)).rows[0].n;

/** Hold `first` right after a statement matching `pattern` until `second` is blocked on (or done with) a row it needs. */
async function interleave(pattern, first, second) {
  let running;
  let finished = false;
  hold = { pattern, wait: async () => {
    running = second().finally(() => { finished = true; });
    await until(async () => finished || await waiting() > 0, 'the second request blocks on the first');
  } };
  const response = await first();
  assert.ok(running, `no statement matched ${pattern}, so nothing was interleaved`);
  return [response, await running];
}

function assertNoServerError(responses, label) {
  const failed = responses.filter(({ status }) => status >= 500).map(({ status, text }) => `${status} ${text}`);
  assert.deepEqual({ failed, sqlErrors }, { failed: [], sqlErrors: [] }, `${label}: a customer saw a server error`);
}

const orders = { path: '/api/v1/student/subscriptions' };
const legacyOrder = async () => {
  const [customer, pack] = [await makeUser(db), await makePackage(db, { meals_included: 2 })];
  return { customer, pack, sub: await makeSubscription(db, { customer, pack }) }; // pending, without a payment row
};

test('a student reopening an order while an admin approves it does not deadlock', async () => {
  const { customer, pack, sub } = await legacyOrder();
  const [reopened, approved] = await interleave(
    /FROM subscriptions s\s+JOIN packages p[\s\S]*ORDER BY s\.created_at DESC/,
    () => call('POST', orders.path, { as: customer, body: { package_id: pack.id } }),
    () => call('POST', `/api/v1/admin/subscriptions/${sub.id}/approve`, { as: admin }),
  );
  assertNoServerError([reopened, approved], 'reopen + approve');
  assert.deepEqual([reopened.status, approved.status], [200, 200]);
  assert.equal((await deliveriesOf(db, { sub })).length, 2);
});

for (const [label, act, expected] of [
  ['editing the checkout of', (id, as) => call('PATCH', `${orders.path}/${id}/checkout`, { as, body: { customer_note: 'x' } }), [200, 200]],
  ['uploading a proof for', (id, as) => call('PUT', `${orders.path}/${id}/proof`, { as, raw: JPEG, headers: { 'Content-Type': 'image/jpeg' } }), [200, 201]],
  ['cancelling', (id, as) => call('DELETE', `${orders.path}/${id}`, { as }), [200, 201]],
  ['an admin rejecting', (id) => call('POST', `/api/v1/admin/subscriptions/${id}/reject`, { as: admin }), [200, 201]],
]) {
  test(`${label} an order while it is reopened in another tab neither deadlocks nor revives a closed order`, async () => {
    const { customer, pack, sub } = await legacyOrder();
    const [acted, reopened] = await interleave(
      /SELECT[\s\S]*FROM subscriptions[\s\S]*FOR UPDATE/,
      () => act(sub.id, customer),
      () => call('POST', orders.path, { as: customer, body: { package_id: pack.id } }),
    );
    assertNoServerError([acted, reopened], label);
    assert.deepEqual([acted.status, reopened.status], expected, `${acted.text}\n${reopened.text}`);
    const { rows: [row] } = await db.query('SELECT status FROM subscriptions WHERE id = $1', [reopened.json.subscription.id]);
    assert.equal(row.status, 'PENDING_PAYMENT', 'the reopened order is already closed');
  });
}
