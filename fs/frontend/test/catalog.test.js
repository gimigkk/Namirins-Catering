import test from 'node:test';
import assert from 'node:assert/strict';
import { featuredFirst, selectedFirst, deliveryDays } from '../src/lib/catalog.js';

const packs = [['morning'], ['morning'], ['afternoon'], ['morning', 'afternoon'], ['afternoon', 'morning']]
  .map((sessions_allowed, i) => ({ code: 'TEST_' + i, sessions_allowed }));

test('featured catalog keeps all offers, prioritizing different sessions without mutating the API response', () => {
  assert.deepEqual(featuredFirst(packs), [packs[0], packs[2], packs[3], packs[1], packs[4]]);
  assert.equal(packs[1].code, 'TEST_1');
  assert.deepEqual(featuredFirst([]), []);
});

test('the package from the landing page appears first and only once', () => {
  assert.deepEqual(selectedFirst(packs, 'test_4'), [packs[4], ...packs.slice(0, 4)]);
  assert.equal(selectedFirst(packs, 'retired'), packs);
  assert.equal(selectedFirst(packs, null), packs);
});

test('delivery schedule labels follow API data', () => {
  assert.equal(deliveryDays([6, 4, 5]), 'Kamis–Sabtu');
  assert.equal(deliveryDays([1, 3, 7]), 'Senin, Rabu, Minggu');
  assert.equal(deliveryDays([]), 'Hari pengantaran belum tersedia');
});
