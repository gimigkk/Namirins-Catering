import { DEFAULT_FAQS } from '../src/services/faqs.js';
import assert from 'node:assert/strict';
import express from 'express';
import test from 'node:test';
import { createInternalRouter } from '../src/routes/internal.js';
import { createOutboxWorker } from '../src/services/outbox.js';
import { listenSafely } from '../test-support/serve.js';

const INTERNAL_KEY = 'test-internal-key';
const CHAT_KEY = '6281234567890';
const WA_CHAT_ID = `${CHAT_KEY}@c.us`;
const TURN = {
  wamid: 'false_6281234567890@c.us_3EB0TEST',
  chat_key: CHAT_KEY,
  wa_chat_id: WA_CHAT_ID,
  sender_role: 'user',
  body: 'Min besok siang skip ya',
  media_mime: null,
  sent_at: '2026-11-28T07:45:00+07:00',
};
const INGEST = {
  chat_key: CHAT_KEY,
  wa_chat_id: WA_CHAT_ID,
  last_turn_id: 1,
  mode: 'PASSIVE',
  degraded: false,
  model_name: 'palipi-qwen3-1.7b-q4_k_m',
  latency_ms: 1420,
  decision: {
    action: 'APPLY_SKIP',
    target_slots: [{ date: '2026-11-29', session: 'morning' }],
    rejected_slots: [],
    session: 'morning',
    package_tier: 'unspecified',
    dietary_notes: null,
    allergens: [],
    risk_flag: 'SAFE_AUTOMATED',
    confidence: 0.91,
    abstained: false,
    cutoff_blocked: false,
    raw_json: { a: 'APPLY_SKIP' },
  },
  agent_reply_text: null,
};

function createFakeDb() {
  const state = {
    config: new Map([
      ['bot_mode_override', 'PASSIVE'],
      ['bot_schedule', []],
      ['skip_cutoffs', { morning_time: '21:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 }],
    ]),
    packages: [
      {
        code: 'HARIAN_HEMAT_10',
        name: 'Paket Hemat 10 Porsi',
        tier: 'hemat',
        meals_included: 10,
        sessions_allowed: ['morning', 'afternoon'],
        delivery_days: [1, 2, 3, 4, 5, 6, 7],
        price_idr: 150000,
      },
    ],
    menuSchedule: [],
    users: new Map(),
    deliveries: [],
    messages: [],
    drafts: [],
    aiLogs: [],
    outbox: [],
    pendingRows: [],
    locks: [],
    queryCalls: 0,
    released: 0,
    nextMessageId: 1,
    nextOutboxId: 1,
  };

  const empty = { rows: [], rowCount: 0 };

  async function query(sql, params = []) {
    const text = sql.replace(/\s+/g, ' ').trim();
    state.queryCalls += 1;

    if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return empty;
    if (text.startsWith('SELECT pg_try_advisory_xact_lock')) return { rows: [{ acquired: true }] };
    if (text.startsWith('SELECT pg_advisory_xact_lock')) {
      state.locks.push(params[0]);
      return empty;
    }
    if (text.startsWith('SELECT key, value FROM app_config WHERE key IN')) {
      const rows = ['bot_mode_override', 'bot_schedule', 'skip_cutoffs', 'bot_faqs']
        .filter((key) => state.config.has(key))
        .map((key) => ({ key, value: state.config.get(key) }));
      return { rows, rowCount: rows.length };
    }
    if (text.includes('FROM packages WHERE is_active = TRUE')) {
      return { rows: state.packages, rowCount: state.packages.length };
    }
    if (text.includes('FROM menu_items')) {
      return {
        rows: [
          {
            id: 'mi-1', code: 'menu-1', name: 'Ayam Bakar + Sayur Asem',
            category: 'Bento', description: 'Ayam bakar madu & sayur asem', allergens: ['kedelai'],
            default_photo_slot: null, photo_mime: null, photo_size: null, photo_updated_at: null,
            is_active: true, created_at: null, updated_at: null,
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes('FROM menu_schedule ms JOIN menu_items mi')) {
      const [fromDate] = params;
      return {
        rows: [
          {
            menu_date: fromDate, session: 'morning', menu_item_id: 'mi-1', code: 'menu-1',
            name: 'Ayam Bakar + Sayur Asem', category: 'Bento', description: '', allergens: [],
            default_photo_slot: null, has_photo: false, photo_updated_at: null, is_active: true, updated_at: null,
          },
          {
            menu_date: fromDate, session: 'afternoon', menu_item_id: 'mi-2', code: 'menu-2',
            name: 'Telur Balado + Capcay', category: 'Bento', description: '', allergens: [],
            default_photo_slot: null, has_photo: false, photo_updated_at: null, is_active: true, updated_at: null,
          },
        ],
        rowCount: 2,
      };
    }
    if (text.startsWith('INSERT INTO app_config')) {
      const value = JSON.parse(params[0]);
      state.config.set('wa_status', value);
      return { rows: [{ key: 'wa_status', value }], rowCount: 1 };
    }
    if (text.startsWith('INSERT INTO chat_messages')) {
      if (text.includes("'bot'")) {
        const [chatKey, waChatId, wamid, body] = params;
        if (wamid && state.messages.some((row) => row.wamid === wamid)) return empty;
        const row = {
          id: state.nextMessageId++,
          chat_key: chatKey,
          wa_chat_id: waChatId,
          wamid,
          sender_role: 'bot',
          body,
          media_mime: null,
          sent_at: new Date(),
          consumed_by_draft_id: null,
        };
        state.messages.push(row);
        return { rows: [{ id: row.id }], rowCount: 1 };
      }
      const [chatKey, waChatId, wamid, senderRole, body, mediaMime, sentAt] = params;
      if (state.messages.some((row) => row.wamid === wamid)) return empty;
      const row = {
        id: state.nextMessageId++,
        chat_key: chatKey,
        wa_chat_id: waChatId,
        wamid,
        sender_role: senderRole,
        body,
        media_mime: mediaMime,
        sent_at: new Date(sentAt),
        consumed_by_draft_id: null,
      };
      state.messages.push(row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (text === 'SELECT id, sent_at FROM chat_messages WHERE wamid = $1') {
      const row = state.messages.find((message) => message.wamid === params[0]);
      return row ? { rows: [{ id: row.id, sent_at: row.sent_at }], rowCount: 1 } : empty;
    }
    if (text.startsWith('SELECT id, sender_role, body, sent_at FROM (')) {
      const rows = state.messages
        .filter((row) => row.chat_key === params[0] && !row.consumed_by_draft_id)
        .sort((a, b) => b.id - a.id)
        .slice(0, 12)
        .sort((a, b) => a.id - b.id);
      return { rows, rowCount: rows.length };
    }
    if (text.startsWith('SELECT u.id, u.full_name')) {
      const user = state.users.get(params[0]);
      return user ? { rows: [{ ...user }], rowCount: 1 } : empty;
    }
    if (text.startsWith('SELECT to_char(delivery_date')) {
      const rows = state.deliveries
        .filter((row) => row.customer_id === params[0])
        .map(({ date, session, status }) => ({ date, session, status }));
      return { rows, rowCount: rows.length };
    }
    if (text.startsWith('SELECT MAX(id) AS max_id FROM chat_messages')) {
      const ids = state.messages
        .filter((row) => row.chat_key === params[0] && !row.consumed_by_draft_id && row.sender_role !== 'bot')
        .map((row) => row.id);
      return { rows: [{ max_id: ids.length ? Math.max(...ids) : null }], rowCount: 1 };
    }
    if (text === "SELECT id FROM users WHERE phone = $1 AND role = 'STUDENT'") {
      const user = state.users.get(params[0]);
      return user ? { rows: [{ id: user.id }], rowCount: 1 } : empty;
    }
    if (text.startsWith('SELECT id FROM hitl_drafts WHERE chat_key')) {
      return { rows: state.drafts.filter(row => row.chat_key === params[0] && row.owner_takeover) };
    }
    if (text.startsWith('SELECT id, customer_id, status, version, target_slots, ai_action, retraction_hint, validation_warnings FROM hitl_drafts')) {
      const draft = state.drafts.find(
        (row) => row.chat_key === params[0] && ['DRAFT_PENDING', 'PROCESSING_DEGRADED'].includes(row.status),
      );
      return draft ? { rows: [{ ...draft }], rowCount: 1 } : empty;
    }
    if (text.startsWith('UPDATE hitl_drafts SET retraction_hint = TRUE')) {
      const draft = state.drafts.find((row) => row.id === params[0]);
      draft.retraction_hint = true;
      draft.last_turn_id = Number(params[1]);
      draft.version += 1;
      draft.updated_at = new Date();
      return { rows: [{ id: draft.id, status: draft.status, version: draft.version }], rowCount: 1 };
    }
    if (text.startsWith('UPDATE hitl_drafts SET wa_chat_id = $1')) {
      const draft = state.drafts.find((row) => row.id === params[14]);
      const [
        waChatId, customerId, status, lastTurnId, aiAction, targetSlots, rejectedSlots,
        targetSession, packageTier, dietaryNotes, allergens, riskFlag, confidence, warnings,
      ] = params;
      Object.assign(draft, {
        wa_chat_id: waChatId,
        customer_id: customerId,
        status,
        version: draft.version + 1,
        last_turn_id: Number(lastTurnId),
        ai_action: aiAction,
        target_slots: JSON.parse(targetSlots),
        rejected_slots: JSON.parse(rejectedSlots),
        target_session: targetSession,
        package_tier: packageTier,
        dietary_notes: dietaryNotes,
        allergens,
        risk_flag: riskFlag,
        confidence,
        retraction_hint: false,
        validation_warnings: JSON.parse(warnings),
        updated_at: new Date(),
      });
      return { rows: [{ id: draft.id, status: draft.status, version: draft.version }], rowCount: 1 };
    }
    if (text.startsWith('INSERT INTO hitl_drafts')) {
      const [
        chatKey, waChatId, customerId, status, lastTurnId, aiAction, targetSlots, rejectedSlots,
        targetSession, packageTier, dietaryNotes, allergens, riskFlag, confidence, warnings,
      ] = params;
      const draft = {
        id: `draft-${state.drafts.length + 1}`,
        chat_key: chatKey,
        wa_chat_id: waChatId,
        customer_id: customerId,
        status,
        version: 1,
        last_turn_id: Number(lastTurnId),
        ai_action: aiAction,
        target_slots: JSON.parse(targetSlots),
        rejected_slots: JSON.parse(rejectedSlots),
        target_session: targetSession,
        package_tier: packageTier,
        dietary_notes: dietaryNotes,
        allergens,
        risk_flag: riskFlag,
        confidence,
        retraction_hint: false,
        validation_warnings: JSON.parse(warnings),
        updated_at: new Date(),
      };
      state.drafts.push(draft);
      return { rows: [{ id: draft.id, status: draft.status, version: draft.version }], rowCount: 1 };
    }
    if (text.startsWith('SELECT COUNT(*)::int AS count FROM chat_messages')) {
      const count = state.messages.filter(
        (row) => row.chat_key === params[0] && !row.consumed_by_draft_id,
      ).length;
      return { rows: [{ count }], rowCount: 1 };
    }
    if (text.startsWith('INSERT INTO ai_decision_logs')) {
      const log = {
        id: state.aiLogs.length + 1,
        draft_id: params[0],
        chat_key: params[1],
        mode: params[2],
        model_name: params[3],
        input_turn_count: params[4],
        last_turn_id: Number(params[5]),
        raw_output: JSON.parse(params[6]),
        action: params[7],
        confidence: params[8],
        latency_ms: params[9],
        degraded: params[10],
      };
      state.aiLogs.push(log);
      return { rows: [{ id: log.id }], rowCount: 1 };
    }
    if (text.startsWith('INSERT INTO outbox_messages')) {
      const [chatKey, waChatId, body] = params;
      const row = {
        id: state.nextOutboxId++,
        chat_key: chatKey,
        wa_chat_id: waChatId,
        body,
        kind: 'AGENT_BOT_REPLY',
        record_as_bot_turn: true,
        status: 'PENDING',
        attempts: 0,
        next_retry_at: new Date(Date.now() - 1000),
        sent_wamid: null,
        last_error: null,
        sent_at: null,
      };
      state.outbox.push(row);
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (text.startsWith('WITH recent AS')) {
      return { rows: state.pendingRows.map((row) => ({ ...row })), rowCount: state.pendingRows.length };
    }
    if (text.startsWith('SELECT id, chat_key, wa_chat_id, body, kind, record_as_bot_turn, attempts FROM outbox_messages')) {
      const now = Date.now();
      const rows = state.outbox
        .filter((row) => row.status === 'PENDING' && new Date(row.next_retry_at).getTime() <= now)
        .sort((a, b) => a.id - b.id)
        .slice(0, params[0] || 20);
      return { rows: rows.map((row) => ({ ...row })), rowCount: rows.length };
    }
    if (text.startsWith("UPDATE outbox_messages SET status = 'SENT'")) {
      const [wamid, id] = params;
      const row = state.outbox.find((item) => item.id === id);
      Object.assign(row, { status: 'SENT', sent_wamid: wamid, sent_at: new Date(), last_error: null });
      return { rows: [], rowCount: 1 };
    }
    if (text.startsWith("UPDATE outbox_messages SET attempts = $1, status = 'FAILED'")) {
      const [attempts, lastError, id] = params;
      const row = state.outbox.find((item) => item.id === id);
      Object.assign(row, { attempts, status: 'FAILED', last_error: lastError });
      return { rows: [], rowCount: 1 };
    }
    if (text.startsWith('UPDATE outbox_messages SET attempts = $1, last_error = $2, next_retry_at = $3')) {
      const [attempts, lastError, nextRetryAt, id] = params;
      const row = state.outbox.find((item) => item.id === id);
      Object.assign(row, { attempts, last_error: lastError, next_retry_at: nextRetryAt });
      return { rows: [], rowCount: 1 };
    }
    return empty;
  }

  const db = {
    query,
    connect: async () => ({
      query,
      release: () => { state.released += 1; },
    }),
  };
  return { state, db };
}

function createSse() {
  const events = [];
  return { events, publish: (type, data) => events.push({ type, data }) };
}

async function serveRouter(t, { db, sse, config = { internalApiKey: INTERNAL_KEY } }) {
  const app = express();
  app.use(express.json());
  app.use('/internal', createInternalRouter({ db, config, sse }));
  app.use((error, _req, res, _next) => {
    res.status(error.status || 500).json({
      error: { code: error.code || 'INTERNAL_ERROR', message: error.message, details: error.details || {} },
    });
  });
  const server = await listenSafely(app);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('internal routes require the shared API key and reject invalid bodies', async (t) => {
  const { state, db } = createFakeDb();
  const url = await serveRouter(t, { db });

  const missing = await fetch(`${url}/internal/chat/pending-episodes`);
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).error.code, 'UNAUTHORIZED');
  assert.equal(state.queryCalls, 0);

  const wrong = await fetch(`${url}/internal/chat/pending-episodes`, {
    headers: { 'X-Internal-Api-Key': 'wrong-key' },
  });
  assert.equal(wrong.status, 401);
  assert.equal(state.queryCalls, 0);

  const invalid = await fetch(`${url}/internal/chat/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': INTERNAL_KEY },
    body: JSON.stringify({ chat_key: CHAT_KEY }),
  });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error.code, 'INVALID_REQUEST');

  const empty = await fetch(`${url}/internal/chat/pending-episodes`, {
    headers: { 'X-Internal-Api-Key': INTERNAL_KEY },
  });
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), []);
});

test('chat turns persist one message and dedupe by wamid with dossier and context', async (t) => {
  const { state, db } = createFakeDb();
  state.users.set(CHAT_KEY, {
    id: 'customer-1',
    full_name: 'Budi Santoso',
    dorm_cluster: 'Asrama IPB C1',
    dietary_notes: 'no udang',
    allergens: ['udang'],
    remaining_quota: 12,
  });
  state.deliveries.push({
    customer_id: 'customer-1',
    date: '2026-11-29',
    session: 'morning',
    status: 'SCHEDULED',
  });
  const url = await serveRouter(t, { db, sse: createSse() });

  const headers = { 'Content-Type': 'application/json', 'X-Internal-Api-Key': INTERNAL_KEY };
  const first = await fetch(`${url}/internal/chat/turns`, {
    method: 'POST', headers, body: JSON.stringify(TURN),
  });
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.duplicate, false);
  assert.equal(firstBody.turn_id, 1);
  assert.equal(firstBody.active_mode, 'PASSIVE');
  assert.deepEqual(firstBody.bot_schedule, []);
  assert.equal(firstBody.clock_wib, '2026-11-28 07:45:00');
  assert.deepEqual(firstBody.turns, [{
    role: 'user', content: TURN.body, timestamp: '2026-11-28 07:45:00',
  }]);
  assert.deepEqual(firstBody.customer_dossier, {
    registered: true,
    customer_id: 'customer-1',
    full_name: 'Budi Santoso',
    dorm_cluster: 'Asrama IPB C1',
    dietary_notes: 'no udang',
    allergens: ['udang'],
    remaining_quota: 12,
    upcoming_deliveries: [{ date: '2026-11-29', session: 'morning', status: 'SCHEDULED' }],
  });
  assert.deepEqual(firstBody.context_doc, {
    faqs: DEFAULT_FAQS.items,
    today_menu: { morning: 'Ayam Bakar + Sayur Asem', afternoon: 'Telur Balado + Capcay' },
    upcoming_menus: [
      { date: '2026-11-28', morning: 'Ayam Bakar + Sayur Asem', afternoon: 'Telur Balado + Capcay' },
      { date: '2026-11-29', morning: '', afternoon: '' },
      { date: '2026-11-30', morning: '', afternoon: '' },
      { date: '2026-12-01', morning: '', afternoon: '' },
      { date: '2026-12-02', morning: '', afternoon: '' },
      { date: '2026-12-03', morning: '', afternoon: '' },
      { date: '2026-12-04', morning: '', afternoon: '' },
    ],
    skip_cutoffs: {
      morning_time: '21:00',
      morning_day_offset: -1,
      afternoon_time: '12:00',
      afternoon_day_offset: 0,
    },
    menu_catalog: [
      {
        name: 'Ayam Bakar + Sayur Asem',
        category: 'Bento',
        description: 'Ayam bakar madu & sayur asem',
        allergens: ['kedelai'],
      },
    ],
    packages: [
      {
        code: 'HARIAN_HEMAT_10',
        name: 'Paket Hemat 10 Porsi',
        tier: 'hemat',
        meals_included: 10,
        sessions_allowed: ['morning', 'afternoon'],
        delivery_days: [1, 2, 3, 4, 5, 6, 7],
        price_idr: 150000,
      },
    ],
  });

  const duplicate = await fetch(`${url}/internal/chat/turns`, {
    method: 'POST', headers, body: JSON.stringify(TURN),
  });
  assert.equal(duplicate.status, 200);
  const duplicateBody = await duplicate.json();
  assert.equal(duplicateBody.duplicate, true);
  assert.equal(duplicateBody.turn_id, 1);
  assert.equal(state.messages.length, 1);
});

test('hitl ingest ignores stale turns without touching drafts, logs, outbox, or SSE', async (t) => {
  const { state, db } = createFakeDb();
  state.messages.push({
    id: 2, chat_key: CHAT_KEY, wa_chat_id: WA_CHAT_ID, wamid: TURN.wamid,
    sender_role: 'user', body: TURN.body, media_mime: null,
    sent_at: new Date(TURN.sent_at), consumed_by_draft_id: null,
  });
  state.nextMessageId = 3;
  const sse = createSse();
  const url = await serveRouter(t, { db, sse });

  const response = await fetch(`${url}/internal/hitl/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': INTERNAL_KEY },
    body: JSON.stringify({ ...INGEST, last_turn_id: 1, agent_reply_text: 'Balasan bot' }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ignored_stale: true });
  assert.equal(state.drafts.length, 0);
  assert.equal(state.aiLogs.length, 0);
  assert.equal(state.outbox.length, 0);
  assert.equal(sse.events.length, 0);
});

test('hitl ingest upserts open draft, logs decision, enqueues bot reply, and publishes SSE', async (t) => {
  const { state, db } = createFakeDb();
  state.users.set(CHAT_KEY, {
    id: 'customer-1',
    full_name: 'Budi Santoso',
    dorm_cluster: 'Asrama IPB C1',
    dietary_notes: 'no udang',
    allergens: ['udang'],
    remaining_quota: 12,
  });
  state.messages.push({
    id: 1, chat_key: CHAT_KEY, wa_chat_id: WA_CHAT_ID, wamid: TURN.wamid,
    sender_role: 'user', body: TURN.body, media_mime: null,
    sent_at: new Date(TURN.sent_at), consumed_by_draft_id: null,
  });
  state.nextMessageId = 2;
  const sse = createSse();
  const url = await serveRouter(t, { db, sse });
  const headers = { 'Content-Type': 'application/json', 'X-Internal-Api-Key': INTERNAL_KEY };

  const first = await fetch(`${url}/internal/hitl/ingest`, {
    method: 'POST', headers, body: JSON.stringify(INGEST),
  });
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.ignored_stale, false);
  assert.equal(firstBody.draft_id, 'draft-1');
  assert.equal(firstBody.draft_status, 'DRAFT_PENDING');
  assert.equal(firstBody.draft_version, 1);
  assert.ok(Array.isArray(firstBody.validation_warnings));
  assert.equal(state.drafts.length, 1);
  assert.deepEqual(state.drafts[0].target_slots, [{ date: '2026-11-29', session: 'morning' }]);
  assert.equal(state.aiLogs.length, 1);
  assert.equal(state.aiLogs[0].draft_id, 'draft-1');
  assert.equal(state.aiLogs[0].action, 'APPLY_SKIP');
  assert.equal(state.aiLogs[0].input_turn_count, 1);
  assert.equal(state.aiLogs[0].mode, 'PASSIVE');
  assert.equal(state.outbox.length, 0);
  assert.equal(sse.events.length, 1);
  assert.equal(sse.events[0].type, 'hitl.updated');
  assert.equal(sse.events[0].data.id, 'draft-1');
  assert.equal(state.locks[0], CHAT_KEY);

  const second = await fetch(`${url}/internal/hitl/ingest`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...INGEST,
      decision: { ...INGEST.decision, action: 'UPDATE_DIETARY', dietary_notes: 'alergi udang' },
      agent_reply_text: 'Terima kasih kak, pesan kakak sudah kami catat.',
    }),
  });
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.ignored_stale, false);
  assert.equal(secondBody.draft_id, 'draft-1');
  assert.equal(secondBody.draft_version, 2);
  assert.equal(state.drafts.length, 1);
  assert.equal(state.drafts[0].ai_action, 'UPDATE_DIETARY');
  assert.equal(state.drafts[0].dietary_notes, 'alergi udang');
  assert.equal(state.aiLogs.length, 2);
  assert.equal(state.outbox.length, 1);
  assert.equal(state.outbox[0].kind, 'AGENT_BOT_REPLY');
  assert.equal(state.outbox[0].body, 'Terima kasih kak, pesan kakak sudah kami catat.');
  assert.equal(state.outbox[0].record_as_bot_turn, true);
  assert.equal(sse.events.length, 2);
});

test('hitl ingest suppresses passive query-only drafts and marks retraction hint on open drafts', async (t) => {
  const { state, db } = createFakeDb();
  state.messages.push({
    id: 1, chat_key: CHAT_KEY, wa_chat_id: WA_CHAT_ID, wamid: TURN.wamid,
    sender_role: 'user', body: TURN.body, media_mime: null,
    sent_at: new Date(TURN.sent_at), consumed_by_draft_id: null,
  });
  state.nextMessageId = 2;
  const url = await serveRouter(t, { db, sse: createSse() });
  const headers = { 'Content-Type': 'application/json', 'X-Internal-Api-Key': INTERNAL_KEY };
  const queryOnly = {
    ...INGEST,
    decision: { ...INGEST.decision, action: 'QUERY_ONLY', target_slots: [], session: 'unspecified' },
  };

  const suppressed = await fetch(`${url}/internal/hitl/ingest`, {
    method: 'POST', headers, body: JSON.stringify(queryOnly),
  });
  assert.equal(suppressed.status, 200);
  const suppressedBody = await suppressed.json();
  assert.equal(suppressedBody.draft_id, null);
  assert.equal(suppressedBody.draft_status, null);
  assert.equal(state.drafts.length, 0);
  assert.equal(state.aiLogs.length, 1);
  assert.equal(state.aiLogs[0].draft_id, null);

  await fetch(`${url}/internal/hitl/ingest`, {
    method: 'POST', headers, body: JSON.stringify(INGEST),
  });
  assert.equal(state.drafts.length, 1);
  const hinted = await fetch(`${url}/internal/hitl/ingest`, {
    method: 'POST', headers, body: JSON.stringify({ ...queryOnly, last_turn_id: 1 }),
  });
  assert.equal(hinted.status, 200);
  const hintedBody = await hinted.json();
  assert.equal(hintedBody.draft_id, 'draft-1');
  assert.equal(hintedBody.draft_version, 2);
  assert.equal(state.drafts[0].retraction_hint, true);
  assert.equal(state.drafts.length, 1);
});

test('pending episodes include turn window, resolved mode, dossier, and context doc', async (t) => {
  const { state, db } = createFakeDb();
  state.config.set('bot_mode_override', 'AGENTIC');
  state.users.set(CHAT_KEY, {
    id: 'customer-1',
    full_name: 'Budi Santoso',
    dorm_cluster: 'Asrama IPB C1',
    dietary_notes: '',
    allergens: [],
    remaining_quota: 4,
  });
  state.messages.push({
    id: 7, chat_key: CHAT_KEY, wa_chat_id: WA_CHAT_ID, wamid: TURN.wamid,
    sender_role: 'user', body: TURN.body, media_mime: null,
    sent_at: new Date(TURN.sent_at), consumed_by_draft_id: null,
  });
  state.nextMessageId = 8;
  state.pendingRows.push({
    chat_key: CHAT_KEY,
    wa_chat_id: WA_CHAT_ID,
    turn_id: 7,
    last_turn_at: new Date(TURN.sent_at),
  });
  const url = await serveRouter(t, { db, sse: createSse() });

  const response = await fetch(`${url}/internal/chat/pending-episodes`, {
    headers: { 'X-Internal-Api-Key': INTERNAL_KEY },
  });
  assert.equal(response.status, 200);
  const episodes = await response.json();
  assert.equal(episodes.length, 1);
  assert.equal(episodes[0].chat_key, CHAT_KEY);
  assert.equal(episodes[0].wa_chat_id, WA_CHAT_ID);
  assert.equal(episodes[0].turn_id, 7);
  assert.equal(episodes[0].active_mode, 'AGENTIC');
  assert.equal(episodes[0].clock_wib, '2026-11-28 07:45:00');
  assert.deepEqual(episodes[0].turns, [{
    role: 'user', content: TURN.body, timestamp: '2026-11-28 07:45:00',
  }]);
  assert.equal(episodes[0].customer_dossier.registered, true);
  assert.equal(episodes[0].customer_dossier.remaining_quota, 4);
  assert.deepEqual(episodes[0].context_doc.today_menu, {
    morning: 'Ayam Bakar + Sayur Asem', afternoon: 'Telur Balado + Capcay',
  });
});

test('WA status event upserts app config and publishes wa.status', async (t) => {
  const { state, db } = createFakeDb();
  const sse = createSse();
  const url = await serveRouter(t, { db, sse });
  const payload = {
    session: 'default', status: 'WORKING', me_phone: '628111111111', detail: null,
  };

  const response = await fetch(`${url}/internal/wa/status-event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': INTERNAL_KEY },
    body: JSON.stringify(payload),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { wa_status: payload });
  assert.deepEqual(state.config.get('wa_status'), payload);
  assert.equal(sse.events.length, 1);
  assert.equal(sse.events[0].type, 'wa.status');
  assert.equal(sse.events[0].data.id, 'WORKING');
  assert.equal(typeof sse.events[0].data.ts, 'string');
});

function outboxRow(overrides = {}) {
  return {
    id: 1,
    chat_key: CHAT_KEY,
    wa_chat_id: WA_CHAT_ID,
    body: 'Terima kasih kak, pesan kakak sudah kami catat.',
    kind: 'AGENT_BOT_REPLY',
    record_as_bot_turn: true,
    status: 'PENDING',
    attempts: 0,
    next_retry_at: new Date(Date.now() - 1000),
    sent_wamid: null,
    last_error: null,
    sent_at: null,
    ...overrides,
  };
}

test('a hold at dispatch suppresses a previously queued receipt and bot reply', async () => {
  const { state, db } = createFakeDb();
  state.drafts.push({ chat_key: CHAT_KEY, owner_takeover: true, status: 'APPROVED' });
  state.outbox.push(outboxRow({ id: 1 }), outboxRow({ id: 2, kind: 'APPROVE_RECEIPT' }));
  const sent = [];
  const worker = createOutboxWorker({ db, ae: { sendWaMessage: async msg => sent.push(msg) } });
  assert.equal(await worker.runOnce(), 0);
  assert.deepEqual(sent, []);
});

test('outbox runOnce marks sent messages and records bot turns only when flagged', async () => {
  const { state, db } = createFakeDb();
  state.outbox.push(
    outboxRow({ id: 1 }),
    outboxRow({
      id: 2,
      kind: 'APPROVE_RECEIPT',
      body: 'Permintaan kakak sudah disetujui Admin.',
      record_as_bot_turn: false,
    }),
  );
  const calls = [];
  const ae = {
    sendWaMessage: async (payload) => {
      calls.push(payload);
      return { wamid: `true_${calls.length}`, dry_run: false };
    },
  };
  const worker = createOutboxWorker({ db, ae, logger: { warn() {}, error() {} } });

  assert.equal(await worker.runOnce(), 2);
  assert.deepEqual(calls, [
    { chatId: WA_CHAT_ID, text: 'Terima kasih kak, pesan kakak sudah kami catat.', sendSeen: true },
    { chatId: WA_CHAT_ID, text: 'Permintaan kakak sudah disetujui Admin.', sendSeen: true },
  ]);
  assert.equal(state.outbox[0].status, 'SENT');
  assert.equal(state.outbox[0].sent_wamid, 'true_1');
  assert.ok(state.outbox[0].sent_at instanceof Date);
  assert.equal(state.outbox[1].status, 'SENT');
  assert.equal(state.messages.length, 1);
  assert.equal(state.messages[0].sender_role, 'bot');
  assert.equal(state.messages[0].wamid, 'true_1');
  assert.equal(state.messages[0].chat_key, CHAT_KEY);
  assert.equal(state.messages[0].body, state.outbox[0].body);
});

test('outbox failures retry with backoff and cap at eight attempts', async () => {
  const { state, db } = createFakeDb();
  state.outbox.push(
    outboxRow({ id: 1, attempts: 7 }),
    outboxRow({ id: 2, attempts: 0 }),
    outboxRow({ id: 3, attempts: 6 }),
  );
  const logs = [];
  const ae = {
    sendWaMessage: async () => {
      throw new Error('WAHA 503');
    },
  };
  const worker = createOutboxWorker({
    db,
    ae,
    logger: { warn: (message) => logs.push(message), error() {} },
  });

  const before = Date.now();
  assert.equal(await worker.runOnce(), 3);

  const failed = state.outbox.find((row) => row.id === 1);
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.attempts, 8);
  assert.equal(failed.last_error, 'WAHA 503');

  const retried = state.outbox.find((row) => row.id === 2);
  assert.equal(retried.status, 'PENDING');
  assert.equal(retried.attempts, 1);
  assert.equal(retried.last_error, 'WAHA 503');
  assert.ok(new Date(retried.next_retry_at).getTime() > before + 10_000);

  const stillPending = state.outbox.find((row) => row.id === 3);
  assert.equal(stillPending.status, 'PENDING');
  assert.equal(stillPending.attempts, 7);
  assert.ok(new Date(stillPending.next_retry_at).getTime() > before);

  assert.equal(state.messages.length, 0);
  assert.equal(logs.length, 3);
});

test('outbox start and stop drive a single worker loop', async () => {
  const { state, db } = createFakeDb();
  state.outbox.push(outboxRow({ id: 1 }));
  let calls = 0;
  const ae = {
    sendWaMessage: async () => {
      calls += 1;
      return { wamid: 'true_tick', dry_run: false };
    },
  };
  const worker = createOutboxWorker({ db, ae, logger: { warn() {}, error() {} } });
  worker.start(10_000);
  await new Promise((resolve) => setTimeout(resolve, 25));
  worker.stop();
  assert.equal(calls, 1);
  assert.equal(state.outbox[0].status, 'SENT');
});
