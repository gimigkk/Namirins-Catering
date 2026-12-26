import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { expirePastScheduled } from '../src/services/deliveries.js';
import {
  addDays, assertErrorEnvelope, createDatabase, deliveriesOf, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, startApp,
} from '../test-support/harness.js';

const TUE = '2027-03-09';
const WED = addDays(TUE, 1);
const THU = addDays(TUE, 2);
const FRI = addDays(TUE, 3);
const wib = (date, time) => new Date(`${date}T${time}+07:00`);
const { db } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const slots = (rows) => rows.map((row) => `${row.delivery_date} ${row.session}`);

test('approving an order never schedules a meal whose cutoff has already passed', async (t) => {
  const admin = await makeAdmin(db);
  const pack = await makePackage(db, { meals_included: 3 });
  t.mock.timers.enable({ apis: ['Date'], now: wib(TUE, '08:00') });
  const wedMorning = [`${WED} morning`, `${WED} afternoon`, `${THU} morning`];
  const wedAfternoon = [`${WED} afternoon`, `${THU} morning`, `${THU} afternoon`];
  const thuMorning = [`${THU} morning`, `${THU} afternoon`, `${FRI} morning`];
  for (const [label, now, expected] of [
    ['the last millisecond before 21:00', wib(TUE, '20:59:59.999'), wedMorning],
    ['exactly 21:00', wib(TUE, '21:00'), wedAfternoon],
    ['the last millisecond before midnight', wib(TUE, '23:59:59.999'), wedAfternoon],
    ['the last millisecond before noon', wib(WED, '11:59:59.999'), wedAfternoon],
    ['exactly 12:00', wib(WED, '12:00'), thuMorning],
    ['20:00 in the evening', wib(WED, '20:00'), thuMorning],
  ]) {
    await t.test(`approved at ${label} WIB`, async () => {
      t.mock.timers.setTime(now.getTime());
      const customer = await makeUser(db);
      const sub = await makeSubscription(db, { customer, pack, start_date: TUE });
      const response = await call('POST', `/api/v1/admin/subscriptions/${sub.id}/approve`, { as: admin });
      assert.equal(response.status, 200, response.text);
      const before = await deliveriesOf(db, { sub });
      assert.deepEqual(slots(before), expected, `schedule of an order approved at ${now.toISOString()}`);

      // The next midnight job must only consume meals the kitchen really had time to cook.
      await expirePastScheduled(db, expected[0].slice(0, 10));
      const lost = (await deliveriesOf(db, { sub })).filter((row) => row.status !== 'SCHEDULED');
      assert.deepEqual(slots(lost), [], 'midnight marked paid meals DELIVERED before they could be served');
    });
  }
});

test('a renewal approved in the evening continues after the existing schedule and honours a later start date', async (t) => {
  const admin = await makeAdmin(db);
  const pack = await makePackage(db, { meals_included: 2 });
  t.mock.timers.enable({ apis: ['Date'], now: wib(WED, '20:00') });
  for (const [label, existing, start_date, expected] of [
    ['continues after the last scheduled morning', [THU, 'morning'], WED, [`${THU} afternoon`, `${FRI} morning`]],
    ['continues after the last scheduled afternoon', [THU, 'afternoon'], WED, [`${FRI} morning`, `${FRI} afternoon`]],
    ['ignores an unserved meal of today that is past cutoff', [WED, 'afternoon'], WED, [`${THU} morning`, `${THU} afternoon`]],
    ['waits for the requested start date', null, '2027-03-14', ['2027-03-15 morning', '2027-03-15 afternoon']],
  ]) {
    const customer = await makeUser(db);
    if (existing) {
      const old = await makeSubscription(db, { customer, pack, status: 'ACTIVE', start_date: TUE });
      await makeDelivery(db, { sub: old, date: existing[0], session: existing[1] });
    }
    const sub = await makeSubscription(db, { customer, pack, start_date });
    const response = await call('POST', `/api/v1/admin/subscriptions/${sub.id}/approve`, { as: admin });
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(slots(await deliveriesOf(db, { sub })), expected, label);
  }
});

test('approval schedules the number of meals the student paid for, even if the package changed meanwhile', async () => {
  const [admin, student] = [await makeAdmin(db), await makeUser(db)];
  const pack = await makePackage(db, { meals_included: 6 });
  const order = await call('POST', '/api/v1/student/subscriptions', { as: student, body: { package_id: pack.id } });
  assert.equal(order.status, 201, order.text);
  await db.query('UPDATE packages SET meals_included = 4 WHERE id = $1', [pack.id]);
  const { id } = order.json.subscription;
  const approved = await call('POST', `/api/v1/admin/subscriptions/${id}/approve`, { as: admin });
  assert.equal(approved.status, 200, approved.text);
  assert.equal(approved.json.subscription.total_meals, 6);
  assert.equal((await deliveriesOf(db, { sub: { id } })).length, 6, 'scheduled meals differ from subscriptions.total_meals');
});

test('approve and reject answers show the start date as a calendar date, not shifted by the timezone', async () => {
  const [admin, customer] = [await makeAdmin(db), await makeUser(db)];
  const pack = await makePackage(db, { meals_included: 1 });
  for (const [action, body] of [['approve'], ['reject', { allow_reupload: true }], ['reject', { reason: 'Nominal kurang' }]]) {
    const sub = await makeSubscription(db, { customer, pack, start_date: '2099-01-05' });
    const { status, json, text } = await call('POST', `/api/v1/admin/subscriptions/${sub.id}/${action}`, { as: admin, body });
    assert.equal(status, 200, text);
    assert.equal(json.subscription.start_date, '2099-01-05', `${action} ${JSON.stringify(body)}`);
  }
});

test('a package without a usable schedule cannot be approved and leaves the order pending', async () => {
  const [admin, customer] = [await makeAdmin(db), await makeUser(db)];
  for (const broken of [{ delivery_days: [] }, { delivery_days: [0, 8] }, { sessions_allowed: [] }, { sessions_allowed: ['lunch'] }]) {
    const sub = await makeSubscription(db, { customer, pack: await makePackage(db, broken) });
    const response = await call('POST', `/api/v1/admin/subscriptions/${sub.id}/approve`, { as: admin });
    assertErrorEnvelope(response, 409, 'INVALID_PACKAGE_SCHEDULE');
    const { rows: [row] } = await db.query('SELECT status, approved_at FROM subscriptions WHERE id = $1', [sub.id]);
    assert.deepEqual(row, { status: 'PENDING_PAYMENT', approved_at: null }, `half-approved order for ${JSON.stringify(broken)}`);
  }
});
