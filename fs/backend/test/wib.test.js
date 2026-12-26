import assert from 'node:assert/strict';
import test, { after, mock } from 'node:test';
import { appendMeals } from '../src/services/deliveries.js';
import { isSlotBeforeCutoff, normalizeTargetSlots, todayWibDate, wibParts } from '../src/services/hitl.js';
import { isBeforeCutoff, isCalendarDate, todayWib } from '../src/services/wib.js';
import { createDatabase, makeAdmin, makePackage, makeSubscription, makeUser, startApp } from '../test-support/harness.js';

const HOUR = 3_600_000;
const SESSIONS = ['morning', 'afternoon'];
// Independent oracle: plain integer arithmetic on days since 1970-01-01 (a Thursday), no time zone or weekday API.
const dayNumber = (date) => Date.UTC(...date.split('-').map((part, i) => Number(part) - (i === 1 ? 1 : 0))) / (24 * HOUR);
const dateOf = (number) => new Date(number * 24 * HOUR).toISOString().slice(0, 10);
const isoWeekday = (number) => ((number + 3) % 7) + 1;
const deadline = (date, session) => dayNumber(date) * 24 * HOUR - 7 * HOUR + (session === 'afternoon' ? 12 * HOUR : -3 * HOUR);
/** The instant written with another UTC offset, e.g. the same moment seen from Makassar or New York. */
const written = (epoch, offset) => {
  const local = new Date(epoch + offset * HOUR).toISOString().slice(0, 23);
  return offset === 0 ? `${local}+00:00` : `${local}${offset < 0 ? '-' : '+'}${String(Math.abs(offset)).padStart(2, '0')}:00`;
};

const SPECIAL_DAYS = ['2026-12-31', '2027-01-01', '2027-01-31', '2027-02-28', '2027-03-01', '2028-02-28', '2028-02-29', '2028-03-01'];

test('a meal closes exactly at 21:00 (H-1) or 12:00 WIB, also at month end, new year and leap day', () => {
  for (const date of SPECIAL_DAYS) {
    const yesterday = dateOf(dayNumber(date) - 1);
    for (const [wall, today, morningOpen, afternoonOpen] of [
      [`${yesterday}T20:59:59.999+07:00`, yesterday, true, true],
      [`${yesterday}T21:00:00.000+07:00`, yesterday, false, true],
      [`${date}T00:00:00.000+07:00`, date, false, true],
      [`${date}T11:59:59.999+07:00`, date, false, true],
      [`${date}T12:00:00.000+07:00`, date, false, false],
      [`${date}T23:59:59.999+07:00`, date, false, false],
    ]) {
      const epoch = Date.parse(wall);
      const spellings = [new Date(epoch).toISOString(), ...[8, -5, 0, 7].map((offset) => written(epoch, offset))];
      for (const text of spellings) {
        assert.equal(todayWib(text), today, `calendar day of ${text}`);
        assert.deepEqual(SESSIONS.map((session) => isBeforeCutoff(session, date, text)), [morningOpen, afternoonOpen], `${date} at ${text}`);
        assert.deepEqual(SESSIONS.map((session) => isSlotBeforeCutoff(date, session, new Date(text))), [morningOpen, afternoonOpen], `HITL: ${date} at ${text}`);
      }
    }
  }
});

test('the student portal and the HITL review apply one identical cutoff rule', () => {
  let compared = 0;
  for (const date of SPECIAL_DAYS) {
    const midnight = deadline(date, 'morning');
    const instants = [];
    for (let at = midnight - 26 * HOUR; at <= midnight + 26 * HOUR; at += 7 * 60_000 + 13) instants.push(at);
    for (const edge of [midnight, midnight + 12 * HOUR, midnight + 24 * HOUR]) instants.push(edge - 60_000, edge - 1, edge, edge + 1, edge + 60_000);
    for (const epoch of instants) {
      const now = new Date(epoch);
      assert.equal(todayWib(now), todayWibDate(now), `calendar day at ${now.toISOString()}`);
      for (const session of SESSIONS) {
        const expected = epoch < deadline(date, session);
        assert.equal(isBeforeCutoff(session, date, now), expected, `portal: ${date} ${session} at ${now.toISOString()}`);
        assert.equal(isSlotBeforeCutoff(date, session, now), expected, `HITL: ${date} ${session} at ${now.toISOString()}`);
        compared += 1;
      }
    }
  }
  assert.ok(compared > 7000, `only ${compared} points compared`);
});

test('unknown sessions and impossible dates are never open for changes', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  for (const session of [undefined, null, '', 'lunch', 'MORNING', 'both']) {
    assert.equal(isBeforeCutoff(session, '2027-01-01', now), false, `portal session ${session}`);
    assert.equal(isSlotBeforeCutoff('2027-01-01', session, now), false, `HITL session ${session}`);
  }
  for (const date of ['0000-01-01', '2027-02-29', '2027-04-31', '2027-00-10', '2027-1-1', '27-01-01', ' 2027-01-01', '2027-01-01\n', '', null, undefined, 20270101, ['2027-01-01']]) {
    assert.equal(isCalendarDate(date), false, `${JSON.stringify(date)} accepted as a date`);
    if (typeof date === 'string') assert.equal(isSlotBeforeCutoff(date, 'morning', now), false, `HITL date ${JSON.stringify(date)}`);
  }
  for (const date of ['0001-01-01', '2028-02-29', '2000-02-29', '9999-12-31']) assert.equal(isCalendarDate(date), true, date);
  assert.equal(isCalendarDate('2100-02-29'), false, '2100 is not a leap year');
  assert.equal(isBeforeCutoff('morning', new Date('2026-12-31T17:00:00Z'), new Date('2026-12-31T13:59:59Z')), true, 'a Date is read as its WIB day');
  assert.deepEqual(wibParts(new Date('2026-12-31T17:05:00Z')), { date: '2027-01-01', hour: 0, minute: 5, minutes: 5 });
});

test('requested slots are expanded, cleaned and deduplicated', () => {
  const slot = (date, session) => ({ date, session });
  for (const [input, expected] of [
    [undefined, []], ['2027-01-01', []], [[null, 1, 'x', {}, slot('2027-02-30', 'morning'), slot('2027-01-01', 'lunch'), slot('2027-01-01')], []],
    [[slot(' 2027-01-01 ', ' BOTH ')], [slot('2027-01-01', 'morning'), slot('2027-01-01', 'afternoon')]],
    [[slot('2027-01-01', 'afternoon'), slot('2027-01-01', 'both'), slot('2027-01-01', 'afternoon')], [slot('2027-01-01', 'afternoon'), slot('2027-01-01', 'morning')]],
  ]) assert.deepEqual(normalizeTargetSlots(input), expected, JSON.stringify(input));
});

/** The next `count` slots after half-day number `anchor` (2 * day + session index). */
function expectedSlots(anchor, days, sessions, count) {
  const result = [];
  for (let n = anchor + 1; result.length < count; n += 1) {
    if (days.includes(isoWeekday(n >> 1)) && sessions.includes(SESSIONS[n % 2])) result.push(`${dateOf(n >> 1)} ${SESSIONS[n % 2]}`);
  }
  return result;
}
const COMBINATIONS = Array.from({ length: 127 }, (_, i) => [1, 2, 3, 4, 5, 6, 7].filter((day) => (i + 1) & (1 << (day - 1))))
  .flatMap((days) => [['morning'], ['afternoon'], ['afternoon', 'morning']].map((sessions) => ({ days, sessions })));

test('replacement meals land on the next allowed day and session for every package schedule', async (t) => {
  assert.equal(COMBINATIONS.length, 381);
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T15:00:00Z') });
  after(() => mock.timers.reset());
  const { db } = await createDatabase(t);
  const { call } = await startApp(t, { db });
  const customer = await makeUser(db);
  const pack = await makePackage(db);
  const sub = await makeSubscription(db, { customer, pack, status: 'ACTIVE' });

  await t.test('portal skips over the first weekend of the year', async () => {
    const client = await db.connect();
    try {
      for (const { days, sessions } of COMBINATIONS) {
        for (const [date, session] of [['2027-01-02', 'morning'], ['2027-01-02', 'afternoon']]) { // Saturday
          await client.query('BEGIN');
          await appendMeals(client, {
            subscriptionId: sub.id, customerId: customer.id, packageRow: { delivery_days: days, sessions_allowed: sessions },
            startDate: date, afterSession: session, source: 'WEB_PORTAL', count: 5,
          });
          const { rows } = await client.query("SELECT delivery_date::text || ' ' || session AS slot FROM catering_deliveries ORDER BY delivery_date, session DESC");
          await client.query('ROLLBACK');
          assert.deepEqual(rows.map((row) => row.slot), expectedSlots(2 * dayNumber(date) + SESSIONS.indexOf(session), days, sessions, 5),
            `after Saturday ${session}, days ${days}, sessions ${sessions}`);
        }
      }
    } finally {
      client.release();
    }
  });

  await t.test('HITL renewals continue after a Saturday meal in the same order', async () => {
    const admin = await makeAdmin(db);
    const { rows } = await db.query(`
      WITH input AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(n int, days smallint[], sessions text[])),
      people AS (INSERT INTO users (role, phone, full_name, password_hash) SELECT 'STUDENT', '629' || lpad(n::text, 9, '0'), 'Synthetic', 'x' FROM input RETURNING id, phone),
      packs AS (INSERT INTO packages (code, name, tier, meals_included, price_idr, delivery_days, sessions_allowed)
        SELECT 'GRID_' || n, 'Grid', 'hemat', 5, 1, days, sessions FROM input RETURNING id, code),
      old AS (INSERT INTO subscriptions (customer_id, package_id, status, total_meals, start_date) SELECT id, $2, 'ACTIVE', 1, '2027-01-01' FROM people RETURNING id, customer_id),
      meals AS (INSERT INTO catering_deliveries (subscription_id, customer_id, delivery_date, session) SELECT id, customer_id, '2027-01-02', 'morning' FROM old),
      drafts AS (INSERT INTO hitl_drafts (chat_key, wa_chat_id, customer_id, status, last_turn_id, ai_action)
        SELECT phone, phone || '@c.us', id, 'DRAFT_PENDING', 1, 'RENEW_PACKAGE' FROM people RETURNING id, chat_key, customer_id)
      SELECT n, drafts.id AS draft, drafts.customer_id AS customer, packs.id AS package FROM input
        JOIN packs ON code = 'GRID_' || n JOIN drafts ON chat_key = '629' || lpad(n::text, 9, '0') ORDER BY n`,
    [JSON.stringify(COMBINATIONS.map(({ days, sessions }, n) => ({ n, days, sessions }))), pack.id]);
    const queue = [...rows];
    const worker = async () => {
      for (let row = queue.pop(); row; row = queue.pop()) {
        const response = await call('POST', `/api/v1/admin/hitl/${row.draft}/approve`, {
          as: admin, body: { expected_version: 1, override_payload: { actions: [{ action: 'RENEW_PACKAGE', package_id: row.package }] } },
        });
        assert.equal(response.status, 200, response.text);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const { rows: meals } = await db.query(`SELECT customer_id, array_agg(delivery_date::text || ' ' || session ORDER BY delivery_date, session DESC) AS slots
      FROM catering_deliveries WHERE source = 'HITL_WA' GROUP BY customer_id`);
    const byCustomer = new Map(meals.map((row) => [row.customer_id, row.slots]));
    COMBINATIONS.forEach(({ days, sessions }, n) => {
      assert.deepEqual(byCustomer.get(rows[n].customer), expectedSlots(2 * dayNumber('2027-01-02'), days, sessions, 5), `days ${days}, sessions ${sessions}`);
    });
  });
});
