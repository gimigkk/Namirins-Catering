// Admin customers, settings, WhatsApp proxy and audit trail on the real application and PostgreSQL.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertErrorEnvelope, createDatabase, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, nextPhone, startAe, startApp,
} from '../test-support/harness.js';

const api = '/api/v1/admin';

async function setup(t, { reply, config } = {}) {
  const { db } = await createDatabase(t);
  const ae = await startAe(t, reply);
  const app = await startApp(t, { db, config: { aeApiUrl: ae.url, ...config } });
  const admin = await makeAdmin(db);
  const student = await makeUser(db);
  const as = (user) => (method, path, body) => app.call(method, api + path, { as: user, body });
  return {
    ...app, db, ae, admin, student, act: as(admin), actAsStudent: as(student),
    stored: async (id) => (await db.query('SELECT * FROM users WHERE id = $1', [id])).rows[0],
  };
}

test('an admin can save a customer who has a long street address', async (t) => {
  const { act, student, stored } = await setup(t);
  const address = 'Jl. Babakan Raya No. 12 RT 03/02, Kel. Dramaga | Patokan: depan Indomaret '.padEnd(255, 'x');
  for (const [method, path, body, status] of [
    ['PATCH', `/customers/${student.id}`, { full_name: 'Edited', room_detail: address }, 200],
    ['POST', '/customers', { full_name: 'New', phone: nextPhone(), room_detail: address }, 201],
  ]) {
    const response = await act(method, path, body);
    assert.equal(response.status, status, `${method}: ${response.text}`);
    assert.equal((await stored(response.json.customer.id)).room_detail, address);
    assertErrorEnvelope(await act(method, path, { ...body, room_detail: `${address}x` }), 400, 'VALIDATION_ERROR');
  }
});

test('a customer created by an admin can log in with the number and password given to them', async (t) => {
  const { act, call, stored } = await setup(t);
  const login = (phone, password) => call('POST', '/api/v1/auth/login', { body: { phone, password } });
  const created = await act('POST', '/customers', { full_name: 'Sari', phone: '0812-9999-0001', password: 'é'.repeat(36), email: '' });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.customer.password_hash, undefined);
  const row = await stored(created.json.customer.id);
  assert.deepEqual([row.phone, row.email, row.role, row.phone_verified], ['6281299990001', null, 'STUDENT', false]);
  assert.equal((await login('0812 9999 0001', 'é'.repeat(36))).status, 200);

  // Login refuses both of these, so accepting them here would create an unreachable account.
  assertErrorEnvelope(await act('POST', '/customers', { full_name: 'Sari', phone: nextPhone(), password: 'é'.repeat(37) }), 400, 'VALIDATION_ERROR');
  for (const phone of ['8129999000', '12025550100', '628123456', '6281234567890123', 'abc']) {
    assertErrorEnvelope(await act('POST', '/customers', { full_name: 'Sari', phone }), 400, 'INVALID_PHONE');
    assertErrorEnvelope(await act('PATCH', `/customers/${row.id}`, { phone }), 400, 'INVALID_PHONE');
  }
});

test('customer edits report conflicts by field and never touch admins or unknown ids', async (t) => {
  const { act, actAsStudent, admin, student, db, stored } = await setup(t);
  const other = await makeUser(db, { email: 'other@example.org' });
  const patch = (id, body) => act('PATCH', `/customers/${id}`, body);
  for (const [body, code, field] of [
    [{ phone: other.phone }, 'PHONE_ALREADY_EXISTS', 'phone'], [{ email: 'other@example.org' }, 'EMAIL_ALREADY_EXISTS', 'email'],
  ]) {
    const patched = await patch(student.id, body);
    assertErrorEnvelope(patched, 409, code);
    assert.deepEqual(patched.json.error.details, { field });
    assertErrorEnvelope(await act('POST', '/customers', { full_name: 'X', phone: nextPhone(), ...body }), 409, code);
  }
  for (const id of [admin.id, '00000000-0000-4000-8000-000000000000', 'not-an-id']) {
    assertErrorEnvelope(await patch(id, { full_name: 'Hijacked' }), 404, 'CUSTOMER_NOT_FOUND');
  }
  assert.equal((await stored(admin.id)).full_name, admin.full_name);
  assertErrorEnvelope(await patch(student.id, { role: 'ADMIN', is_active: false }), 400, 'VALIDATION_ERROR');
  assert.equal((await patch(student.id, { role: 'ADMIN', email: '', allergens: ['telur'] })).status, 200);
  const row = await stored(student.id);
  assert.deepEqual([row.role, row.email, row.allergens], ['STUDENT', null, ['telur']], 'only listed profile fields may change');
  assertErrorEnvelope(await actAsStudent('GET', '/customers'), 403, 'ADMIN_REQUIRED');
});

test('the customer list derives remaining meals and prefers the active package', async (t) => {
  const { act, student, db } = await setup(t);
  const [old, current] = [await makePackage(db, { name: 'Old' }), await makePackage(db, { name: 'Current' })];
  await makeSubscription(db, { customer: student, pack: old, status: 'EXHAUSTED' });
  const sub = await makeSubscription(db, { customer: student, pack: current, status: 'ACTIVE' });
  for (const [day, status] of [['2027-03-01', 'SCHEDULED'], ['2027-03-02', 'SCHEDULED'], ['2027-03-03', 'SKIPPED'], ['2027-03-04', 'DELIVERED']]) {
    await makeDelivery(db, { sub, date: day, status });
  }
  const fresh = await makeUser(db, { full_name: 'Zed' });
  const { customers } = (await act('GET', '/customers')).json;
  const view = Object.fromEntries(customers.map((row) => [row.id, [row.package_name, row.subscription_status, row.remaining_quota]]));
  assert.deepEqual(view, { [student.id]: ['Current', 'ACTIVE', 2], [fresh.id]: ['Belum berlangganan', null, 0] });
  assert.ok(customers.every((row) => !('password_hash' in row) && !('google_sub' in row)));
});

test('settings survive a round trip and an invalid field saves nothing', async (t) => {
  const { act, db } = await setup(t);
  const rule = { id: 'r1', label: 'Malam', days: ['MON', 'SUN'], start: '20:00', end: '23:59', enabled: true };
  const updates = { bot_mode_override: 'AUTO', bot_schedule: [rule], skip_cutoffs: { morning_time: '20:30', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 } };
  const saved = await act('PUT', '/config', updates);
  assert.equal(saved.status, 200, saved.text);
  const read = (await act('GET', '/config')).json;
  assert.deepEqual(read, saved.json);
  assert.deepEqual(Object.fromEntries(Object.keys(updates).map((key) => [key, read[key]])), updates);
  for (const bad of [{ bot_mode_override: 'OFF' }, { bot_schedule: [{ ...rule, start: '24:00' }] }, { bot_schedule: [{ ...rule, days: ['MON', 'MON'] }] }, { payment_info: {} }]) {
    assertErrorEnvelope(await act('PUT', '/config', { bot_mode_override: 'PASSIVE', ...bad }), 400, 'VALIDATION_ERROR');
  }
  await db.query(`INSERT INTO app_config (key, value) VALUES ('payment_info', '{"nmid":"private"}')`);
  assert.deepEqual((await act('GET', '/config')).json, read, 'unlisted keys must not leak into the settings page');
});

test('WhatsApp pairing passes through ae-api and degrades to 503 when it is down', async (t) => {
  let down = false;
  const { act, ae, config } = await setup(t, { reply: (path) => (down ? { httpStatus: 500 } : {
    '/internal/wa/pair-code': { code: 'ABCD-EFGH' }, '/internal/wa/qr': { mimetype: 'image/png', data: 'aGk=' },
    '/internal/wa/status': { status: 'WORKING' },
  }[path]) });
  const calls = [
    ['POST', '/wa/pair-code', { phone_number: '0812-3456-7890' }, { code: 'ABCD-EFGH' }],
    ['GET', '/wa/qr', undefined, { mimetype: 'image/png', data: 'aGk=' }],
    ['GET', '/wa/status', undefined, { status: 'WORKING', me_phone: null }],
  ];
  for (const [method, path, body, expected] of calls) assert.deepEqual((await act(method, path, body)).json, expected);
  assert.deepEqual(ae.requests[0].body, { phone_number: '6281234567890' });
  assert.ok(ae.requests.every(({ key }) => key === config.internalApiKey));
  for (const phone_number of [undefined, '12345', '1'.repeat(16), { toString: 'x' }, ['081234567890']]) {
    assertErrorEnvelope(await act('POST', '/wa/pair-code', { phone_number }), 400, 'VALIDATION_ERROR');
  }
  down = true;
  for (const [method, path, body] of calls) assertErrorEnvelope(await act(method, path, body), 503, 'AE_UNAVAILABLE');
});

test('the audit trail lists approvals and manual overrides newest first, within the requested limit', async (t) => {
  const { act, actAsStudent, admin, student, db } = await setup(t);
  const pack = await makePackage(db, { name: 'Hemat' });
  const sub = await makeSubscription(db, { customer: student, pack, status: 'ACTIVE' });
  await db.query("UPDATE subscriptions SET approved_by = $1, approved_at = '2027-01-01T00:00Z' WHERE id = $2", [admin.id, sub.id]);
  const delivery = await makeDelivery(db, { sub, date: '2027-03-01', status: 'CANCELLED' });
  await db.query("UPDATE catering_deliveries SET source = 'ADMIN_MANUAL', updated_at = '2027-01-02T00:00Z' WHERE id = $1", [delivery.id]);
  const draft = (status, chat, at, actions) => db.query(
    `INSERT INTO hitl_drafts (chat_key, wa_chat_id, customer_id, status, last_turn_id, ai_action, approved_actions, resolved_at)
     VALUES ($1, $1, $2, $3, 1, 'APPLY_SKIP', $4::jsonb, $5)`, [chat, student.id, status, JSON.stringify(actions), at]);
  await draft('APPROVED', 'a', '2027-01-03T00:00Z', [{ action: 'ESCALATE_OWNER', urgent_resolution: 'COMPENSATE_QUOTA' }, { action: 'APPLY_SKIP' }]);
  await draft('REJECTED', 'b', '2027-01-04T00:00Z', []);
  await draft('DRAFT_PENDING', 'c', null, []);
  const { logs } = (await act('GET', '/audit-logs')).json;
  assert.deepEqual(logs.map(({ source, detail, actor }) => [source, detail, actor]), [
    ['HITL_REJECT', 'Aksi APPLY_SKIP (REJECTED)', 'Sistem'],
    ['HITL_APPROVE', 'Aksi COMPENSATE_QUOTA, APPLY_SKIP (APPROVED)', 'Sistem'],
    ['ADMIN_MANUAL', 'Status morning 2027-03-01 diubah ke CANCELLED', 'Admin Dapur'],
    ['SUBSCRIPTION', 'Hemat (6 porsi)', admin.full_name],
  ]);
  for (const [query, count] of [['?limit=2', 2], ['?limit=0', 1], ['?limit=-5', 1], ['?limit=abc', 4], ['?limit=99999', 4], ['?limit=1&limit=2', 4]]) {
    assert.equal((await act('GET', `/audit-logs${query}`)).json.logs.length, count, query);
  }
  assertErrorEnvelope(await actAsStudent('GET', '/audit-logs'), 403, 'ADMIN_REQUIRED');
});

test('visitors see only packages on sale, cheapest first', async (t) => {
  const { call, db } = await setup(t);
  await makePackage(db, { name: 'Dear', price_idr: 200000 });
  await makePackage(db, { name: 'Cheap', price_idr: 100000 });
  await makePackage(db, { name: 'Retired', price_idr: 1, is_active: false });
  const { packages } = (await call('GET', '/api/v1/packages')).json;
  assert.deepEqual(packages.map(({ name }) => name), ['Cheap', 'Dear']);
});

test('FAQ edits are admin-only, atomic across tabs and stay empty after deleting the last item', async (t) => {
  const { act, actAsStudent } = await setup(t);
  const read = async () => (await act('GET', '/config')).json.bot_faqs;
  const initial = await read();
  assert.equal(initial.revision, 0);
  const [entry] = initial.items;
  const save = (revision, items) => act('PUT', '/config', { bot_faqs: { revision, items } });
  assert.equal((await actAsStudent('PUT', '/config', { bot_faqs: initial })).status, 403);
  for (const items of [[entry, entry], [{ ...entry, answer: '   ' }], [{ ...entry, enabled: 'true' }],
    [{ ...entry, question: '<script>' }], [{ ...entry, answer: 'x'.repeat(401) }], [null], Array(11).fill(entry)]) {
    assert.equal((await save(0, items)).status, 400);
  }
  assert.equal((await act('PUT', '/config', { bot_faqs: initial, bot_schedule: [] })).status, 400);
  for (const revision of [0, 1]) {
    const results = await Promise.all([save(revision, [entry]), save(revision, [{ ...entry, enabled: false }])]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal((await read()).revision, revision + 1);
  }
  assert.equal((await save(2, [])).status, 200);
  assert.deepEqual(await read(), { revision: 3, items: [] });
});

test('FAQ preview sends only active drafts to AE without saving or delivering a message', async (t) => {
  let down = false;
  const result = { reply: 'Tiap Senin.', faq_title: 'Menu', takeover: false };
  const { act, actAsStudent, db, ae, config } = await setup(t, { reply: () => down ? { httpStatus: 503 } : result });
  const path = '/config/faq-preview';
  const draft = { title: 'Menu', question: 'Kapan menu dibagikan?', answer: 'Tiap Senin.', enabled: true };
  const body = { question: 'Jadwal menu?', faqs: [draft, { ...draft, title: 'Lain', question: 'Lain?', enabled: false }] };
  assert.equal((await actAsStudent('POST', path, body)).status, 403);
  assert.equal((await act('POST', path, { ...body, question: '' })).status, 400);
  assert.deepEqual((await act('POST', path, body)).json, result);
  assert.deepEqual(ae.requests, [{ method: 'POST', path: '/internal/faq-preview', key: config.internalApiKey,
    body: { question: body.question, faqs: [draft] } }]);
  down = true;
  assert.equal((await act('POST', path, body)).status, 503);
  assert.equal((await act('GET', '/config')).json.bot_faqs.revision, 0);
  assert.equal((await db.query('SELECT id FROM outbox_messages')).rowCount, 0);
});
