import assert from 'node:assert/strict';
import test from 'node:test';
import { initialActions, newAction, quotaChange, resolveEscalation, reviewError } from '../src/lib/hitlActions.js';
import { applyMockReview, mockAdminData, mockDrafts } from '../src/data/mockAdminData.js';

const { deliveries, customers, packages } = mockAdminData;
const now = new Date('2026-12-19T09:16:00+07:00');
const [normal, urgent] = mockDrafts;
const alya = customers[0];
const nadia = customers[2];
const skip = newAction(normal.ai_action, alya, normal);
const diet = { ...newAction('UPDATE_DIETARY', alya), allergens: ['telur'] };

test('review starts from one suggestion, preserves dietary history and strips unrelated fields', () => {
  assert.deepEqual(skip, { action: 'APPLY_SKIP', target_slots: normal.target_slots });
  assert.deepEqual(newAction('UPDATE_DIETARY', nadia, diet).allergens, ['udang']);
  assert.equal(newAction('UPDATE_DIETARY', nadia, { dietary_notes: 'Senin skip' }).dietary_notes, '');
  assert.equal(newAction('RENEW_PACKAGE', alya, normal).package_id, '');
  assert.equal(newAction('DEGRADED_MANUAL', alya).action, '');
  assert.equal(newAction('APPLY_SKIP', alya).target_slots[0].date, '');
});

test('routine multi-action approval conserves meals and leaves source rows untouched', () => {
  const batch = [skip, diet];
  assert.equal(reviewError(batch, alya, packages, now), '');
  const { profile, rows } = applyMockReview(batch, alya, deliveries, packages);
  assert.equal(profile.remaining_quota, alya.remaining_quota);
  assert.deepEqual(profile.allergens, ['telur']);
  assert.equal(rows.length, deliveries.length + 1);
  const changed = rows.find(d => d.customer_id === alya.id && d.status === 'SKIPPED');
  assert.equal(deliveries.find(d => d.id === changed.id).status, 'SCHEDULED');
  const cancel = { ...skip, action: 'CANCEL_SKIP' };
  const undone = applyMockReview([cancel], profile, rows, packages);
  assert.equal(undone.rows.length, deliveries.length);
  assert.equal(undone.profile.remaining_quota, alya.remaining_quota);
});

test('escalation requires an explicit resolution and slot, then combines net compensation and skip', () => {
  const initial = newAction(urgent.ai_action, nadia, urgent);
  assert.equal(initial.target_slots, undefined);
  assert.match(reviewError([initial], nadia, packages, now), /menangani laporan/);
  const resolution = resolveEscalation('COMPENSATE_QUOTA');
  assert.match(reviewError([resolution], nadia, packages, now), /tanggal/);
  resolution.target_slots = [{ date: '2026-12-19', session: 'morning' }];
  resolution.compensation_quota = 2;
  const batch = [resolution, { ...skip, target_slots: [{ date: '2026-12-21', session: 'morning' }] }];
  assert.equal(reviewError(batch, nadia, packages, now), '');
  assert.equal(quotaChange(batch, packages), 1);
  const { profile, rows } = applyMockReview(batch, nadia, deliveries, packages);
  assert.equal(profile.remaining_quota, nadia.remaining_quota + 1);
  assert.equal(rows.filter(d => d.customer_id === nadia.id && d.status === 'CANCELLED').length, 1);
  assert.equal(reviewError([resolveEscalation('LOG_ESCALATION_ONLY')], null, packages, now), '');
});

test('expanded overlaps, expired requests and unavailable slots cannot partially apply', () => {
  const overlap = { action: 'CANCEL_SKIP', target_slots: [{ ...skip.target_slots[0], session: 'both' }] };
  assert.match(reviewError([skip, overlap], alya, packages, now), /dua kali/);
  const past = { ...skip, target_slots: [{ date: '2026-12-19', session: 'morning' }] };
  assert.match(reviewError([past], alya, packages, now), /lewat/);
  const snapshot = structuredClone(deliveries);
  assert.throws(() => applyMockReview([diet, overlap], alya, deliveries, packages), /tidak tersedia/);
  assert.deepEqual(deliveries, snapshot);
  assert.deepEqual(alya.allergens, []);
});

test('clear secondary changes are ready for one approval and retain existing profile values', () => {
  const batch = initialActions(normal, alya);
  assert.deepEqual(batch.map(a => a.action), ['APPLY_SKIP', 'UPDATE_DIETARY']);
  assert.equal(reviewError(batch, alya, packages, now), '');
  assert.equal(batch[1].dietary_notes, 'Tanpa bawang.');
  assert.deepEqual(batch[1].allergens, ['telur']);
  const [resolution, change] = initialActions(urgent, nadia);
  assert.equal(resolution.urgent_resolution, '');
  assert.deepEqual(change.allergens, ['udang']);
  assert.equal(change.dietary_notes, 'Pisahkan wadah saya.');
  const [only] = initialActions({ ...normal, ai_action: 'UPDATE_DIETARY' }, { ...nadia, dietary_notes: 'Tidak pedas.' });
  assert.deepEqual(only.allergens, ['udang', 'telur']);
  assert.equal(only.dietary_notes, 'Tidak pedas.\nTanpa bawang.');
});

test('uncertain or negated requests require manual review', () => {
  for (const dietary_notes of ['Saya tidak alergi udang', 'Senin skip ya, tanpa bawang', 'Mungkin alergi telur']) {
    const batch = initialActions({ ...normal, dietary_notes }, nadia);
    assert.deepEqual(batch[1].allergens, ['udang']);
    assert.match(reviewError(batch, nadia, packages, now), /Belum ada perubahan/);
  }
});

test('review offers only the linked schedule, with cutoff exceptions for incident handling', () => {
  const rows = deliveries.filter(d => d.customer_id === alya.id)
    .map(({ delivery_date: date, session, status }) => ({ date, session, status }));
  const check = action => reviewError([action], alya, packages, now, rows);
  assert.equal(check(skip), '');
  assert.match(check({ ...skip, action: 'CANCEL_SKIP' }), /tidak tersedia/);
  const undo = { action: 'CANCEL_SKIP', target_slots: [{ date: '2026-12-23', session: 'morning' }] };
  assert.equal(check(undo), '');
  assert.match(check({ ...undo, action: 'APPLY_SKIP' }), /tidak tersedia/);
  const today = [{ date: '2026-12-19', session: 'morning' }];
  assert.match(check({ ...skip, target_slots: today }), /tidak tersedia/);
  assert.equal(check({ ...resolveEscalation('CANCEL_PORTION_ONLY'), target_slots: today }), '');
  assert.match(check({ ...skip, target_slots: [] }), /Pilih porsi/);
  assert.match(reviewError([undo], alya, packages, now, []), /Tidak ada skip/);
});
