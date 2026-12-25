import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test, { after, afterEach } from 'node:test';
import pg from 'pg';
import { expirePastScheduled } from '../src/services/deliveries.js';
import { todayWib } from '../src/services/wib.js';
import {
  addDays, createDatabase, deliveriesOf, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, seededRandom, startAe, startApp,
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

const ALL_WEEK = [1, 2, 3, 4, 5, 6, 7];
const json = ({ status, text }) => `${status} ${text}`;
const tally = (responses) => Object.fromEntries([...new Set(responses.map(({ status }) => status))].sort().map((status) => [status, responses.filter((r) => r.status === status).length]));

/** An active order with one scheduled meal per morning from tomorrow on. */
async function activeOrder(count) {
  const [customer, pack] = [await makeUser(db), await makePackage(db, { meals_included: count, delivery_days: ALL_WEEK, sessions_allowed: ['morning', 'afternoon'] })];
  const sub = await makeSubscription(db, { customer, pack, status: 'ACTIVE' });
  for (let day = 1; day <= count; day += 1) await makeDelivery(db, { sub, date: addDays(todayWib(), day + 1) });
  return { customer, pack, sub };
}
async function assertConserved(sub, owed, label) {
  const meals = await deliveriesOf(db, { sub });
  assert.equal(meals.filter(({ status }) => ['SCHEDULED', 'DELIVERED'].includes(status)).length, owed, `${label}: meals were lost or invented: ${JSON.stringify(meals.map((m) => [m.delivery_date, m.session, m.status]))}`);
  const slots = meals.filter(({ status }) => status !== 'CANCELLED').map((m) => `${m.delivery_date} ${m.session}`);
  assert.equal(new Set(slots).size, slots.length, `${label}: two meals in one slot`);
}

test('tapping skip 25 times at once skips one meal and adds one replacement', async () => {
  for (let round = 0; round < 3; round += 1) {
    const { customer, sub } = await activeOrder(4);
    const [meal] = await deliveriesOf(db, { sub });
    const skips = await Promise.all(Array.from({ length: 25 }, () => call('POST', '/api/v1/student/skips', { as: customer, body: { delivery_id: meal.id } })));
    assertNoServerError(skips, 'skip storm');
    assert.deepEqual(tally(skips), { 200: 1, 409: 24 }, skips.map(json).join('\n'));
    assert.equal((await deliveriesOf(db, { sub })).length, 5, 'exactly one replacement');
    const undos = await Promise.all(Array.from({ length: 25 }, () => call('DELETE', `/api/v1/student/skips/${meal.id}`, { as: customer })));
    assertNoServerError(undos, 'undo storm');
    assert.deepEqual(tally(undos), { 200: 1, 409: 24 });
    assert.equal((await deliveriesOf(db, { sub })).length, 4);
    await assertConserved(sub, 4, `round ${round}`);
  }
});

test('skips, undos, admin edits, finalising and the midnight job on the same customers never deadlock or lose a meal', async () => {
  const random = seededRandom(20261225);
  for (let round = 0; round < 4; round += 1) {
    const orders = [await activeOrder(6), await activeOrder(6), await activeOrder(6)];
    // One meal each lies in the past, so finalising and the midnight job compete for the same rows.
    for (const { sub } of orders) await makeDelivery(db, { sub, date: addDays(todayWib(), -1) });
    const meals = (await Promise.all(orders.map(({ sub }) => deliveriesOf(db, { sub })))).map((rows) => rows.filter((row) => row.delivery_date > todayWib()));
    const jobs = Array.from({ length: 40 }, () => {
      const index = random.int(3);
      const { customer } = orders[index];
      const { id } = random.pick(meals[index]);
      return random.pick([
        () => call('POST', '/api/v1/student/skips', { as: customer, body: { delivery_id: id } }),
        () => call('DELETE', `/api/v1/student/skips/${id}`, { as: customer }),
        () => call('POST', '/api/v1/admin/deliveries/finalize-session', { as: admin, body: { date: addDays(todayWib(), -1), session: 'morning' } }),
        async () => { await expirePastScheduled(db, todayWib()); return { status: 200 }; },
      ]);
    });
    const responses = await Promise.all(jobs.map((job) => job()));
    assertNoServerError(responses, `round ${round}`);
    for (const response of responses) assert.ok([200, 409].includes(response.status), json(response));
    for (const { sub } of orders) await assertConserved(sub, 7, `round ${round}`);
  }
});

test('approving and rejecting one order at the same moment has one winner and schedules its meals at most once', async () => {
  for (let round = 0; round < 5; round += 1) {
    const [customer, pack] = [await makeUser(db), await makePackage(db, { meals_included: 3 })];
    const sub = await makeSubscription(db, { customer, pack });
    const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => call('POST', `/api/v1/admin/subscriptions/${sub.id}/${i % 2 === round % 2 ? 'approve' : 'reject'}`, { as: admin, body: {} })));
    assertNoServerError(responses, 'approve + reject');
    assert.deepEqual(tally(responses), { 200: 1, 409: 11 });
    const { rows: [{ status }] } = await db.query('SELECT status FROM subscriptions WHERE id = $1', [sub.id]);
    const winner = responses.find((response) => response.status === 200).json.subscription.status;
    assert.equal(status, winner);
    assert.equal((await deliveriesOf(db, { sub })).length, status === 'ACTIVE' ? 3 : 0);
  }
});

const turn = (chat, wamid, body = 'halo') => call('POST', '/internal/chat/turns', { key: true, body: {
  wamid, chat_key: chat, wa_chat_id: `${chat}@c.us`, sender_role: 'user', body, media_mime: null, sent_at: new Date().toISOString(),
} });
const ingest = (chat, turnId) => call('POST', '/internal/hitl/ingest', { key: true, body: {
  chat_key: chat, wa_chat_id: `${chat}@c.us`, last_turn_id: turnId, mode: 'AGENTIC', degraded: false, model_name: 'm', latency_ms: 1, deescalation_attempted: false,
  decision: { action: 'RENEW_PACKAGE', target_slots: [], rejected_slots: [], session: 'unspecified', package_tier: 'hemat', dietary_notes: null, allergens: [], risk_flag: 'SAFE_AUTOMATED', confidence: 0.9, abstained: false, cutoff_blocked: false, raw_json: {} },
  agent_reply_text: 'Baik, kami bantu cek.',
} });
const count = async (table, chat) => (await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE chat_key = $1`, [chat])).rows[0].n;

test('25 copies of one WhatsApp message store one row, and 25 retries of its review create one draft and one reply', async () => {
  const chat = '628120000001';
  const copies = await Promise.all(Array.from({ length: 25 }, () => turn(chat, 'wamid-storm')));
  assertNoServerError(copies, 'duplicate webhooks');
  assert.equal(copies.filter(({ json: body }) => body.duplicate === false).length, 1);
  assert.equal(await count('chat_messages', chat), 1);
  const { turn_id: id } = copies.find(({ json: body }) => !body.duplicate).json;
  const reviews = await Promise.all(Array.from({ length: 25 }, () => ingest(chat, id)));
  assertNoServerError(reviews, 'repeated ingest');
  assert.equal(reviews.filter(({ json: body }) => body.ignored_stale === false).length, 1);
  assert.deepEqual([await count('hitl_drafts', chat), await count('ai_decision_logs', chat), await count('outbox_messages', chat)], [1, 1, 1], 'the customer would get the same answer twice');
});

test('an approval racing a new message either covers it or is refused with the latest draft', async () => {
  const outcomes = new Set();
  for (let round = 0; round < 12; round += 1) {
    const chat = `62813${String(round).padStart(7, '0')}`;
    const first = await turn(chat, `a-${round}`);
    await ingest(chat, first.json.turn_id);
    const { rows: [draft] } = await db.query('SELECT id, version FROM hitl_drafts WHERE chat_key = $1', [chat]);
    const approve = () => call('POST', `/api/v1/admin/hitl/${draft.id}/approve`, { as: admin, body: { expected_version: draft.version, override_payload: { actions: [{ action: 'QUERY_ONLY' }] } } });
    const arrive = async () => { const next = await turn(chat, `b-${round}`, 'tunggu, jangan dulu'); return [next, await ingest(chat, next.json.turn_id)]; };
    const [approval, [message, review]] = await (round % 2 ? Promise.all([approve(), arrive()]) : Promise.all([arrive(), approve()]).then(([a, b]) => [b, a]));
    assertNoServerError([approval, message, review], `round ${round}`);
    outcomes.add(approval.status);
    const { rows: [stored] } = await db.query('SELECT consumed_by_draft_id FROM chat_messages WHERE id = $1', [message.json.turn_id]);
    if (approval.status === 200) assert.equal(stored.consumed_by_draft_id, null, 'the approval archived a message the admin never saw');
    else {
      assert.equal(approval.status, 409);
      assert.equal(approval.json.error.code, 'STALE_DRAFT');
      assert.equal(approval.json.latest_draft.id, draft.id);
    }
    const { rows: open } = await db.query("SELECT last_turn_id::int AS turn FROM hitl_drafts WHERE chat_key = $1 AND status = 'DRAFT_PENDING'", [chat]);
    assert.deepEqual(open.map((row) => row.turn), [Number(message.json.turn_id)], 'the new message has no open review');
  }
  assert.ok(outcomes.has(409), 'no round ever produced the stale case');
});

test('ten codes per address holds under 30 simultaneous requests, and one phone gets one code', async (t) => {
  const { db: fresh } = await createDatabase(t);
  const ae = await startAe(t);
  const app = await startApp(t, { db: fresh, config: { aeApiUrl: ae.url } });
  const otp = (phone) => app.call('POST', '/api/v1/auth/otp/request', { body: { phone, purpose: 'REGISTER' } });
  const same = await Promise.all(Array.from({ length: 8 }, () => otp('081200000001')));
  assert.deepEqual(tally(same), { 200: 1, 429: 7 });
  const many = await Promise.all(Array.from({ length: 30 }, (_, i) => otp(`08120001${String(i).padStart(4, '0')}`)));
  assert.deepEqual(tally(many), { 200: 2, 429: 28 }, 'the address limit counts the first eight requests too');
  assert.equal(ae.requests.length, 3);
});

test('a burst far beyond the connection pool is answered, and the next request is normal', async () => {
  const customers = await Promise.all(Array.from({ length: 10 }, () => makeUser(db)));
  const burst = await Promise.all(Array.from({ length: 150 }, (_, i) => call('GET', '/api/v1/student/dashboard', { as: customers[i % 10] })));
  assertNoServerError(burst, 'dashboard burst');
  assert.deepEqual(tally(burst), { 200: 150 });
  assert.equal((await call('GET', '/api/v1/health')).status, 200);
  assert.equal(db.waitingCount, 0);
  assert.equal(db.idleCount, db.totalCount, 'a connection was never returned to the pool');
});

test('when every connection is stuck, requests fail within seconds and service returns on its own', async () => {
  const stuck = await Promise.all(Array.from({ length: 10 }, () => db.connect()));
  const started = performance.now();
  const refused = await call('GET', '/api/v1/health');
  const waited = performance.now() - started;
  for (const client of stuck) client.release();
  assert.equal(refused.status, 503);
  assert.ok(waited < 8000, `the request hung for ${Math.round(waited)} ms`);
  assert.equal((await call('GET', '/api/v1/health')).status, 200);
});
