import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminHitlRouter } from '../src/routes/admin-hitl.js';
import { computeValidationWarnings } from '../src/services/hitl.js';

const phone = '6280000000000';
const draft = {
  id: 'draft-1', chat_key: phone, wa_chat_id: phone + '@c.us', customer_id: 'student-1',
  status: 'DRAFT_PENDING', version: 3, last_turn_id: '99', ai_action: 'APPLY_SKIP',
  target_slots: [], dietary_notes: '', allergens: [],
};

// Compare the full transaction after the request so the router cannot mask assertion failures.
async function post(action, body, steps, { row = draft, rollback = false } = {}) {
  const script = [
    [/^BEGIN$/],
    [/^SELECT .* FROM hitl_drafts WHERE id = \$1$/, [row.id], [row]],
    [/pg_advisory_xact_lock\(hashtext\(\$1\)\)/, [row.chat_key]],
    [/FROM hitl_drafts WHERE id = \$1 FOR UPDATE/, [row.id], [row]],
    ...steps,
    [rollback ? /^ROLLBACK$/ : /^COMMIT$/],
  ];
  const calls = [];
  const events = [];
  const client = {
    async query(sql, params = []) {
      const rows = script[calls.length]?.[2] ?? [];
      calls.push({ sql: sql.trim().replace(/\s+/g, ' '), params });
      return { rows };
    },
    release() {
      calls.push({ sql: 'release', params: [] });
    },
  };
  const router = createAdminHitlRouter({
    db: { async connect() { return client; } },
    guards: {
      requireAdmin(req, _res, next) {
        req.user = { id: 'admin-1', role: 'ADMIN' };
        next();
      },
    },
    sse: {
      publish(type, data) {
        events.push({ type, id: data.id, committed: calls.some(({ sql }) => sql === 'COMMIT') });
      },
    },
  });
  const req = { method: 'POST', url: `/${row.id}/${action}`, body };
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
  };
  const result = await new Promise((resolve, reject) => {
    res.json = resolve;
    router(req, res, (error) => reject(error ?? new Error(`Unhandled route: ${req.url}`)));
  });
  script.push([/^release$/]);
  assert.equal(calls.length, script.length, JSON.stringify(calls.map(({ sql }) => sql)));
  script.forEach(([pattern, params = []], index) => {
    const call = calls[index];
    assert.match(call.sql, pattern);
    if (typeof params === 'function') params(call.params);
    else assert.deepEqual(call.params, params, call.sql);
  });
  return { status: res.statusCode, result, events };
}

function watermark(maxId) {
  return [
    /MAX\(id\).*FROM chat_messages WHERE chat_key = \$1 AND consumed_by_draft_id IS NULL AND sender_role <> 'bot'/,
    [draft.chat_key], [{ max_id: maxId }],
  ];
}

const archive = [
  /UPDATE chat_messages SET consumed_by_draft_id = \$1 WHERE chat_key = \$2 AND consumed_by_draft_id IS NULL/,
  [draft.id, draft.chat_key],
];
const hitlEvent = { type: 'hitl.updated', id: draft.id, committed: true };

test('approve applies the override, replaces the skipped meal, archives and queues a receipt', async () => {
  const date = '2099-01-05';
  const slots = [{ date, session: 'morning' }];
  const actions = [{ action: 'APPLY_SKIP', target_slots: slots }];
  const approved = { ...draft, status: 'APPROVED', resolved_by: 'admin-1', approved_actions: actions };
  const { status, result, events } = await post('approve', {
    expected_version: draft.version, override_payload: { actions },
  }, [
    watermark(draft.last_turn_id),
    [/pg_advisory_xact_lock\(hashtext\('cust:' \|\| \$1::text\)\)/, [draft.customer_id]],
    [/FROM app_config WHERE key = 'skip_cutoffs'/, [], []],
    [/FROM catering_deliveries .*FOR UPDATE/, [draft.customer_id, date, 'morning'],
      [{ id: 'meal-1', subscription_id: 'sub-1', status: 'SCHEDULED' }]],
    [/UPDATE catering_deliveries SET status = 'SKIPPED'/, ['meal-1']],
    [/FROM subscriptions s JOIN packages/, ['sub-1'],
      [{ id: 'sub-1', delivery_days: [1, 2, 3, 4, 5, 6, 7], sessions_allowed: ['morning', 'afternoon'] }]],
    [/FROM catering_deliveries WHERE customer_id/, [draft.customer_id],
      [{ delivery_date: date, session: 'morning' }]],
    [/FROM app_config WHERE key = 'skip_cutoffs'/, [], []],
    [/INSERT INTO catering_deliveries .*'SCHEDULED'/, ['sub-1', draft.customer_id, date, 'afternoon', 'HITL_WA'],
      [{ id: 'meal-2' }]],
    archive,
    [/UPDATE hitl_drafts SET status = 'APPROVED', resolved_by = \$1, resolved_at = NOW\(\)/,
      ['admin-1', JSON.stringify(actions), draft.id], [approved]],
    [/INSERT INTO outbox_messages .*'APPROVE_RECEIPT'.*'PENDING'/, ([key, chatId, message]) => {
      assert.equal(key, draft.chat_key);
      assert.equal(chatId, draft.wa_chat_id);
      assert.match(message, /\S/);
    }],
  ]);
  assert.equal(status, 200);
  assert.deepEqual(result, { draft: approved });
  assert.deepEqual(events, [hitlEvent, { ...hitlEvent, type: 'manifest.updated' }]);
});

for (const [reason, version, steps] of [
  ['stale expected_version', draft.version - 1, []],
  ['newer unconsumed turn than last_turn_id', draft.version, [watermark('100')]],
]) {
  test(`approve rolls back without writes on ${reason}`, async () => {
    const { status, result, events } = await post('approve', { expected_version: version, override_payload: { actions: [{ action: 'QUERY_ONLY' }] } }, steps,
      { rollback: true });
    assert.equal(status, 409);
    assert.equal(result.error.code, 'STALE_DRAFT');
    assert.match(result.error.message, /\S/);
    assert.deepEqual(result.latest_draft, draft);
    assert.deepEqual(events, []);
  });
}

test('reject archives the reviewed messages without changing deliveries or queuing a receipt', async () => {
  const rejected = { ...draft, status: 'REJECTED', resolved_by: 'admin-1' };
  const { status, result, events } = await post('reject', {}, [
    [/consumed_by_draft_id IS NULL AND id <= \$3$/, [draft.id, draft.chat_key, draft.last_turn_id]],
    [/UPDATE hitl_drafts SET status = 'REJECTED', resolved_by = \$1, resolved_at = NOW\(\)/,
      ['admin-1', draft.id], [rejected]],
  ]);
  assert.equal(status, 200);
  assert.deepEqual(result, { draft: rejected });
  assert.deepEqual(events, [hitlEvent]);
});

for (const existing of [true, false]) {
  test(`link-customer normalizes the phone and ${existing ? 'reuses' : 'creates'} a student`, async () => {
    const row = { ...draft, chat_key: '123@lid', wa_chat_id: '123@lid', customer_id: null };
    const student = { id: 'student-2', role: 'STUDENT', phone };
    const linked = { ...row, customer_id: student.id };
    const steps = [[/FROM users WHERE phone = \$1/, [phone], existing ? [student] : []]];
    if (!existing) {
      steps.push([/INSERT INTO users .*'STUDENT'/, ([normalized, name, hash]) => {
        assert.equal(normalized, phone);
        assert.equal(name, 'Test Student');
        assert.match(hash, /^\$2[aby]\$/);
      }, [{ id: student.id }]]);
    }
    steps.push([/FROM users u WHERE u.id = \$1/, [student.id, row.last_turn_id], [{ id: student.id }]]);
    steps.push([/FROM subscriptions WHERE customer_id = \$1/, [student.id], []]);
    steps.push([/UPDATE hitl_drafts SET customer_id = \$1/, [student.id, row.id, '["NO_ACTIVE_SUBSCRIPTION"]'], [linked]]);
    const { status, result } = await post('link-customer', {
      full_name: 'Test Student', phone: '0800-0000-0000',
    }, steps, { row });
    assert.equal(status, 200);
    assert.deepEqual(result, { draft: linked });
  });
}

const date = '2026-12-19';
const morning = { delivery_date: date, session: 'morning', status: 'SCHEDULED' };
const afternoon = { ...morning, session: 'afternoon' };
for (const [name, options, expected] of [
  ['unknown customer', { registered: false }, ['UNREGISTERED_PHONE']],
  ['inactive subscription', { active: false }, ['NO_ACTIVE_SUBSCRIPTION']],
  ['missing afternoon', { deliveries: [morning] }, ['NO_DELIVERY_ON_DATE']],
  ['skipped morning', { deliveries: [{ ...morning, status: 'SKIPPED' }, afternoon] }, ['ALREADY_SKIPPED']],
  ['before morning cutoff', { time: '13:59', dayOffset: -1 }, []],
  ['21:00 WIB (H-1)', { time: '14:00', dayOffset: -1 }, ['PARTIAL_CUTOFF']],
  ['12:00 WIB', { time: '05:00', dayOffset: 0 }, ['CUTOFF_MISSED']],
]) {
  test(`computeValidationWarnings: ${name}`, async () => {
    const { registered = true, active = true, time = '13:00', dayOffset = -1, deliveries = [morning, afternoon] } = options;
    const baseDate = new Date(`${date}T00:00:00Z`);
    baseDate.setUTCDate(baseDate.getUTCDate() + dayOffset);
    const clockIso = `${baseDate.toISOString().slice(0, 10)}T${time}:00Z`;
    const client = {
      async query(sql, params) {
        if (sql.includes('FROM users')) {
          assert.deepEqual(params, [draft.customer_id, draft.last_turn_id]);
          return { rows: registered ? [{ id: draft.customer_id, last_turn_sent_at: clockIso }] : [] };
        }
        assert.equal(params[0], draft.customer_id);
        if (sql.includes('FROM subscriptions')) {
          assert.match(sql, /status = 'ACTIVE'/);
          return { rows: active ? [{ id: 'sub-1' }] : [] };
        }
        assert.match(sql, /FROM catering_deliveries/);
        assert.deepEqual(params.slice(1), [[date], ['morning', 'afternoon']]);
        return { rows: deliveries };
      },
    };
    const warnings = await computeValidationWarnings(client, {
      customerId: draft.customer_id, targetSlots: [{ date, session: 'both' }], lastTurnId: draft.last_turn_id,
    });
    assert.deepEqual(warnings, expected);
  });
}
