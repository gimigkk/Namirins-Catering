import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after } from 'node:test';
import {
  assertErrorEnvelope, createDatabase, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, startApp,
} from '../test-support/harness.js';

const { db } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const [admin, student] = [await makeAdmin(db), await makeUser(db)];
const pack = await makePackage(db);
const sub = await makeSubscription(db, { customer: student, pack, status: 'ACTIVE' });
const meal = await makeDelivery(db, { sub, date: '2099-01-05' });
const { rows: [draft] } = await db.query(`INSERT INTO hitl_drafts (chat_key, wa_chat_id, customer_id, status, last_turn_id, ai_action)
  VALUES ($1, 'x@c.us', $2, 'DRAFT_PENDING', 1, 'APPLY_SKIP') RETURNING id`, [student.phone, student.id]);

const BAD_DATES = ['0000-01-01', '2026-02-30', '2027-02-29', '2026-13-01', '2026-1-1', '10000-01-01', '9999-12-32', 'NaN', 'infinity', '2026-01-01T00:00:00Z'];
const BAD_IDS = ['0', '-1', '1.5', '1e3', '0x10', 'NaN', '9223372036854775808', '9'.repeat(400)];
const api = '/api/v1';
const cases = [];
const add = (as, method, path, body, status, code) => cases.push({ as, method, path, body, status, code });

for (const id of BAD_IDS) {
  add(admin, 'PATCH', `/admin/deliveries/${id}`, { status: 'SKIPPED' }, 400, 'INVALID_DELIVERY_ID');
  add(student, 'DELETE', `/student/skips/${id}`, undefined, 400, 'VALIDATION_ERROR');
  add(student, 'POST', '/student/skips', { delivery_id: id }, 400, 'VALIDATION_ERROR');
}
for (const id of [0, -1, 1.5, 2 ** 53, null, true, [1], {}, '']) add(student, 'POST', '/student/skips', { delivery_id: id }, 400, 'VALIDATION_ERROR');
add(admin, 'PATCH', '/admin/deliveries/9223372036854775807', { status: 'SKIPPED' }, 404, 'DELIVERY_NOT_FOUND');
add(student, 'POST', '/student/skips', { delivery_id: '9223372036854775807' }, 404, 'DELIVERY_NOT_FOUND');
for (const status of [undefined, null, '', 'scheduled', 'DONE', ['SKIPPED'], { toString: 'SKIPPED' }, 1]) {
  add(admin, 'PATCH', `/admin/deliveries/${meal.id}`, { status }, 400, 'INVALID_STATUS');
}
for (const date of BAD_DATES) {
  const query = encodeURIComponent(date);
  add(admin, 'GET', `/admin/manifest?date=${query}`, undefined, 400, 'INVALID_DATE');
  add(admin, 'POST', '/admin/deliveries/finalize-session', { date, session: 'morning' }, 400, 'INVALID_DATE');
  add(admin, 'GET', `/admin/analytics/skips?from=${query}&to=${query}`, undefined, 400, 'INVALID_ANALYTICS_INPUT');
  add(admin, 'POST', `/admin/analytics/skips/snapshots/${query}/morning/revisions`, { expected_version: 1, reason: 'x' }, 400, 'INVALID_ANALYTICS_INPUT');
  add(student, 'POST', '/student/subscriptions', { package_id: pack.id, start_date: date }, 400, 'VALIDATION_ERROR');
  add(admin, 'POST', `/admin/hitl/${draft.id}/approve`, {
    expected_version: 1, override_payload: { actions: [{ action: 'APPLY_SKIP', target_slots: [{ date, session: 'morning' }] }] },
  }, 400, 'VALIDATION_ERROR');
}
add(admin, 'GET', '/admin/manifest?date=2026-01-01&date=2026-01-02', undefined, 400, 'INVALID_DATE');
for (const session of [undefined, null, '', 'both', 'MORNING', ['morning']]) {
  add(admin, 'POST', '/admin/deliveries/finalize-session', { date: '2026-01-05', session }, 400, 'INVALID_SESSION');
}
for (const id of ['1', 'null', `${randomUUID()}x`, `${'0'.repeat(8)}-0000-0000-0000-00000000000g`]) {
  for (const [as, method, path] of [
    [admin, 'POST', `/admin/subscriptions/${id}/approve`], [admin, 'POST', `/admin/subscriptions/${id}/reject`],
    [admin, 'GET', `/admin/subscriptions/${id}/proof`], [student, 'GET', `/student/subscriptions/${id}/checkout`],
    [student, 'GET', `/student/subscriptions/${id}/proof`], [student, 'DELETE', `/student/subscriptions/${id}`],
  ]) add(as, method, path, undefined, 404, 'SUBSCRIPTION_NOT_FOUND');
}
for (const action of ['approve', 'reject']) add(admin, 'POST', `/admin/subscriptions/${randomUUID()}/${action}`, undefined, 404, 'SUBSCRIPTION_NOT_FOUND');
for (const body of [{ reason: 'x'.repeat(301) }, { reason: 5 }, { allow_reupload: 'maybe' }, { unknown: 1 }, []]) {
  add(admin, 'POST', `/admin/subscriptions/${sub.id}/reject`, body, 400, 'VALIDATION_ERROR');
}
add(admin, 'POST', '/admin/hitl/not-a-uuid/reject', {}, 400, 'INVALID_IDENTIFIER');
add(admin, 'POST', '/admin/hitl/%00/reject', {}, 400, 'INVALID_IDENTIFIER');
add(admin, 'POST', `/admin/hitl/${draft.id}/link-customer`, { full_name: 'A\0B', phone: '081234567890' }, 400, 'INVALID_IDENTIFIER');
add(admin, 'POST', `/admin/hitl/${randomUUID()}/approve`, { expected_version: 1, override_payload: { actions: [{ action: 'QUERY_ONLY' }] } }, 404, 'DRAFT_NOT_FOUND');
add(admin, 'POST', `/admin/hitl/${draft.id}/approve`, {
  expected_version: 1, override_payload: { actions: [{ action: 'QUERY_ONLY', note: 'nul \0 byte' }] },
}, 400, 'INVALID_IDENTIFIER');
for (const expected_version of [0, -1, 1.5, '1x', null, 2 ** 60]) {
  add(admin, 'POST', `/admin/hitl/${draft.id}/approve`, { expected_version, override_payload: { actions: [{ action: 'QUERY_ONLY' }] } }, 400, 'VALIDATION_ERROR');
}

test('malformed ids, dates and enum values get a clear 4xx on every meal and review route', async () => {
  const wrong = [];
  for (const { as, method, path, body, status, code } of cases) {
    const response = await call(method, api + path, { as, body });
    if (response.status !== status || response.json?.error?.code !== code) {
      wrong.push(`${method} ${path.slice(0, 90)} ${JSON.stringify(body)?.slice(0, 120)} -> ${response.status} ${response.json?.error?.code}, expected ${status} ${code}`);
    } else assertErrorEnvelope(response, status, code);
  }
  assert.deepEqual(wrong, []);
  const { rows } = await db.query('SELECT (SELECT status FROM catering_deliveries) AS meal, (SELECT status FROM hitl_drafts) AS draft, (SELECT count(*)::int FROM subscriptions) AS orders');
  assert.deepEqual(rows, [{ meal: 'SCHEDULED', draft: 'DRAFT_PENDING', orders: 1 }], 'a rejected request changed data');
});

test('the furthest valid dates are accepted instead of overflowing', async () => {
  for (const date of ['0001-01-01', '9999-12-31', '2028-02-29']) {
    const manifest = await call('GET', `${api}/admin/manifest?date=${date}`, { as: admin });
    assert.deepEqual([manifest.status, manifest.json], [200, {
      date,
      deliveries: [],
      scheduled_menus: { morning: null, afternoon: null },
      skip_cutoffs: { morning_time: '21:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 },
    }]);
    const skips = await call('GET', `${api}/admin/analytics/skips?from=${date}&to=${date}`, { as: admin });
    assert.deepEqual([skips.status, skips.json.coverage?.missing_dates], [200, [date]], skips.text);
  }
});
