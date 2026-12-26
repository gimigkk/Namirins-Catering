import assert from 'node:assert/strict';
import test from 'node:test';
import { deliveryDays, packagePhoto } from '../src/lib/catalog.js';
import { eligibleMeals, expandedSlots, initialActions, newAction, quotaChange, resolveEscalation, reviewError } from '../src/lib/hitlActions.js';
import { computeStatsFromDeliveries } from '../src/lib/manifestStats.js';

const customer = { allergens: ['udang'], dietary_notes: 'Tidak pedas.' };
const packages = [{ id: 'p1', meals_included: 20 }];
const day = '2027-01-05';
const at = (time) => new Date(`${day}T${time}+07:00`);
const skip = (...slots) => ({ action: 'APPLY_SKIP', target_slots: slots.map(([date, session]) => ({ date, session })) });
const diet = (patch) => ({ ...newAction('UPDATE_DIETARY', customer), ...patch });
const schedule = [
  { date: day, session: 'morning', status: 'SCHEDULED' }, { date: day, session: 'afternoon', status: 'SCHEDULED' },
  { date: '2027-01-06', session: 'morning', status: 'SKIPPED' }, { date: '2027-01-06', session: 'afternoon', status: 'SCHEDULED' },
];

for (const [name, actions, who, pattern, now = at('09:00:00'), rows] of [
  ['an undecided draft', [{ action: '' }], customer, /Pilih tindakan/],
  ['a data change without a linked customer', [skip([day, 'afternoon'])], null, /Tautkan pelanggan/],
  ['a question without a linked customer', [{ action: 'QUERY_ONLY' }], null, /^$/],
  ['a renewal without a package', [{ action: 'RENEW_PACKAGE', package_id: '' }], customer, /Pilih paket aktif/],
  ['a renewal of a retired package', [{ action: 'RENEW_PACKAGE', package_id: 'old' }], customer, /Pilih paket aktif/],
  ['an unchanged dietary profile', [diet({})], customer, /Belum ada perubahan/],
  ['a dietary note over the server limit', [diet({ dietary_notes: 'x'.repeat(2001) })], customer, /panjang catatan/],
  ['a dietary note at the server limit', [diet({ dietary_notes: 'x'.repeat(2000) })], customer, /^$/],
  ['more allergens than the server accepts', [diet({ allergens: Array.from({ length: 51 }, (_, i) => `a${i}`) })], customer, /jumlah alergi/],
  ['a slot without a session', [skip([day, ''])], customer, /Pilih tanggal dan sesi/],
  ['both meals of a day whose morning cutoff has passed', [skip([day, 'both'])], customer, /Batas waktu skip/],
  ['the afternoon meal one second before noon', [skip([day, 'afternoon'])], customer, /^$/, at('11:59:59')],
  ['the afternoon meal at noon', [skip([day, 'afternoon'])], customer, /Batas waktu skip/, at('12:00:00')],
  ['a skip of an already skipped meal', [skip(['2027-01-06', 'morning'])], customer, /tidak tersedia/, at('09:00:00'), schedule],
  ['a skip when nothing is scheduled', [skip([day, 'afternoon'])], customer, /Tidak ada pengiriman/, at('09:00:00'), []],
]) {
  test(`admin review verdict: ${name}`, () => assert.match(reviewError(actions, who, packages, now, rows), pattern));
}

test('an incident can target a meal after the cutoff, a routine skip cannot', () => {
  const pick = (action) => eligibleMeals(action, schedule, at('13:00:00')).map((s) => s.date.slice(-2) + s.session[0]);
  assert.deepEqual(pick('ESCALATE_OWNER'), ['05m', '05a', '06a']);
  assert.deepEqual(pick('APPLY_SKIP'), ['06a']);
  assert.deepEqual(pick('CANCEL_SKIP'), ['06m']);
});

test('the quota preview adds up compensation and renewal, and a skip never costs a meal', () => {
  const compensated = { ...resolveEscalation('COMPENSATE_QUOTA'), compensation_quota: 3 };
  assert.equal(quotaChange([compensated], packages), 2);
  assert.equal(quotaChange([resolveEscalation('CANCEL_PORTION_ONLY')], packages), -1);
  assert.equal(quotaChange([resolveEscalation('LOG_ESCALATION_ONLY')], packages), 0);
  assert.equal(quotaChange([{ action: 'RENEW_PACKAGE', package_id: 'p1' }, skip([day, 'both'])], packages), 20);
});

test('choosing both sessions means two separate portions', () => {
  assert.deepEqual(expandedSlots(skip([day, 'both'], ['2027-01-06', 'morning'])), [
    { date: day, session: 'morning' }, { date: day, session: 'afternoon' }, { date: '2027-01-06', session: 'morning' },
  ]);
  assert.deepEqual(expandedSlots({ action: 'QUERY_ONLY' }), []);
});

test('an expired or degraded suggestion never arrives preselected', () => {
  for (const ai_action of ['CUTOFF_REJECTED', 'DEGRADED_MANUAL', 'NEEDS_REVIEW_CLARIFY']) {
    assert.deepEqual(initialActions({ ai_action, target_slots: [{ date: day, session: 'morning' }] }, customer), [{ action: '' }], ai_action);
  }
});

test('an allergy already on file adds no second action to a skip', () => {
  const draft = { ai_action: 'APPLY_SKIP', target_slots: [{ date: day, session: 'afternoon' }], dietary_notes: 'Saya alergi udang', allergens: ['udang'] };
  assert.deepEqual(initialActions(draft, customer).map((a) => a.action), ['APPLY_SKIP']);
});

test('kitchen totals ignore unknown sessions and group rows without a building', () => {
  const row = { status: 'SCHEDULED', session: 'morning', delivery_date: day };
  assert.deepEqual(computeStatsFromDeliveries([
    { ...row, dorm_cluster: ' Kost ' }, { ...row, dorm_cluster: 'Kost' }, { ...row, dorm_cluster: null }, { ...row, dorm_cluster: '  ' },
    { ...row, session: 'dinner', dorm_cluster: 'Kost' },
  ], day), {
    morning: 4, afternoon: 0, skipsApproved: 0,
    buildings: [{ name: 'Kost', morning: 2, afternoon: 0 }, { name: 'Tanpa gedung', morning: 2, afternoon: 0 }],
  });
  assert.deepEqual(computeStatsFromDeliveries([], day), { morning: 0, afternoon: 0, skipsApproved: 0, buildings: [] });
});

test('every kind of package has its own photo and readable delivery days', () => {
  const pack = (sessions_allowed, meals_included) => ({ sessions_allowed, meals_included });
  assert.deepEqual(
    [pack(['morning', 'afternoon'], 40), pack(['morning', 'afternoon'], 20), pack(['morning'], 20), pack(['afternoon'], 20)].map(packagePhoto),
    ['hero-cutout-1', 'hero-cutout-3', 'hero-cutout-4', 'hero-cutout-2'],
  );
  assert.equal(deliveryDays([1, 2]), 'Senin, Selasa');
  assert.equal(deliveryDays(undefined), 'Hari pengantaran belum tersedia');
});
