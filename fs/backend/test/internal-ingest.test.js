import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import {
  createDatabase, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, nextPhone, startApp,
} from '../test-support/harness.js';

const { db } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const admin = await makeAdmin(db);

const internal = (method, path, body) => call(method, `/internal${path}`, { key: true, body });
const newChat = (key = nextPhone()) => ({ chat_key: key, wa_chat_id: `${key}@c.us` });
async function say(chat, overrides = {}) {
  const response = await internal('POST', '/chat/turns', {
    ...chat, wamid: randomUUID(), sender_role: 'user', body: 'Halo', sent_at: new Date().toISOString(), ...overrides,
  });
  assert.equal(response.status, 200, response.text);
  return response.json;
}
const payload = (chat, turnId, { action = 'APPLY_SKIP', decision, ...rest } = {}) => ({
  ...chat, last_turn_id: turnId, mode: 'AGENTIC', model_name: 'synthetic', latency_ms: 1,
  decision: { action, ...decision }, agent_reply_text: 'Baik kak', ...rest,
});
async function ingest(chat, turnId, options) {
  const response = await internal('POST', '/hitl/ingest', payload(chat, turnId, options));
  assert.equal(response.status, 200, response.text);
  return response.json;
}
/** Everything one ingest may write for a chat. */
const footprint = async ({ chat_key: key }) => (await db.query(`SELECT
  (SELECT jsonb_agg(to_jsonb(d) ORDER BY created_at) FROM hitl_drafts d WHERE chat_key = $1) AS drafts,
  (SELECT COUNT(*)::int FROM ai_decision_logs WHERE chat_key = $1) AS logs,
  (SELECT COUNT(*)::int FROM outbox_messages WHERE chat_key = $1) AS replies,
  (SELECT COUNT(*)::int FROM chat_messages WHERE chat_key = $1) AS turns`, [key])).rows[0];
const STALE = { ignored_stale: true };

for (const [label, options] of [
  ['a skip request', {}],
  ['a question answered by the bot', { action: 'QUERY_ONLY' }],
  ['a passive question without a draft', { action: 'QUERY_ONLY', mode: 'PASSIVE', agent_reply_text: null }],
  ['a degraded decision', { action: 'DEGRADED_MANUAL', degraded: true, agent_reply_text: null }],
]) {
  test(`retrying the ingest of ${label} after a timeout never answers or logs twice`, async () => {
    const chat = newChat();
    const { turn_id: turnId } = await say(chat);
    assert.equal((await ingest(chat, turnId, options)).ignored_stale, false);
    const before = await footprint(chat);
    assert.equal(before.logs, 1);
    assert.deepEqual(await ingest(chat, turnId, options), STALE, 'the replay was processed as a new decision');
    assert.deepEqual(await ingest(chat, turnId, { action: 'CANCEL_SKIP' }), STALE, 'a different decision for a processed turn');
    assert.deepEqual(await footprint(chat), before, 'the replay changed the draft, log or outbox');
  });
}

test('ten simultaneous copies of one ingest produce one draft version, one log and one reply', async () => {
  const chat = newChat();
  const { turn_id: turnId } = await say(chat);
  const answers = await Promise.all(Array.from({ length: 10 }, () => ingest(chat, turnId)));
  assert.equal(answers.filter((answer) => !answer.ignored_stale).length, 1);
  const state = await footprint(chat);
  assert.deepEqual([state.drafts.length, state.drafts[0].version, state.logs, state.replies], [1, 1, 1, 1]);
});

test('after a processed turn, new customer and admin turns are still analysed and answered', async () => {
  const chat = newChat();
  const first = await say(chat);
  await ingest(chat, first.turn_id);
  const second = await say(chat, { body: 'Jadi hari Rabu saja' });
  assert.deepEqual(await ingest(chat, first.turn_id), STALE, 'an ingest older than the latest message');
  assert.equal((await ingest(chat, second.turn_id)).draft_version, 2);
  const third = await say(chat, { sender_role: 'admin', body: 'Siap kak' });
  assert.equal((await ingest(chat, third.turn_id, { agent_reply_text: null })).draft_version, 3);
  const state = await footprint(chat);
  assert.deepEqual([state.logs, state.replies, state.drafts[0].last_turn_id], [3, 2, third.turn_id]);
});

test('an ingest for a turn that was never stored, belongs to another chat or was already archived writes nothing', async () => {
  const [chat, other] = [newChat(), newChat()];
  const mine = await say(chat);
  const theirs = await say(other);
  const archived = newChat();
  const old = await say(archived);
  const { draft_id: draftId } = await ingest(archived, old.turn_id);
  assert.equal((await call('POST', `/api/v1/admin/hitl/${draftId}/reject`, { as: admin })).status, 200);
  for (const [target, turnId] of [[chat, mine.turn_id - 1], [chat, mine.turn_id + 1], [chat, theirs.turn_id], [newChat(), 1], [archived, old.turn_id]]) {
    const before = await footprint(target);
    assert.deepEqual(await ingest(target, turnId), STALE);
    assert.deepEqual(await footprint(target), before, `stale ingest of turn ${turnId} left traces`);
  }
});

test('a chat linked to a student by the admin stays linked when the customer writes again', async () => {
  const chat = { chat_key: `${nextPhone()}@lid`, wa_chat_id: '77@lid' };
  const student = await makeUser(db);
  const { draft_id: draftId } = await ingest(chat, (await say(chat)).turn_id);
  const linked = await call('POST', `/api/v1/admin/hitl/${draftId}/link-customer`, { as: admin, body: { full_name: 'Synthetic', phone: student.phone } });
  assert.equal(linked.json?.draft.customer_id, student.id, linked.text);
  await ingest(chat, (await say(chat)).turn_id);
  assert.equal((await footprint(chat)).drafts[0].customer_id, student.id, 'the admin has to link the same customer again');
});

test('impossible slot dates from the model become warnings, never a server error', async () => {
  const student = await makeUser(db);
  const sub = await makeSubscription(db, { customer: student, pack: await makePackage(db), status: 'ACTIVE' });
  await makeDelivery(db, { sub, date: '2099-01-05' });
  const chat = newChat(student.phone);
  const slot = (date, session = 'morning') => ({ date, session });
  for (const [dates, warnings] of [
    [[slot('0000-01-01')], []],
    [[slot('2026-02-30')], []],
    [[slot('0001-01-01')], ['NO_DELIVERY_ON_DATE', 'CUTOFF_MISSED']],
    [[slot('9999-12-31')], ['NO_DELIVERY_ON_DATE']],
    [[slot('2099-01-05')], []],
    [[slot('2099-01-05'), slot('0001-01-01')], ['NO_DELIVERY_ON_DATE', 'PARTIAL_CUTOFF']],
  ]) {
    const result = await ingest(chat, (await say(chat)).turn_id, { decision: { target_slots: dates } });
    assert.deepEqual(result.validation_warnings, warnings, JSON.stringify(dates));
  }
});
