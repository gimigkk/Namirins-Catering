import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, mock } from 'node:test';
import {
  createDatabase, deliveriesOf, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, nextPhone, startApp,
} from '../test-support/harness.js';

// Wednesday 09:00 WIB: today's morning meal is past cutoff, today's afternoon meal is still open.
mock.timers.enable({ apis: ['Date'], now: new Date('2027-03-10T09:00:00+07:00') });
after(() => mock.timers.reset());
const { db } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const admin = await makeAdmin(db);
const pack = await makePackage(db, { meals_included: 4 });
const inactive = await makePackage(db, { is_active: false });
let written = 0; // every chat message this file stores, to prove none is ever deleted

const day = (n) => `2027-03-${String(n).padStart(2, '0')}`;
const P = (n) => ({ date: day(n), session: 'morning' });
const S = (n) => ({ date: day(n), session: 'afternoon' });
const internal = (path, body) => call('POST', `/internal${path}`, { key: true, body });
const review = (draft, verb, body) => call('POST', `/api/v1/admin/hitl/${draft.id}/${verb}`, { as: admin, body });
const approve = (draft, actions, rest = {}) => review(draft, 'approve', { expected_version: draft.version, override_payload: { actions }, ...rest });
/** "10S:SCHEDULED" = Wednesday 10 March, sore. */
const schedule = async (customer) => (await deliveriesOf(db, { customer }))
  .map((row) => `${row.delivery_date.slice(8)}${row.session === 'morning' ? 'P' : 'S'}:${row.status}`).join(' ');
const draftOf = async (id) => (await db.query('SELECT * FROM hitl_drafts WHERE id = $1', [id])).rows[0];

async function say(chat, overrides = {}) {
  const response = await internal('/chat/turns', {
    ...chat, wamid: randomUUID(), sender_role: 'user', body: 'Halo', sent_at: new Date().toISOString(), ...overrides,
  });
  assert.equal(response.status, 200, response.text);
  written += 1;
  return response.json;
}
async function ingest(chat, turnId, action, decision = {}) {
  const response = await internal('/hitl/ingest', {
    ...chat, last_turn_id: turnId, mode: 'PASSIVE', model_name: 'synthetic', latency_ms: 1, decision: { action, ...decision },
  });
  assert.equal(response.status, 200, response.text);
  return response.json;
}
/** A registered student with meals 10S..12P and an open draft. `skipped` are the SKIPPED ones. */
async function openReview(action = 'APPLY_SKIP', { skipped = [], meals = [S(10), P(11), S(11), P(12)] } = {}) {
  const customer = await makeUser(db, { dietary_notes: 'Tanpa sambal', allergens: ['telur'] });
  const sub = await makeSubscription(db, { customer, pack, status: 'ACTIVE' });
  for (const slot of meals) await makeDelivery(db, { sub, ...slot });
  for (const slot of skipped) await makeDelivery(db, { sub, ...slot, status: 'SKIPPED' });
  const chat = { chat_key: customer.phone, wa_chat_id: `${customer.phone}@c.us` };
  const { turn_id: turnId } = await say(chat);
  const { draft_id: id } = await ingest(chat, turnId, action);
  return { customer, sub, chat, turnId, draft: await draftOf(id) };
}
/** Everything a review may touch for one customer. */
const footprint = async ({ customer, chat }) => (await db.query(`SELECT
  (SELECT jsonb_agg(to_jsonb(d) ORDER BY id) FROM catering_deliveries d WHERE customer_id = $1) AS meals,
  (SELECT jsonb_agg(to_jsonb(s) ORDER BY created_at) FROM subscriptions s WHERE customer_id = $1) AS subscriptions,
  (SELECT to_jsonb(u) FROM users u WHERE id = $1) AS profile,
  (SELECT jsonb_agg(to_jsonb(h) ORDER BY created_at) FROM hitl_drafts h WHERE chat_key = $2) AS drafts,
  (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM chat_messages m WHERE chat_key = $2) AS turns,
  (SELECT COUNT(*)::int FROM outbox_messages WHERE chat_key = $2) AS outbox,
  (SELECT COUNT(*)::int FROM ai_decision_logs WHERE chat_key = $2) AS logs`, [customer.id, chat.chat_key])).rows[0];

const skip = (...target_slots) => ({ action: 'APPLY_SKIP', target_slots });
const undo = (...target_slots) => ({ action: 'CANCEL_SKIP', target_slots });
const urgent = (urgent_resolution, rest) => ({ action: 'ESCALATE_OWNER', urgent_resolution, ...rest });
const diet = (rest) => ({
  action: 'UPDATE_DIETARY', expected_dietary: { dietary_notes: 'Tanpa sambal', allergens: ['telur'] },
  dietary_notes: 'Tanpa bawang', allergens: ['telur', 'udang'], ...rest,
});
const renew = (package_id = pack.id) => ({ action: 'RENEW_PACKAGE', package_id });
const START = '10S:SCHEDULED 11P:SCHEDULED 11S:SCHEDULED 12P:SCHEDULED';

for (const [label, ai, setup, actions, expected] of [
  ['a skip adds one meal at the end', 'APPLY_SKIP', {}, [skip(P(11))], '10S:SCHEDULED 11P:SKIPPED 11S:SCHEDULED 12P:SCHEDULED 12S:SCHEDULED'],
  ['a whole-day skip adds two meals', 'APPLY_SKIP', {}, [skip({ date: day(11), session: 'both' })], '10S:SCHEDULED 11P:SKIPPED 11S:SKIPPED 12P:SCHEDULED 12S:SCHEDULED 13P:SCHEDULED'],
  ['skipping the last meal moves it behind itself', 'APPLY_SKIP', {}, [skip(P(12))], '10S:SCHEDULED 11P:SCHEDULED 11S:SCHEDULED 12P:SKIPPED 12S:SCHEDULED'],
  ['undoing a skip removes the last meal', 'CANCEL_SKIP', { skipped: [S(9), S(12)], meals: [P(13), S(13)] }, [undo(S(12))], '09S:SKIPPED 12S:SCHEDULED 13P:SCHEDULED'],
  ['undo and skip in one review', 'APPLY_SKIP', { skipped: [S(10)], meals: [P(11), S(11), P(12)] }, [skip(P(11)), undo(S(10))], '10S:SCHEDULED 11P:SKIPPED 11S:SCHEDULED 12P:SCHEDULED'],
  ['a dietary change leaves the meals alone', 'UPDATE_DIETARY', {}, [diet()], START],
  ['a question leaves the meals alone', 'NEEDS_REVIEW_CLARIFY', {}, [{ action: 'QUERY_ONLY', note: 'dijawab' }], START],
  ['a renewal continues after the last meal and skips Sunday', 'RENEW_PACKAGE', {}, [renew()], `${START} 12S:SCHEDULED 13P:SCHEDULED 13S:SCHEDULED 15P:SCHEDULED`],
  ['logging an emergency changes nothing', 'ESCALATE_OWNER', {}, [urgent('LOG_ESCALATION_ONLY')], START],
  ['cancelling a bad portion removes only that meal', 'ESCALATE_OWNER', {}, [urgent('CANCEL_PORTION_ONLY', { target_slots: [P(11)] })], START.replace('11P:SCHEDULED', '11P:CANCELLED')],
  ['compensation replaces the bad portion with the agreed number of meals', 'ESCALATE_OWNER', {}, [urgent('COMPENSATE_QUOTA', { target_slots: [P(12)], compensation_quota: 2 })], '10S:SCHEDULED 11P:SCHEDULED 11S:SCHEDULED 12P:CANCELLED 12S:SCHEDULED 13P:SCHEDULED'],
  ['all five changes run in the documented order', 'ESCALATE_OWNER', { skipped: [S(10)], meals: [P(11), S(11), P(12)] },
    [urgent('CANCEL_PORTION_ONLY', { target_slots: [P(12)] }), renew(), diet(), skip(P(11)), undo(S(10))],
    '10S:SCHEDULED 11P:SKIPPED 11S:SCHEDULED 12P:CANCELLED 12S:SCHEDULED 13P:SCHEDULED 13S:SCHEDULED 15P:SCHEDULED'],
]) {
  test(`approved review: ${label}`, async () => {
    const context = await openReview(ai, setup);
    const response = await approve(context.draft, actions);
    assert.equal(response.status, 200, response.text);
    assert.equal(await schedule(context.customer), expected);

    const { draft } = response.json;
    assert.deepEqual([draft.status, draft.resolved_by], ['APPROVED', admin.id]);
    const order = ['ESCALATE_OWNER', 'CANCEL_SKIP', 'APPLY_SKIP', 'UPDATE_DIETARY', 'RENEW_PACKAGE', 'QUERY_ONLY'];
    assert.deepEqual(draft.approved_actions.map((item) => item.action), actions.map((item) => item.action).sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    const after = await footprint(context);
    assert.ok(after.turns.every((turn) => turn.consumed_by_draft_id === draft.id), 'the reviewed chat stays open');
    assert.equal(after.outbox, ai === 'ESCALATE_OWNER' ? 0 : 1, 'number of receipts queued');
    assert.deepEqual([after.profile.dietary_notes, after.profile.allergens],
      actions.some((item) => item.action === 'UPDATE_DIETARY') ? ['Tanpa bawang', ['telur', 'udang']] : ['Tanpa sambal', ['telur']]);

    const again = await approve(draft, actions);
    assert.deepEqual([again.status, again.json.error.code], [409, 'DRAFT_NOT_OPEN'], 'a double click must not apply twice');
    assert.equal((await review(draft, 'reject')).json.error.code, 'DRAFT_NOT_OPEN');
    assert.deepEqual(await footprint(context), after);
  });
}

test('cancelling the last remaining portion closes the subscription, compensating it does not', async () => {
  for (const [resolution, status] of [
    [urgent('CANCEL_PORTION_ONLY', { target_slots: [S(10)] }), 'EXHAUSTED'],
    [urgent('COMPENSATE_QUOTA', { target_slots: [S(10)], compensation_quota: 1 }), 'ACTIVE'],
  ]) {
    const context = await openReview('ESCALATE_OWNER', { meals: [S(10)] });
    assert.equal((await approve(context.draft, [resolution])).status, 200);
    assert.equal((await footprint(context)).subscriptions[0].status, status, resolution.urgent_resolution);
  }
});

test('the admin can approve without sending a receipt', async () => {
  const context = await openReview();
  assert.equal((await approve(context.draft, [skip(P(11))], { send_receipt: false })).status, 200);
  assert.equal((await footprint(context)).outbox, 0);
});

test('a review based on an old version or an unseen message returns the latest draft and changes nothing', async () => {
  const versions = { older: -1, current: 0, newer: 1, 'far newer': 1000 };
  const arrivals = { none: null, customer: { sender_role: 'user' }, 'owner reply': { sender_role: 'admin' } };
  for (const [versionLabel, offset] of Object.entries(versions)) {
    for (const [arrivalLabel, turn] of Object.entries(arrivals)) {
      if (offset === 0 && !turn) continue;
      const label = `${versionLabel} version, new message: ${arrivalLabel}`;
      const context = await openReview();
      // Two versions in, so that "older" is still a valid positive number.
      const second = await say(context.chat);
      await ingest(context.chat, second.turn_id, 'APPLY_SKIP');
      if (turn) await say(context.chat, turn);
      const before = await footprint(context);
      const response = await approve({ id: context.draft.id, version: 2 + offset }, [skip(P(11)), diet(), renew()]);
      assert.equal(response.status, 409, `${label}: ${response.text}`);
      assert.deepEqual(Object.keys(response.json.error).sort(), ['code', 'message']);
      assert.equal(response.json.error.code, 'STALE_DRAFT', label);
      const { id, version, last_turn_id: lastTurnId } = response.json.latest_draft;
      assert.deepEqual([id, version, Number(lastTurnId)], [context.draft.id, 2, second.turn_id], label);
      assert.deepEqual(await footprint(context), before, `${label}: a stale approval changed data`);
    }
  }
});

test('a bot message after the reviewed turn does not block the approval', async () => {
  const context = await openReview();
  await db.query("INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at) VALUES ($1, $2, $3, 'bot', 'Baik', NOW())",
    [context.chat.chat_key, context.chat.wa_chat_id, randomUUID()]);
  written += 1;
  assert.equal((await approve(context.draft, [skip(P(11))])).status, 200);
});

test('invalid reviews are refused with 400 before anything changes', async () => {
  const routine = await openReview('APPLY_SKIP');
  const escalated = await openReview('ESCALATE_OWNER');
  const log = urgent('LOG_ESCALATION_ONLY');
  const table = [
    ['no actions', routine, []],
    ['six actions', routine, Array.from({ length: 6 }, () => skip(P(11)))],
    ['unknown action', routine, [{ action: 'DELETE_ALL' }]],
    ['skip without slots', routine, [{ action: 'APPLY_SKIP' }]],
    ['skip with an empty slot list', routine, [skip()]],
    ['skip with 101 slots', routine, [skip(...Array.from({ length: 101 }, () => P(11)))]],
    ['unknown session', routine, [skip({ date: day(11), session: 'lunch' })]],
    ['the same action twice', routine, [skip(P(11)), skip(S(11))]],
    ['the same meal twice', routine, [skip(P(11), P(11))]],
    ['a meal inside an expanded day', routine, [skip(P(11)), undo({ date: day(11), session: 'both' })]],
    ['a question next to a change', routine, [skip(P(11)), { action: 'QUERY_ONLY' }]],
    ['a field of another action', routine, [{ ...skip(P(11)), package_id: pack.id }]],
    ['a note over 2000 characters', routine, [{ ...skip(P(11)), note: 'x'.repeat(2001) }]],
    ['dietary change without the profile it was based on', routine, [diet({ expected_dietary: undefined })]],
    ['a blank allergen', routine, [diet({ allergens: [' '] })]],
    ['an allergen over 64 characters', routine, [diet({ allergens: ['x'.repeat(65)] })]],
    ['renewal without a package', routine, [{ action: 'RENEW_PACKAGE' }]],
    ['an emergency on a routine draft', routine, [log]],
    ['a routine change without the emergency decision', escalated, [skip(P(11))]],
    ['the emergency decision not first', escalated, [skip(P(11)), log]],
    ['an unknown emergency decision', escalated, [urgent('REFUND')]],
    ['logging with a portion', escalated, [{ ...log, target_slots: [P(11)] }]],
    ['cancelling without a portion', escalated, [urgent('CANCEL_PORTION_ONLY')]],
    ['cancelling two portions', escalated, [urgent('CANCEL_PORTION_ONLY', { target_slots: [P(11), S(11)] })]],
    ['cancelling a whole day', escalated, [urgent('CANCEL_PORTION_ONLY', { target_slots: [{ date: day(11), session: 'both' }] })]],
    ...[undefined, 0, 11, 1.5, '3x'].map((quota) => [`compensation of ${quota} meals`, escalated, [urgent('COMPENSATE_QUOTA', { target_slots: [P(11)], compensation_quota: quota })]]),
  ];
  const before = [await footprint(routine), await footprint(escalated)];
  for (const [label, { draft }, actions] of table) {
    const response = await approve(draft, actions);
    assert.equal(response.status, 400, `${label}: ${response.text}`);
  }
  for (const body of [undefined, {}, { expected_version: 1 }, { override_payload: { actions: [skip(P(11))] } }]) {
    assert.equal((await review(routine.draft, 'approve', body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual([await footprint(routine), await footprint(escalated)], before);
});

test('if any part of a review fails, no part of it is applied', async () => {
  const cases = [
    ['an unknown package at the end', [skip(P(11)), diet(), renew(randomUUID())], 404, 'PACKAGE_NOT_FOUND'],
    ['an inactive package at the end', [skip(P(11)), diet(), renew(inactive.id)], 404, 'PACKAGE_NOT_FOUND'],
    ['a profile edited meanwhile', [skip(P(11)), diet({ expected_dietary: { dietary_notes: '', allergens: ['telur'] } })], 409, 'DIETARY_CHANGED'],
    ['allergens edited meanwhile', [skip(P(11)), diet({ expected_dietary: { dietary_notes: 'Tanpa sambal', allergens: [] } })], 409, 'DIETARY_CHANGED'],
    ['a second slot past cutoff', [skip(P(11), P(10))], 409, 'CUTOFF_EXCEEDED'],
    ['a second slot without a meal', [skip(P(11), S(20))], 409, 'SLOT_UNAVAILABLE'],
    ['undoing a meal that is not skipped', [diet(), undo(P(11))], 409, 'SLOT_UNAVAILABLE'],
    ['undoing a skip whose only later meal is skipped in the same review', [undo(S(12)), skip(P(13))], 409, 'TAIL_NOT_FOUND', { skipped: [S(12)], meals: [P(13)] }],
    ['undoing two skips with one replacement', [undo(P(12), S(12))], 409, 'TAIL_NOT_FOUND', { skipped: [P(12), S(12)], meals: [P(13)] }],
    ['undoing a skip after every later meal is gone', [undo(S(12))], 409, 'TAIL_NOT_FOUND', { skipped: [S(12)], meals: [P(11)] }],
  ];
  for (const [label, actions, status, code, setup] of cases) {
    const context = await openReview('APPLY_SKIP', setup);
    const before = await footprint(context);
    const response = await approve(context.draft, actions);
    assert.deepEqual([response.status, response.json?.error?.code], [status, code], `${label}: ${response.text}`);
    assert.deepEqual(await footprint(context), before, `${label}: part of the review was applied`);
  }
});

test('a skip on a subscription or package that can no longer deliver fails as a whole', async () => {
  for (const [label, sql, status, code] of [
    ['closed subscription', "UPDATE subscriptions SET status = 'CANCELLED' WHERE id = $1", 404, 'SUBSCRIPTION_NOT_FOUND'],
    ['package without delivery days', "UPDATE subscriptions SET package_id = (SELECT id FROM packages WHERE code = 'NO_DAYS') WHERE id = $1", 409, 'INVALID_PACKAGE_SCHEDULE'],
  ]) {
    if (label.startsWith('package')) await makePackage(db, { code: 'NO_DAYS', delivery_days: [] });
    const context = await openReview();
    await db.query(sql, [context.sub.id]);
    const before = await footprint(context);
    const response = await approve(context.draft, [skip(P(11))]);
    assert.deepEqual([response.status, response.json.error.code], [status, code], label);
    assert.deepEqual(await footprint(context), before, label);
  }
  const context = await openReview('ESCALATE_OWNER');
  await db.query("UPDATE subscriptions SET status = 'CANCELLED' WHERE id = $1", [context.sub.id]);
  const response = await approve(context.draft, [urgent('COMPENSATE_QUOTA', { target_slots: [P(11)], compensation_quota: 1 })]);
  assert.equal(response.json.error.code, 'NO_ACTIVE_SUBSCRIPTION');
});

test('an unknown sender can only be answered, changes need a linked customer first', async () => {
  const chat = { chat_key: `${nextPhone()}@lid`, wa_chat_id: '1@lid' };
  const { draft_id: id } = await ingest(chat, (await say(chat)).turn_id, 'APPLY_SKIP');
  for (const action of [skip(P(11)), diet(), renew()]) {
    const response = await approve({ id, version: 1 }, [action]);
    assert.deepEqual([response.status, response.json.error.code], [409, 'CUSTOMER_REQUIRED'], action.action);
  }
  assert.equal((await approve({ id, version: 1 }, [{ action: 'QUERY_ONLY' }])).status, 200);
});

test('rejecting closes the draft without touching meals or notifying the customer', async () => {
  const context = await openReview();
  const before = await footprint(context);
  const response = await review(context.draft, 'reject');
  assert.deepEqual([response.status, response.json.draft.status, response.json.draft.resolved_by], [200, 'REJECTED', admin.id]);
  const state = await footprint(context);
  assert.deepEqual([state.meals, state.profile, state.outbox], [before.meals, before.profile, 0]);
  assert.equal(state.turns[0].consumed_by_draft_id, context.draft.id);
});

test('linking a customer reuses or creates a student, never an admin, and invalidates older reviews', async () => {
  const student = await makeUser(db);
  const fresh = nextPhone();
  const unknown = async () => {
    const chat = { chat_key: `${nextPhone()}@lid`, wa_chat_id: '1@lid' };
    return draftOf((await ingest(chat, (await say(chat)).turn_id, 'NEEDS_REVIEW_CLARIFY')).draft_id);
  };
  const link = (draft, phone, full_name = 'Pelanggan Baru') => review(draft, 'link-customer', { phone, full_name });
  const draft = await unknown();
  for (const [phone, name, status, code] of [
    [admin.phone, 'X', 409, 'PHONE_IN_USE'], ['12345', 'X', 400, 'INVALID_PHONE'], ['tanpa angka', 'X', 400, 'INVALID_PHONE'],
    ['1234567890123456', 'X', 400, 'INVALID_PHONE'], [student.phone, ' ', 400, 'VALIDATION_ERROR'], ['', 'X', 400, 'VALIDATION_ERROR'],
  ]) {
    const response = await link(draft, phone, name);
    assert.deepEqual([response.status, response.json.error.code], [status, code], `phone "${phone}" name "${name}"`);
  }
  assert.deepEqual([(await draftOf(draft.id)).version, (await draftOf(draft.id)).customer_id], [1, null]);

  const linked = await link(draft, `+62 ${student.phone.slice(2, 5)}-${student.phone.slice(5)}`);
  assert.deepEqual([linked.json.draft.customer_id, linked.json.draft.version], [student.id, 2], linked.text);
  assert.equal((await approve({ id: draft.id, version: 1 }, [{ action: 'QUERY_ONLY' }])).json.error.code, 'STALE_DRAFT');
  assert.equal((await approve({ id: draft.id, version: 2 }, [{ action: 'QUERY_ONLY' }])).status, 200);
  assert.equal((await link(draft, student.phone)).json.error.code, 'DRAFT_NOT_OPEN');

  const [first, second] = [await unknown(), await unknown()];
  const both = await Promise.all([link(first, `0${fresh.slice(2)}`), link(second, fresh)]);
  assert.deepEqual(both.map(({ status }) => status), [200, 200], both.map(({ text }) => text).join('\n'));
  assert.equal(both[0].json.draft.customer_id, both[1].json.draft.customer_id, 'one phone became two customers');
  const { rows: [created] } = await db.query('SELECT role, phone_verified, dorm_cluster FROM users WHERE phone = $1', [fresh]);
  assert.deepEqual(created, { role: 'STUDENT', phone_verified: false, dorm_cluster: 'UNASSIGNED' });
});

test('after an escalation the bot stays silent until the owner resumes it, whatever happens to the draft', async () => {
  const outcome = { approve: (draft) => approve(draft, [urgent('LOG_ESCALATION_ONLY')]), reject: (draft) => review(draft, 'reject') };
  for (const [verb, close] of Object.entries(outcome)) {
    const context = await openReview('APPLY_SKIP');
    const { chat } = context;
    const turn = await say(chat, { body: 'Saya mau bicara dengan pemilik' });
    const [one, two] = await Promise.all([ingest(chat, turn.turn_id, 'ESCALATE_OWNER'), ingest(chat, turn.turn_id, 'ESCALATE_OWNER')]);
    assert.deepEqual([one.ignored_stale, two.ignored_stale].sort(), [false, true], 'one emergency must raise one alert');

    const held = await say(chat, { body: 'Halo?' });
    assert.equal(held.owner_takeover, true);
    assert.deepEqual(await ingest(chat, held.turn_id, 'QUERY_ONLY'), { ignored_stale: true }, 'the bot analysed a held chat');
    let draft = await draftOf(context.draft.id);
    assert.deepEqual([draft.owner_takeover, draft.version, Number(draft.last_turn_id), draft.ai_action], [true, 3, held.turn_id, 'ESCALATE_OWNER']);
    assert.equal((await close(draft)).status, 200);

    assert.equal((await say(chat, { sender_role: 'admin', body: 'Saya bantu ya' })).owner_takeover, true);
    assert.equal((await footprint(context)).drafts.length, 1, 'an owner reply opened a review');
    const next = await say(chat, { body: 'Terima kasih' });
    const { drafts, outbox } = await footprint(context);
    draft = drafts.at(-1);
    assert.deepEqual([drafts.length, draft.ai_action, draft.status, draft.last_turn_id, draft.owner_takeover, draft.customer_id],
      [2, 'DEGRADED_MANUAL', 'DRAFT_PENDING', next.turn_id, false, context.customer.id], `after ${verb}`);
    assert.equal((await approve(draft, [skip(P(11))])).status, 200);
    assert.equal(outbox + (await footprint(context)).outbox, 0, 'a held chat received an automatic message');
  }
  const other = await openReview();
  assert.equal((await say(other.chat)).owner_takeover, false, 'the hold leaked to another customer');
});

test('the review queue groups drafts, shows only skippable meals and keeps each message with its draft', async () => {
  const open = await openReview('APPLY_SKIP', { skipped: [S(12)] });
  const cutoff = await openReview('CUTOFF_REJECTED');
  const emergency = await openReview('ESCALATE_OWNER');
  const closed = await openReview('APPLY_SKIP');
  await db.query(`UPDATE hitl_drafts SET target_slots = $2 WHERE id = $1`, [open.draft.id, JSON.stringify([P(11), S(11)])]);
  await approve(closed.draft, [skip(P(11))]);
  await say(closed.chat, { body: 'pesan setelah selesai' });
  const { status, json } = await call('GET', '/api/v1/admin/hitl', { as: admin });
  assert.equal(status, 200);
  const find = ({ draft }) => json.drafts.find((row) => row.id === draft.id);
  assert.deepEqual([open, cutoff, emergency].map((item) => find(item).group), ['decision', 'followup', 'urgent']);
  assert.equal(find(open).summary_line, '2027-03-11 pagi, 2027-03-11 sore');
  assert.equal(find(cutoff).summary_line, 'Pengajuan Lewat Batas Waktu');
  assert.deepEqual([find(emergency).chat_held, find(emergency).highlight_red, find(open).chat_held], [true, true, false]);
  assert.deepEqual(find(open).delivery_options.map((meal) => `${meal.date.slice(8)}${meal.session === 'morning' ? 'P' : 'S'}:${meal.status}`),
    ['10S:SCHEDULED', '11P:SCHEDULED', '11S:SCHEDULED', '12P:SCHEDULED', '12S:SKIPPED']);
  assert.deepEqual(find(closed).delivery_options, []);
  assert.deepEqual(find(closed).messages.map((message) => message.body), ['Halo'], 'a later message was attached to a closed draft');
  assert.match(find(open).messages[0].time, /^09:00$/);
  const positions = json.drafts.map((row) => ['DRAFT_PENDING', 'PROCESSING_DEGRADED'].includes(row.status));
  assert.deepEqual(positions, [...positions].sort((a, b) => b - a), 'closed drafts are listed above open ones');
});

test('resume-bot enforces auth, version and watermark, clears the hold, cancels pending notices and advances recovery', async () => {
  const { customer, chat, draft } = await openReview('ESCALATE_OWNER');
  assert.equal(draft.owner_takeover, true);

  // Queue an unsent handoff notice that must be cancelled on resume.
  await db.query(
    `INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind, record_as_bot_turn, status)
     VALUES ($1, $2, '[_chat ini dialihkan ke admin, mohon ditunggu_]', 'HANDOFF_NOTICE', TRUE, 'PENDING')`,
    [chat.chat_key, chat.wa_chat_id],
  );

  // Non-admin caller rejected (403); unknown draft (404); inactive hold (409).
  const asStudent = await call('POST', `/api/v1/admin/hitl/${draft.id}/resume-bot`, {
    as: customer, body: { expected_version: draft.version, last_turn_id: Number(draft.last_turn_id) },
  });
  assert.equal(asStudent.status, 403);
  assert.equal((await call('POST', `/api/v1/admin/hitl/${randomUUID()}/resume-bot`, {
    as: admin, body: { expected_version: 1, last_turn_id: 1 },
  })).status, 404);
  const routine = await openReview('APPLY_SKIP');
  assert.equal((await review(routine.draft, 'resume-bot', {
    expected_version: routine.draft.version, last_turn_id: Number(routine.draft.last_turn_id),
  })).status, 409);

  // Stale version rejected (409).
  assert.equal((await review(draft, 'resume-bot', {
    expected_version: draft.version + 5, last_turn_id: Number(draft.last_turn_id),
  })).status, 409);

  // Approve escalation without resuming (Contract 4: approval keeps bot held).
  const approved = await approve(draft, [{ action: 'ESCALATE_OWNER', urgent_resolution: 'LOG_ESCALATION_ONLY' }], { send_receipt: false });
  assert.equal(approved.status, 200, approved.text);
  const afterApprove = await draftOf(draft.id);
  assert.equal(afterApprove.owner_takeover, true);

  // A new customer turn during takeover advances the observed chat watermark.
  const { turn_id: takeoverTurnId } = await say(chat, { body: 'Halo lagi', sent_at: '2027-03-10T08:59:00+07:00' });
  assert.equal((await review(afterApprove, 'resume-bot', {
    expected_version: afterApprove.version, last_turn_id: Number(afterApprove.last_turn_id),
  })).status, 409, 'stale watermark must be rejected');

  // Admin inbox still surfaces resolved-but-held draft with hold_last_turn_id.
  const inbox = (await call('GET', '/api/v1/admin/hitl', { as: admin })).json.drafts;
  const listed = inbox.find((row) => row.id === draft.id);
  assert.ok(listed, 'resolved held draft missing from inbox');
  assert.equal(listed.owner_takeover, true);
  assert.equal(Number(listed.hold_last_turn_id), Number(takeoverTurnId));

  // Resume with exact version + observed watermark succeeds.
  const resumed = await review(afterApprove, 'resume-bot', {
    expected_version: afterApprove.version, last_turn_id: Number(takeoverTurnId),
  });
  assert.equal(resumed.status, 200, resumed.text);
  assert.equal(resumed.json.draft.owner_takeover, false);
  assert.equal(resumed.json.draft.version, afterApprove.version + 1);

  // Repeating resume fails (409 HOLD_NOT_ACTIVE).
  assert.equal((await review(resumed.json.draft, 'resume-bot', {
    expected_version: resumed.json.draft.version, last_turn_id: Number(takeoverTurnId),
  })).status, 409);

  // Unsent handoff notice was cancelled.
  const { rows: [outbox] } = await db.query(
    "SELECT status, last_error FROM outbox_messages WHERE chat_key = $1 AND kind = 'HANDOFF_NOTICE'", [chat.chat_key],
  );
  assert.deepEqual(outbox, { status: 'FAILED', last_error: 'BOT_RESUMED' });

  // Recovery watermark advanced past takeover turns (no backlog replay).
  const recovered = (await call('GET', '/internal/chat/pending-episodes', { key: true })).json;
  assert.equal(recovered.some((ep) => ep.chat_key === chat.chat_key), false, 'backlog must not replay after resume');

  // A fresh turn after resume IS seen with owner_takeover=false.
  const fresh = await say(chat, { body: 'Menu hari ini apa?', sent_at: '2027-03-10T09:00:00+07:00' });
  assert.equal(fresh.owner_takeover, false);
});

test('unregistered WhatsApp buyer can be linked and approved for a new package', async () => {
  const phone = nextPhone();
  const buyer = { chat_key: phone, wa_chat_id: `${phone}@c.us` };
  const turn = await say(buyer, { body: 'Mau beli paket mingguan, bayarnya kemana?' });
  const ingested = await ingest(buyer, turn.turn_id, 'RENEW_PACKAGE');
  let draft = await draftOf(ingested.draft_id);
  assert.equal(draft.customer_id, null);
  assert.deepEqual(draft.validation_warnings, ['UNREGISTERED_PHONE']);

  // Admin links the unregistered WhatsApp buyer (creates passwordless STUDENT row).
  const linked = await review(draft, 'link-customer', { full_name: 'Rina Baru', phone });
  assert.equal(linked.status, 200, linked.text);
  draft = await draftOf(ingested.draft_id);
  assert.ok(draft.customer_id);
  assert.deepEqual(draft.validation_warnings, ['NO_ACTIVE_SUBSCRIPTION']);

  // Admin approves RENEW_PACKAGE -> ACTIVE subscription + materialized delivery slots.
  const approved = await approve(draft, [{ action: 'RENEW_PACKAGE', package_id: pack.id }], { send_receipt: false });
  assert.equal(approved.status, 200, approved.text);

  const { rows: [sub] } = await db.query(
    'SELECT status, total_meals FROM subscriptions WHERE customer_id = $1', [draft.customer_id],
  );
  assert.equal(sub.status, 'ACTIVE');
  assert.equal(Number(sub.total_meals), Number(pack.meals_included));
  const { rows: [{ n }] } = await db.query(
    "SELECT COUNT(*)::int AS n FROM catering_deliveries WHERE customer_id = $1 AND status = 'SCHEDULED'",
    [draft.customer_id],
  );
  assert.equal(n, Number(pack.meals_included));
});

// Runs last in this file: every flow above archived, held or rejected messages.
test('no review flow ever deletes a customer message', async () => {
  const { rows: [{ n }] } = await db.query('SELECT COUNT(*)::int AS n FROM chat_messages');
  assert.equal(n, written, 'chat_messages rows disappeared');
});
