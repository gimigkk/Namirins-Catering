// Problems found by the independent review of this branch, each on the real application.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import bcrypt from 'bcrypt';
import { createAeClient } from '../src/services/ae-client.js';
import { UNUSABLE_HASH } from '../src/services/passwords.js';
import { runNextForecast, scheduleForecast } from '../src/services/analytics-forecast.js';
import { startAnalyticsWorkers } from '../src/services/analytics-workers.js';
import { todayWib } from '../src/services/wib.js';
import {
  addDays, assertErrorEnvelope, createDatabase, deliveriesOf, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, nextPhone, startApp, within,
} from '../test-support/harness.js';

const { db } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const admin = await makeAdmin(db);
const post = (path, body) => call('POST', path, { as: admin, body });
const internal = (path, body) => call('POST', `/internal${path}`, { key: true, body });
const newChat = (key = nextPhone()) => ({ chat_key: key, wa_chat_id: `${key}@c.us` });
const say = async (chat, body, role = 'user') => (await internal('/chat/turns', { ...chat, wamid: randomUUID(), sender_role: role, body, sent_at: new Date().toISOString() })).json;
const ingest = async (chat, turn, decision) => (await internal('/hitl/ingest', { ...chat, last_turn_id: turn, mode: 'PASSIVE', model_name: 'm', latency_ms: 1, decision })).json;
const draftOf = async ({ chat_key: key }) => (await db.query('SELECT * FROM hitl_drafts WHERE chat_key = $1 ORDER BY created_at DESC LIMIT 1', [key])).rows[0];
const inDays = (days) => addDays(todayWib(), days);
const student = async (meals) => {
  const customer = await makeUser(db);
  const sub = await makeSubscription(db, { customer, pack: await makePackage(db, { delivery_days: [1, 2, 3, 4, 5, 6, 7] }), status: 'ACTIVE', total_meals: meals.length });
  for (const day of meals) await makeDelivery(db, { sub, date: inDays(day) });
  return { customer, sub, meals: await deliveriesOf(db, { sub }) };
};

test('putting back the last cancelled meal reopens the order, so the student can manage it again', async () => {
  const { customer, sub, meals: [meal] } = await student([3]);
  const set = (status) => call('PATCH', `/api/v1/admin/deliveries/${meal.id}`, { as: admin, body: { status } });
  const status = async () => (await db.query('SELECT status FROM subscriptions WHERE id = $1', [sub.id])).rows[0].status;
  for (const mistake of ['CANCELLED', 'DELIVERED']) {
    await set(mistake);
    assert.equal(await status(), 'EXHAUSTED');
    assert.equal((await set('SCHEDULED')).status, 200);
    assert.equal(await status(), 'ACTIVE', `after undoing ${mistake}`);
  }
  assert.equal((await call('POST', '/api/v1/student/skips', { as: customer, body: { delivery_id: meal.id } })).status, 200);
  await db.query("UPDATE subscriptions SET status = 'CANCELLED' WHERE id = $1", [sub.id]);
  await set('SCHEDULED').catch(() => {});
  assert.equal(await status(), 'CANCELLED', 'a cancelled order must never come back through a meal');
});

test('a meal skipped by the admin gets one replacement, and every way back takes exactly that one away', async () => {
  const { customer, sub, meals: [first, second] } = await student([3, 4]);
  const patch = (id, status) => call('PATCH', `/api/v1/admin/deliveries/${id}`, { as: admin, body: { status } });
  const plan = async () => (await deliveriesOf(db, { sub })).map(({ status }) => status);
  const undo = [
    () => patch(first.id, 'SCHEDULED'),
    () => call('DELETE', `/api/v1/student/skips/${first.id}`, { as: customer }),
  ];
  for (const back of undo) {
    assert.equal((await patch(first.id, 'SKIPPED')).status, 200);
    assert.equal((await patch(first.id, 'SKIPPED')).status, 200, 'saying it twice');
    assert.deepEqual(await plan(), ['SKIPPED', 'SCHEDULED', 'SCHEDULED']);
    assert.equal((await back()).status, 200);
    assert.deepEqual(await plan(), ['SCHEDULED', 'SCHEDULED'], 'the student paid for two meals');
  }
  assert.equal((await call('POST', '/api/v1/student/skips', { as: customer, body: { delivery_id: first.id } })).status, 200);
  assert.equal((await patch(first.id, 'SCHEDULED')).status, 200);
  assert.deepEqual(await plan(), ['SCHEDULED', 'SCHEDULED'], 'no free meal when the admin takes back the skip of a student');

  // The last meal was marked as delivered by mistake: its replacement opens the order again.
  await patch(first.id, 'DELIVERED');
  await patch(second.id, 'DELIVERED');
  await patch(second.id, 'SKIPPED');
  assert.deepEqual(await plan(), ['DELIVERED', 'SKIPPED', 'SCHEDULED']);
  assert.equal((await db.query('SELECT status FROM subscriptions WHERE id = $1', [sub.id])).rows[0].status, 'ACTIVE');

  // Once the replacement was eaten, the skipped meal cannot come back.
  await patch((await deliveriesOf(db, { sub }))[2].id, 'DELIVERED');
  assertErrorEnvelope(await patch(second.id, 'SCHEDULED'), 409, 'NO_SCHEDULED_TAIL');
  assert.deepEqual(await plan(), ['DELIVERED', 'SKIPPED', 'DELIVERED']);
});

test('rejecting a draft keeps a message that arrived after it, so it still reaches the review', async () => {
  const chat = newChat((await makeUser(db)).phone);
  const first = await say(chat, 'skip besok ya');
  await ingest(chat, first.turn_id, { action: 'APPLY_SKIP' });
  const old = await draftOf(chat);
  const second = await say(chat, 'sama alergi udang ya');
  assert.equal((await post(`/api/v1/admin/hitl/${old.id}/reject`)).status, 200);
  const answer = await ingest(chat, second.turn_id, { action: 'UPDATE_DIETARY', dietary_notes: 'sama alergi udang ya', allergens: ['udang'] });
  assert.equal(answer.ignored_stale, false, 'the allergy was archived with a draft that never showed it');
  assert.deepEqual([(await draftOf(chat)).allergens, (await draftOf(chat)).status], [['udang'], 'DRAFT_PENDING']);
});

test('an allergy waiting for review survives later messages that no longer mention it', async () => {
  const chat = newChat((await makeUser(db)).phone);
  await ingest(chat, (await say(chat, 'Saya alergi udang')).turn_id, { action: 'UPDATE_DIETARY', dietary_notes: 'Saya alergi udang', allergens: ['udang'] });
  await ingest(chat, (await say(chat, 'skip besok')).turn_id, { action: 'APPLY_SKIP', dietary_notes: null, allergens: [] });
  let draft = await draftOf(chat);
  assert.deepEqual([draft.ai_action, draft.dietary_notes, draft.allergens], ['APPLY_SKIP', 'Saya alergi udang', ['udang']]);
  await ingest(chat, (await say(chat, 'eh maksudnya telur')).turn_id, { action: 'UPDATE_DIETARY', dietary_notes: 'eh maksudnya telur', allergens: ['telur'] });
  draft = await draftOf(chat);
  assert.deepEqual([draft.dietary_notes, draft.allergens], ['eh maksudnya telur', ['telur']], 'newer evidence replaces the old one');
});

test('warnings follow the customer the admin linked, and the link survives the next message', async () => {
  const { customer, meals: [meal] } = await student([3, 4]);
  const slot = { date: meal.delivery_date, session: meal.session };
  for (const key of [`${nextPhone()}@lid`, admin.phone]) {
    const chat = newChat(key);
    await ingest(chat, (await say(chat, 'skip')).turn_id, { action: 'APPLY_SKIP', target_slots: [slot] });
    assert.deepEqual((await draftOf(chat)).validation_warnings, ['UNREGISTERED_PHONE']);
    const linked = await post(`/api/v1/admin/hitl/${(await draftOf(chat)).id}/link-customer`, { full_name: 'X', phone: customer.phone });
    assert.deepEqual([linked.status, linked.json.draft.validation_warnings], [200, []], 'the page still says the customer is unknown');
    await db.query("UPDATE catering_deliveries SET status = 'SKIPPED' WHERE id = $1", [meal.id]);
    await ingest(chat, (await say(chat, 'jadi ya')).turn_id, { action: 'APPLY_SKIP', target_slots: [slot] });
    const draft = await draftOf(chat);
    assert.deepEqual([draft.customer_id, draft.validation_warnings], [customer.id, ['ALREADY_SKIPPED']], key);
    await db.query("UPDATE catering_deliveries SET status = 'SCHEDULED' WHERE id = $1", [meal.id]);
  }
});

test('a manual link also wins over a registered chat number, and only students count as customers', async () => {
  const [sender, { customer: buyer }] = [await makeUser(db), await student([3])];
  const chat = newChat(sender.phone); // someone orders from a relative's phone
  await ingest(chat, (await say(chat, 'halo')).turn_id, { action: 'NEEDS_REVIEW_CLARIFY' });
  assert.equal((await draftOf(chat)).customer_id, sender.id);
  assert.equal((await post(`/api/v1/admin/hitl/${(await draftOf(chat)).id}/link-customer`, { full_name: 'X', phone: buyer.phone })).status, 200);
  await ingest(chat, (await say(chat, 'jadi ya')).turn_id, { action: 'NEEDS_REVIEW_CLARIFY' });
  assert.equal((await draftOf(chat)).customer_id, buyer.id);

  const staff = newChat((await makeAdmin(db)).phone);
  await ingest(staff, (await say(staff, 'halo')).turn_id, { action: 'NEEDS_REVIEW_CLARIFY' });
  assert.equal((await draftOf(staff)).customer_id, null, 'an admin account is not a customer');
});

test('linking never creates a customer whose number cannot log in', async () => {
  const chat = newChat(`${nextPhone()}@lid`);
  await ingest(chat, (await say(chat, 'halo')).turn_id, { action: 'NEEDS_REVIEW_CLARIFY' });
  const { id } = await draftOf(chat);
  for (const phone of ['81299900033', '6591234567']) assertErrorEnvelope(await post(`/api/v1/admin/hitl/${id}/link-customer`, { full_name: 'X', phone }), 400, 'INVALID_PHONE');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM users WHERE phone !~ '^62'")).rows[0].n, 0);
});

test('a forecast interrupted by a deploy is queued again, even after its deadline', async () => {
  const late = new Date('2026-12-25T10:00:00+07:00'); // the cycle began on 21 December, its deadline was 08:00 that day
  await scheduleForecast(db, late);
  const shutdown = new globalThis.AbortController();
  const interrupted = async () => { shutdown.abort(); throw new Error('DS_UNAVAILABLE'); };
  assert.equal(await runNextForecast(db, { worker: interrupted, clock: () => late, signal: shutdown.signal }), true);
  const job = async () => (await db.query('SELECT status, error_code, lease_until, next_attempt_at <= NOW() AS due FROM ds_forecast_jobs')).rows[0];
  assert.deepEqual(await job(), { status: 'QUEUED', error_code: null, lease_until: null, due: true }, 'no forecast for the rest of the two weeks');
  await runNextForecast(db, { worker: async () => { throw new Error('DS_UNAVAILABLE'); }, clock: () => late });
  assert.equal((await job()).status, 'FAILED', 'a real failure after the deadline still ends the job');
});

test('stopping the server hands a running forecast to the next process', async (t) => {
  const { db: own } = await createDatabase(t);
  let started;
  const running = new Promise((resolve) => { started = resolve; });
  const model = (_command, _payload, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('DS_UNAVAILABLE')));
    started();
  });
  const workers = startAnalyticsWorkers(own, { error() {} }, model);
  await within(running, 'the forecast never started');
  await workers.stop();
  const { rows } = await own.query('SELECT status, error_code FROM ds_forecast_jobs');
  assert.deepEqual(rows, [{ status: 'QUEUED', error_code: null }]);
});

test('every way to create an account uses the same hash cost, so login time does not reveal who is who', async () => {
  const cost = async (phone) => bcrypt.getRounds((await db.query('SELECT password_hash FROM users WHERE phone = $1', [phone])).rows[0].password_hash);
  const chat = newChat(`${nextPhone()}@lid`);
  const [linked, created] = [nextPhone(), nextPhone()];
  await ingest(chat, (await say(chat, 'halo')).turn_id, { action: 'NEEDS_REVIEW_CLARIFY' });
  assert.equal((await post(`/api/v1/admin/hitl/${(await draftOf(chat)).id}/link-customer`, { full_name: 'X', phone: linked })).status, 200);
  assert.equal((await post('/api/v1/admin/customers', { full_name: 'X', phone: created })).status, 201);
  assert.deepEqual([await cost(linked), await cost(created), bcrypt.getRounds(UNUSABLE_HASH)], [10, 10, 10]);
  assert.match(readFileSync(new URL('../src/db/seed.js', import.meta.url), 'utf8'), /hashPassword\(value\.admin\.password\)/);

  // The first admin was stored at another cost before. The next login brings it in line.
  const old = await bcrypt.hash('Rahasia-123', 4);
  await db.query('UPDATE users SET password_hash = $2 WHERE phone = $1', [admin.phone, old]);
  const login = () => call('POST', '/api/v1/auth/login', { body: { phone: admin.phone, password: 'Rahasia-123' } });
  assert.equal((await login()).status, 200);
  assert.equal(await cost(admin.phone), 10);
  assert.equal((await login()).status, 200, 'the new hash must still accept the password');
});

test('a WhatsApp send gives up before others waiting for the same chat do', async (t) => {
  const limits = [];
  t.mock.method(globalThis.AbortSignal, 'timeout', (ms) => { limits.push(ms); return new globalThis.AbortController().signal; });
  t.mock.method(globalThis, 'fetch', async () => new globalThis.Response('{}'));
  for (const timeoutMs of [5000, 60_000, 1000]) {
    const ae = createAeClient({ baseUrl: 'http://ae', internalApiKey: 'k', timeoutMs });
    await ae.sendWaMessage({ chatId: '62@c.us', text: 'x' });
    await ae.getStatus();
  }
  assert.deepEqual(limits, [4500, 5000, 4500, 60_000, 1000, 1000]);
});
