import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test, { after } from 'node:test';
import {
  assertErrorEnvelope, createDatabase, makeDelivery, makePackage, makeSubscription, makeUser, nextPhone, startApp,
} from '../test-support/harness.js';

const { db } = await createDatabase({ after });
const { call, app } = await startApp({ after }, { db });
const events = [];
const { publish } = app.locals.sse;
app.locals.sse.publish = (type, data) => { events.push({ type, ...data }); publish(type, data); };

const internal = (method, path, body) => call(method, `/internal${path}`, { key: true, body });
const newChat = (key = nextPhone()) => ({ chat_key: key, wa_chat_id: `${key}@c.us` });
const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
async function say(chat, seconds = 60, rest = {}) {
  const response = await internal('POST', '/chat/turns', {
    ...chat, wamid: randomUUID(), sender_role: 'user', body: 'Halo', sent_at: ago(seconds), ...rest,
  });
  assert.equal(response.status, 200, response.text);
  return response.json;
}
async function ingest(chat, turnId, rest = {}) {
  const response = await internal('POST', '/hitl/ingest', {
    ...chat, last_turn_id: turnId, mode: 'PASSIVE', model_name: 'synthetic', latency_ms: 1, decision: { action: 'QUERY_ONLY' }, ...rest,
  });
  assert.equal(response.json?.ignored_stale, false, response.text);
  return response.json;
}
const setConfig = (key, value) => db.query('INSERT INTO app_config (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(value)]);
const pending = async (chat) => (await internal('GET', '/chat/pending-episodes')).json.filter((episode) => episode.chat_key === chat.chat_key);

test('after an AE restart exactly the unanswered recent chats are recovered', async () => {
  const cases = {
    'an unanswered customer message': [true, (chat) => say(chat)],
    'a message just outside the 5 second debounce': [true, (chat) => say(chat, 6)],
    'a message still inside the 5 second debounce': [false, (chat) => say(chat, -5)],
    'a message just inside the 12 hour window': [true, (chat) => say(chat, 12 * 3600 - 60)],
    'a message older than 12 hours': [false, (chat) => say(chat, 12 * 3600 + 60)],
    'a message already analysed without a draft': [false, async (chat) => ingest(chat, (await say(chat)).turn_id)],
    'a message already in an open draft': [false, async (chat) => {
      const { turn_id: turnId } = await say(chat);
      await db.query("INSERT INTO hitl_drafts (chat_key, wa_chat_id, status, last_turn_id, ai_action) VALUES ($1, $2, 'DRAFT_PENDING', $3, 'NEEDS_REVIEW_CLARIFY')", [chat.chat_key, chat.wa_chat_id, turnId]);
    }],
    'an answered chat where the bot spoke last': [false, async (chat) => {
      await ingest(chat, (await say(chat)).turn_id);
      await db.query("INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at) VALUES ($1, $2, $3, 'bot', 'Baik', $4)", [chat.chat_key, chat.wa_chat_id, randomUUID(), ago(30)]);
    }],
    'a chat with only a bot message': [false, (chat) => db.query("INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at) VALUES ($1, $2, $3, 'bot', 'Promo', $4)", [chat.chat_key, chat.wa_chat_id, randomUUID(), ago(60)])],
    'a new message after an analysed one': [true, async (chat) => { await ingest(chat, (await say(chat, 90)).turn_id); await say(chat, 60); }],
    'a new owner message after an analysed one': [true, async (chat) => { await ingest(chat, (await say(chat, 90)).turn_id); await say(chat, 60, { sender_role: 'admin' }); }],
  };
  for (const [label, [expected, prepare]] of Object.entries(cases)) {
    const chat = newChat();
    await prepare(chat);
    assert.equal((await pending(chat)).length, expected ? 1 : 0, label);
  }
  const { json } = await internal('GET', '/chat/pending-episodes');
  const order = json.map((episode) => episode.clock_wib);
  assert.deepEqual(order, [...order].sort(), 'the customer who waited longest must be answered first');
});

test('a recovered episode carries the window, dossier and owner hold the live path would have sent', async () => {
  const student = await makeUser(db, { dietary_notes: 'Tanpa sambal', allergens: ['telur'] });
  const sub = await makeSubscription(db, { customer: student, pack: await makePackage(db), status: 'ACTIVE' });
  await makeDelivery(db, { sub, date: '2099-01-05', session: 'afternoon' });
  await makeDelivery(db, { sub, date: '2099-01-05', session: 'morning', status: 'SKIPPED' });
  await makeDelivery(db, { sub, date: '2001-01-05', status: 'DELIVERED' });
  const chat = newChat(student.phone);
  await say(chat, 13 * 3600, { body: 'kemarin' });
  for (let i = 1; i <= 13; i += 1) await say(chat, 100 - i, { body: `pesan ${i}` });
  const live = await say(chat, 10, { body: 'terakhir', wa_chat_id: 'latest@lid' });
  const [episode] = await pending(chat);
  assert.equal(episode.turn_id, live.turn_id);
  assert.equal(episode.wa_chat_id, 'latest@lid', 'a reply would go to an outdated WhatsApp address');
  assert.deepEqual(episode.turns.map((turn) => turn.content), [...Array.from({ length: 11 }, (_, i) => `pesan ${i + 3}`), 'terakhir']);
  for (const key of ['turns', 'clock_wib', 'customer_dossier', 'context_doc', 'active_mode', 'owner_takeover']) assert.deepEqual(episode[key], live[key], key);
  assert.deepEqual(episode.customer_dossier, {
    registered: true, customer_id: student.id, full_name: student.full_name, dorm_cluster: 'Asrama IPB',
    dietary_notes: 'Tanpa sambal', allergens: ['telur'], remaining_quota: 1,
    upcoming_deliveries: [{ date: '2099-01-05', session: 'morning', status: 'SKIPPED' }, { date: '2099-01-05', session: 'afternoon', status: 'SCHEDULED' }],
  });
  await db.query("INSERT INTO hitl_drafts (chat_key, wa_chat_id, status, last_turn_id, ai_action, owner_takeover) VALUES ($1, 'x', 'APPROVED', 1, 'ESCALATE_OWNER', TRUE)", [chat.chat_key]);
  assert.equal((await pending(chat))[0].owner_takeover, true, 'recovery would let the bot answer a held chat');
});

test('the weekly schedule switches the bot on and off at the exact WIB minute', async (t) => {
  t.after(() => db.query("DELETE FROM app_config WHERE key IN ('bot_mode_override', 'bot_schedule', 'skip_cutoffs')"));
  const rule = (days, start, end, rest) => ({ days, start, end, enabled: true, ...rest });
  // 2027-01-04 is a Monday.
  for (const [override, rules, at, expected] of [
    ['PASSIVE', [rule(['MON'], '00:00', '00:00')], '2027-01-04T10:00', 'PASSIVE'],
    ['AGENTIC', [], '2027-01-04T10:00', 'AGENTIC'],
    ['agentic ', [], '2027-01-04T10:00', 'AGENTIC'],
    ['BROKEN', [rule(['MON'], '00:00', '24:00')], '2027-01-04T10:00', 'PASSIVE'],
    ['AUTO', [], '2027-01-04T10:00', 'PASSIVE'],
    ['AUTO', { days: ['MON'] }, '2027-01-04T10:00', 'PASSIVE'],
    ['AUTO', [rule(['SENIN'], '09:00', '10:00')], '2027-01-04T08:59:59', 'PASSIVE'],
    ['AUTO', [rule(['SENIN'], '09:00', '10:00')], '2027-01-04T09:00', 'AGENTIC'],
    ['AUTO', [rule(['1'], '9:00', '10:00')], '2027-01-04T09:59:59', 'AGENTIC'],
    ['AUTO', [rule(['MON'], '09:00', '10:00')], '2027-01-04T10:00', 'PASSIVE'],
    ['AUTO', [rule(['MON'], '09:00', '10:00', { enabled: false })], '2027-01-04T09:30', 'PASSIVE'],
    ['AUTO', [rule(['MON'], '20:00', '24:00')], '2027-01-04T23:59:59', 'AGENTIC'],
    ['AUTO', [rule(['mon'], '22:00', '05:00')], '2027-01-05T04:59', 'AGENTIC'],
    ['AUTO', [rule(['MON'], '22:00', '05:00')], '2027-01-05T05:00', 'PASSIVE'],
    ['AUTO', [rule(['MON'], '22:00', '05:00')], '2027-01-04T04:59', 'PASSIVE'],
    ['AUTO', [rule(['MINGGU'], '22:00', '05:00')], '2027-01-04T04:59', 'AGENTIC'],
    ['AUTO', [rule(['MON'], '08:00', '08:00')], '2027-01-04T03:00', 'AGENTIC'],
    ['AUTO', [null, 'x', rule('MON', '09:00', '10:00'), rule(['XYZ', null], '09:00', '10:00'), rule(['MON'], '25:00', '26:00'), rule(['MON'], '09:60', '10:00'), rule(['MON'], 'pagi', null)], '2027-01-04T09:30', 'PASSIVE'],
  ]) {
    await setConfig('bot_mode_override', override);
    await setConfig('bot_schedule', rules);
    const turn = await say(newChat(), 0, { sent_at: `${at}+07:00` });
    assert.equal(turn.active_mode, expected, `${override} ${JSON.stringify(rules)} at ${at} WIB`);
    assert.equal(turn.clock_wib, `${at.replace('T', ' ')}${at.length === 16 ? ':00' : ''}`);
  }
  const ctx = (await say(newChat())).context_doc;
  assert.ok(ctx.today_menu && typeof ctx.today_menu.morning === 'string');
  assert.ok(Array.isArray(ctx.upcoming_menus));
  assert.ok(Array.isArray(ctx.menu_catalog));
  assert.ok(ctx.skip_cutoffs && ctx.skip_cutoffs.morning_time);
  assert.ok(Array.isArray(ctx.packages));
});

test('a passive question only marks an open draft as possibly withdrawn, and an escalation never sends the bot text', async () => {
  const chat = newChat();
  const opened = await ingest(chat, (await say(chat)).turn_id, { decision: { action: 'APPLY_SKIP', session: '', package_tier: null, risk_flag: '', dietary_notes: '' } });
  events.length = 0;
  const marked = await ingest(chat, (await say(chat)).turn_id);
  assert.deepEqual([marked.draft_id, marked.draft_version, marked.validation_warnings], [opened.draft_id, 2, ['UNREGISTERED_PHONE']]);
  assert.deepEqual(events.map(({ type, id }) => [type, id]), [['hitl.updated', opened.draft_id]]);
  const { rows: [draft] } = await db.query('SELECT retraction_hint, ai_action, target_session, package_tier, risk_flag FROM hitl_drafts WHERE id = $1', [opened.draft_id]);
  assert.deepEqual(draft, { retraction_hint: true, ai_action: 'APPLY_SKIP', target_session: 'unspecified', package_tier: 'unspecified', risk_flag: 'SAFE_AUTOMATED' });
  await ingest(chat, (await say(chat)).turn_id, { mode: 'agentic', decision: { action: 'ESCALATE_OWNER' }, agent_reply_text: 'Sebentar kak' });
  const { rows } = await db.query('SELECT (SELECT count(*)::int FROM outbox_messages WHERE chat_key = $1) AS replies, owner_takeover, retraction_hint FROM hitl_drafts WHERE chat_key = $1', [chat.chat_key]);
  assert.deepEqual(rows, [{ replies: 0, owner_takeover: true, retraction_hint: false }]);

  const silent = newChat();
  events.length = 0;
  const none = await ingest(silent, (await say(silent)).turn_id);
  assert.deepEqual([none.draft_id, none.draft_status, none.draft_version, events], [null, null, null, []], 'small talk must not alert the admin');
});

test('if queuing the reply fails, the draft and decision log are rolled back so AE can retry', async () => {
  const chat = newChat();
  const { turn_id: turnId } = await say(chat);
  await db.query("ALTER TABLE outbox_messages ADD CONSTRAINT outage CHECK (body <> 'gagal')");
  const send = (text) => internal('POST', '/hitl/ingest', { ...chat, last_turn_id: turnId, mode: 'AGENTIC', model_name: 'm', latency_ms: 1, decision: { action: 'APPLY_SKIP' }, agent_reply_text: text });
  assertErrorEnvelope(await send('gagal'), 500, 'INTERNAL_ERROR');
  await db.query('ALTER TABLE outbox_messages DROP CONSTRAINT outage');
  assert.equal((await pending(chat)).length, 1, 'the unanswered chat is lost after a restart');
  assert.deepEqual([(await send('ok')).json.draft_version], [1]);
});

test('the internal API is closed without the exact key and explains invalid payloads', async () => {
  const paths = [['POST', '/chat/turns'], ['POST', '/hitl/ingest'], ['GET', '/chat/pending-episodes'], ['POST', '/wa/status-event'], ['POST', '/auth/google/whatsapp']];
  for (const [method, path] of paths) {
    for (const headers of [{}, { 'X-Internal-Api-Key': '' }, { 'X-Internal-Api-Key': 'test-internal-api-ke' }, { 'X-Internal-Api-Key': 'TEST-INTERNAL-API-KEY' }]) {
      assertErrorEnvelope(await call(method, `/internal${path}`, { headers, body: method === 'POST' ? {} : undefined }), 401, 'UNAUTHORIZED');
    }
    if (method === 'POST') assertErrorEnvelope(await internal(method, path, {}), 400, 'INVALID_REQUEST');
  }
  const unset = await startApp({ after }, { db, config: { internalApiKey: '' } });
  assertErrorEnvelope(await unset.call('GET', '/internal/chat/pending-episodes', { headers: { 'X-Internal-Api-Key': '' } }), 401, 'UNAUTHORIZED');

  const chat = newChat();
  const turn = { ...chat, wamid: 'w', sender_role: 'user', body: '', sent_at: ago(1) };
  const decision = { action: 'APPLY_SKIP' };
  const base = { ...chat, last_turn_id: 1, mode: 'PASSIVE', model_name: 'm', latency_ms: 1, decision };
  for (const [path, body, field] of [
    ...[['wamid', 'x'.repeat(161)], ['chat_key', 'x'.repeat(65)], ['sender_role', 'bot'], ['sent_at', 'kemarin'], ['sent_at', '2027-02-30T25:00:00Z'], ['body', undefined], ['media_mime', 'x'.repeat(65)]].map(([key, value]) => ['/chat/turns', { ...turn, [key]: value }, key]),
    ...[['last_turn_id', 0], ['last_turn_id', 2 ** 53], ['last_turn_id', 1.5], ['mode', 'AUTO'], ['latency_ms', 2 ** 31], ['latency_ms', -1], ['model_name', 'x'.repeat(65)], ['decision', undefined]].map(([key, value]) => ['/hitl/ingest', { ...base, [key]: value }, key]),
    ...[['action', ' '], ['action', 'x'.repeat(33)], ['confidence', 1.01], ['session', 'x'.repeat(17)], ['allergens', ['']], ['target_slots', [{ date: '2027-1-1', session: 'morning' }]], ['target_slots', [{ date: '2027-01-01', session: 'both' }]]].map(([key, value]) => ['/hitl/ingest', { ...base, decision: { ...decision, [key]: value } }, `decision.${key}`]),
    ['/wa/status-event', { session: 'default', status: 'x'.repeat(65) }, 'status'],
  ]) {
    const response = await internal('POST', path, body);
    assertErrorEnvelope(response, 400, 'INVALID_REQUEST');
    assert.ok(response.json.error.details.fields.includes(field), `${path}: ${field} not named in ${response.text}`);
  }
  assert.equal((await db.query('SELECT 1 FROM chat_messages WHERE chat_key = $1', [chat.chat_key])).rowCount, 0);
});

test('the WhatsApp status shown to the admin is always the latest event', async () => {
  events.length = 0;
  for (const [body, expected] of [
    [{ session: 'default', status: 'WORKING', me_phone: '628111111111', detail: { a: 1 } }, { session: 'default', status: 'WORKING', me_phone: '628111111111', detail: { a: 1 } }],
    [{ session: 'default', status: 'FAILED', me_phone: '' }, { session: 'default', status: 'FAILED', me_phone: null, detail: null }],
  ]) {
    assert.deepEqual((await internal('POST', '/wa/status-event', body)).json, { wa_status: expected });
    assert.deepEqual((await db.query("SELECT value FROM app_config WHERE key = 'wa_status'")).rows, [{ value: expected }]);
  }
  assert.deepEqual(events.map(({ type, id }) => [type, id]), [['wa.status', 'WORKING'], ['wa.status', 'FAILED']]);
});

test('no backend source file contains a statement that deletes chat messages', async () => {
  const root = new URL('../src/', import.meta.url);
  const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith('.js'));
  assert.ok(files.length > 30, `only ${files.length} source files scanned`);
  for (const file of files) {
    const source = await readFile(new URL(file.replaceAll('\\', '/'), root), 'utf8');
    assert.doesNotMatch(source, /(DELETE\s+FROM|TRUNCATE(\s+TABLE)?)\s+(ONLY\s+)?(public\.)?"?chat_messages/i, `${file} deletes conversation history`);
  }
});

test('only a delivered bot turn authorizes one fixed notice on takeover', async () => {
  const notice = '[_chat ini dialihkan ke admin, mohon ditunggu_]';
  for (const [prior, text, expected] of [
    [false, notice, 0], [true, 'free text', 0], [true, notice, 1],
  ]) {
    const chat = newChat();
    if (prior) {
      await db.query(
        `INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at)
         VALUES ($1, $2, $3, 'bot', 'Menu hari ini', NOW() - INTERVAL '2 minutes')`,
        [chat.chat_key, chat.wa_chat_id, randomUUID()],
      );
    }
    const turn = (await say(chat)).turn_id;
    const payload = { mode: 'AGENTIC', model_name: 'test', latency_ms: 1,
      decision: { action: 'ESCALATE_OWNER' }, agent_reply_text: text };
    await ingest(chat, turn, payload);
    const replay = await internal('POST', '/hitl/ingest', { ...chat, last_turn_id: turn, ...payload });
    assert.equal(replay.json.ignored_stale, true);
    const { rows } = await db.query('SELECT kind, body FROM outbox_messages WHERE chat_key = $1', [chat.chat_key]);
    assert.deepEqual(rows, expected ? [{ kind: 'HANDOFF_NOTICE', body: notice }] : []);
  }
});

test('live chat and recovery use only current enabled FAQs', async (t) => {
  t.after(() => db.query("DELETE FROM app_config WHERE key = 'bot_faqs'"));
  const chat = newChat();
  const entry = { title: 'Info', question: 'Kapan?', answer: 'Besok', enabled: true };
  await setConfig('bot_faqs', { revision: 1, items: [entry, { title: 'Off', question: 'Apa?', answer: 'X', enabled: false }] });
  assert.deepEqual((await say(chat)).context_doc.faqs, [entry]);
  await setConfig('bot_faqs', { revision: 2, items: [] });
  assert.deepEqual((await pending(chat))[0].context_doc.faqs, []);
});
