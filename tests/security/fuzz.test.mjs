// Hostile values in every field of every write route: never a 5xx, never leaked internals, never executed or altered SQL.
import assert from 'node:assert/strict';
import test from 'node:test';
import { INTERNAL_KEY, startStack } from '../integration/stack.mjs';

const uuid = '00000000-0000-4000-8000-000000000000';
const slot = { date: '2026-12-01', session: 'morning' };
const decision = { action: 'QUERY_ONLY', target_slots: [slot], rejected_slots: [], session: 'morning', package_tier: 'hemat', dietary_notes: 'x', allergens: ['x'], risk_flag: 'SAFE_AUTOMATED', confidence: 1, abstained: false, cutoff_blocked: false, raw_json: {} };
const BODIES = [
  ['anon', 'POST', '/api/v1/auth/otp/request', { phone: '62811', purpose: 'REGISTER' }],
  ['anon', 'POST', '/api/v1/auth/register', { phone: '628110000001', password: 'x', otp_code: '123456', full_name: 'x', email: 'a@b.co', dorm_cluster: 'x', room_detail: 'x', dietary_notes: 'x', allergens: ['x'] }],
  ['anon', 'POST', '/api/v1/auth/reset-password', { phone: '628110000001', password: 'x', otp_code: '123456' }],
  ['anon', 'POST', '/api/v1/auth/login', { phone: '628110000001', password: 'x' }],
  ['anon', 'POST', '/api/v1/auth/google', { credential: 'x' }],
  ['student', 'PATCH', '/api/v1/student/profile', { full_name: 'x', dorm_cluster: 'x', room_detail: 'x', dietary_notes: 'x', allergens: ['x'] }],
  ['student', 'POST', '/api/v1/student/subscriptions', { package_id: uuid, start_date: '2026-12-01' }],
  ['student', 'PATCH', `/api/v1/student/subscriptions/${uuid}/checkout`, { customer_note: 'x', payment_method: 'QRIS', start_date: '2026-12-01', menu_preferences: ['x'] }],
  ['student', 'POST', '/api/v1/student/skips', { delivery_id: 1 }],
  ['admin', 'POST', `/api/v1/admin/hitl/${uuid}/approve`, { expected_version: 1, send_receipt: true, override_payload: { actions: [{ action: 'APPLY_SKIP', target_slots: [slot], note: 'x' }] } }],
  ['admin', 'POST', `/api/v1/admin/hitl/${uuid}/link-customer`, { full_name: 'x', phone: '628110000001' }],
  ['admin', 'PATCH', '/api/v1/admin/deliveries/1', { status: 'SKIPPED' }],
  ['admin', 'POST', '/api/v1/admin/deliveries/finalize-session', { date: '2020-01-01', session: 'morning' }],
  ['admin', 'POST', `/api/v1/admin/subscriptions/${uuid}/reject`, { reason: 'x', allow_reupload: true }],
  ['admin', 'POST', '/api/v1/admin/customers', { full_name: 'x', phone: '628110000001', email: 'a@b.co', dorm_cluster: 'x', room_detail: 'x', dietary_notes: 'x', allergens: ['x'], password: 'xxxxxxxx' }],
  ['admin', 'PATCH', `/api/v1/admin/customers/${uuid}`, { full_name: 'x', phone: '628110000001', email: 'a@b.co', dietary_notes: 'x', allergens: ['x'] }],
  ['admin', 'PUT', '/api/v1/admin/config', { payment_notification_phone: '628110000001', bot_mode_override: 'AUTO', skip_cutoffs: { morning_time: '21:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 }, bot_schedule: [{ id: 'x', label: 'x', days: ['MON'], start: '01:00', end: '02:00', enabled: true }], wa_status: { status: 'x', detail: 'x' } }],
  ['admin', 'POST', '/api/v1/admin/config/faq-preview', { question: 'Jam kirim?', faqs: [{ title: 'Jam', question: 'Jam berapa?', answer: 'Pagi 06.00.', enabled: true }] }],
  ['admin', 'POST', `/api/v1/admin/hitl/${uuid}/resume-bot`, { expected_version: 1, last_turn_id: 1 }],
  ['admin', 'POST', '/api/v1/admin/wa/pair-code', { phone_number: 'x' }],
  ['admin', 'POST', '/api/v1/admin/analytics/forecast/jobs', { request_key: 'x', confirmed: true }],
  ['admin', 'POST', `/api/v1/admin/analytics/forecast/editions/${uuid}/evaluation/revisions`, { reason: 'x' }],
  ['admin', 'POST', '/api/v1/admin/analytics/skips/snapshots/2026-12-01/morning/revisions', { expected_version: 1, reason: 'x' }],
  ['internal', 'POST', '/internal/chat/turns', { wamid: 'x', chat_key: '628110000001', wa_chat_id: 'x', sender_role: 'user', body: 'x', media_mime: 'x', sent_at: '2026-12-01T00:00:00Z' }],
  ['internal', 'POST', '/internal/hitl/ingest', { chat_key: '628110000001', wa_chat_id: 'x', last_turn_id: 1, mode: 'PASSIVE', degraded: false, model_name: 'x', latency_ms: 1, decision, agent_reply_text: 'x', deescalation_attempted: false }],
  ['internal', 'POST', '/internal/auth/google/whatsapp', { token: 'a'.repeat(32), phone: '628110000001', wamid: 'x' }],
  ['internal', 'POST', '/internal/wa/status-event', { session: 'x', status: 'x', me_phone: 'x', detail: 'x' }],
];
const HOSTILE = [
  "'; DROP TABLE users; --", "' OR 1=1 --", '$1', '<script>alert(1)</script>', '\u0000', 'a\u0000b', '\ud800', '\u202e\u200f\ufeff', '../../etc/passwd', '%00', '{{7*7}}', '${7*7}',
  '9'.repeat(400), 'A'.repeat(20_000), '', ' ', 'NaN', '0000-01-01', '9999-12-31', '2026-02-30', '-1', 'null', 'x@y',
  null, true, 0, -1, 1.5, 2 ** 31, 2 ** 53, 1e308, [], {}, [[]], [null], { $gt: '' }, { toString: 'x' }, JSON.parse('{"__proto__":{"a":1}}'),
];
const PATHS = [
  ['student', 'GET', '/api/v1/student/subscriptions/{}/checkout'], ['student', 'GET', '/api/v1/student/subscriptions/{}/proof'], ['student', 'DELETE', '/api/v1/student/subscriptions/{}'], ['student', 'DELETE', '/api/v1/student/skips/{}'],
  ['admin', 'POST', '/api/v1/admin/hitl/{}/reject'], ['admin', 'GET', '/api/v1/admin/subscriptions/{}/proof'], ['admin', 'POST', '/api/v1/admin/subscriptions/{}/approve'], ['admin', 'PATCH', '/api/v1/admin/customers/{}'],
  ['admin', 'GET', '/api/v1/admin/manifest?date={}'], ['admin', 'GET', '/api/v1/admin/manifest?date=2026-01-01&date={}'], ['admin', 'GET', '/api/v1/admin/audit-logs?limit={}'], ['admin', 'GET', '/api/v1/admin/analytics/forecast?edition_id={}'],
  ['admin', 'GET', '/api/v1/admin/analytics/forecast?week={}'], ['admin', 'GET', '/api/v1/admin/analytics/skips?from={}&to={}'], ['admin', 'GET', '/api/v1/admin/analytics/skips?source={}'], ['admin', 'GET', '/api/v1/admin/analytics/skips?days={}'],
  ['admin', 'GET', '/api/v1/admin/analytics/forecast/editions/{}/evaluation'], ['admin', 'POST', '/api/v1/admin/analytics/skips/snapshots/{}/morning/revisions'],
];
const RAW_PATHS = ['%', '%zz', '%E0%A4%A', '%00', '..%2f..%2f', '%27%20OR%201%3D1--', '9'.repeat(30), '-1', '1e3', '0x10', 'null', uuid, uuid.toUpperCase(), '2026-02-30', '0000-01-01', '9999-12-31', '%F0%9F%A5%97'];

/** Replace each leaf and each container of a JSON body, one at a time. */
function* variants(value, rebuild = (next) => next) {
  for (const hostile of HOSTILE) yield rebuild(hostile);
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      yield* variants(value[key], (next) => rebuild(Array.isArray(value) ? value.map((item, i) => (String(i) === key ? next : item)) : { ...value, [key]: next }));
    }
  }
}

test('input fuzzing', async (t) => {
  // The IP limits would hide the handlers after ten requests, so this suite talks to fs-api with one forwarded address per call.
  const stack = await startStack({ withAe: false });
  t.after(() => stack.close());
  const roles = { anon: {}, admin: { as: await stack.admin() }, student: { as: (await stack.student('6281600000001')).user }, internal: { headers: { 'X-Internal-Api-Key': INTERNAL_KEY } } };
  const fingerprint = async () => (await stack.db.query(`SELECT (SELECT string_agg(tablename, ',' ORDER BY tablename) FROM pg_tables WHERE schemaname = 'public') AS tables,
    (SELECT count(*)::int FROM users WHERE role = 'ADMIN') AS admins, (SELECT count(*)::int FROM subscriptions WHERE status = 'ACTIVE') AS active`)).rows[0];
  let calls = 0;
  async function attack(role, method, target, body) {
    calls += 1;
    const { headers, ...identity } = roles[role];
    const response = await stack.api(method, target, { base: stack.fsUrl, ...identity, body, headers: { ...headers, 'X-Forwarded-For': `10.${calls >> 16 & 255}.${calls >> 8 & 255}.${calls & 255}` } });
    const context = `${role} ${method} ${target} ${JSON.stringify(body)?.slice(0, 200)}`;
    assert.ok(response.status < 500 || response.json?.error?.code === 'AE_UNAVAILABLE', `${context} -> ${response.status} ${response.text.slice(0, 200)}`);
    if (response.text) assert.match(response.headers.get('content-type'), /^application\/json/, `${context}: hostile input must never be rendered as HTML`);
    assert.doesNotMatch(response.text, /at .+\.js:\d+|node_modules|syntax error at|relation "|SQLSTATE/i, `${context} leaks internals`);
  }
  async function inBatches(jobs, size = 8) { for (let i = 0; i < jobs.length; i += size) await Promise.all(jobs.slice(i, i + size).map((job) => job())); }
  const before = await fingerprint();

  for (const [role, method, target, body] of BODIES) {
    await t.test(`${method} ${target}`, () => inBatches([...variants(body)].map((variant) => () => attack(role, method, target, variant))));
  }
  await t.test('path and query parameters', () => inBatches(PATHS.flatMap(([role, method, target]) => RAW_PATHS.map((value) => () => attack(role, method, target.replaceAll('{}', value), method === 'GET' || method === 'DELETE' ? undefined : {})))));

  await t.test('the database is intact and hostile text is stored as plain data', async () => {
    assert.deepEqual(await fingerprint(), before);
    const payload = `<img src=x onerror=alert(1)>'); DROP TABLE users; --`;
    const { as } = roles.student;
    assert.equal((await stack.api('PATCH', '/api/v1/student/profile', { as, body: { full_name: payload, dietary_notes: payload } })).status, 200);
    const { rows: [saved] } = await stack.db.query('SELECT full_name, dietary_notes FROM users WHERE id = $1', [as.id]);
    assert.deepEqual(saved, { full_name: payload, dietary_notes: payload });
    assert.ok(calls > 2000, `only ${calls} requests were sent`);
  });
});
