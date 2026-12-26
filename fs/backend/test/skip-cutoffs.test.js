import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SKIP_CUTOFFS,
  cutoffTimestampMs,
  formatCutoffLabel,
  isValidSkipCutoffs,
  normalizeSkipCutoffs,
  parseCutoffConfigRow,
} from '../src/services/skip-cutoffs.js';
import { isBeforeCutoff } from '../src/services/wib.js';

test('default skip cutoffs enforce 21:00 WIB (H-1) morning and 12:00 WIB afternoon', () => {
  assert.deepEqual(DEFAULT_SKIP_CUTOFFS, {
    morning_time: '21:00',
    morning_day_offset: -1,
    afternoon_time: '12:00',
    afternoon_day_offset: 0,
  });
  assert.equal(formatCutoffLabel(DEFAULT_SKIP_CUTOFFS, 'morning'), '21:00 WIB (H-1)');
  assert.equal(formatCutoffLabel(DEFAULT_SKIP_CUTOFFS, 'afternoon'), '12:00 WIB');
  assert.equal(cutoffTimestampMs('2026-12-29', 'dinner'), null);
  assert.equal(isBeforeCutoff('morning', '2026-12-29', '2026-12-28T20:59:59+07:00'), true);
  assert.equal(isBeforeCutoff('morning', '2026-12-29', '2026-12-28T21:00:00+07:00'), false);
});

test('skip cutoffs reject invalid formats and inverted morning/afternoon ordering', () => {
  assert.equal(isValidSkipCutoffs(null), false);
  assert.equal(isValidSkipCutoffs({ morning_time: '24:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 }), false);
  assert.equal(isValidSkipCutoffs({ morning_time: '12:00', morning_day_offset: 0, afternoon_time: '12:00', afternoon_day_offset: 0 }), false);
  assert.equal(isValidSkipCutoffs({ morning_time: '21:00', morning_day_offset: 1, afternoon_time: '12:00', afternoon_day_offset: 0 }), false);
  assert.deepEqual(normalizeSkipCutoffs({ morning_time: 'invalid' }), DEFAULT_SKIP_CUTOFFS);
  assert.deepEqual(parseCutoffConfigRow('bad-json'), DEFAULT_SKIP_CUTOFFS);
  const custom = { morning_time: '23:00', morning_day_offset: -1, afternoon_time: '13:30', afternoon_day_offset: 0 };
  assert.deepEqual(parseCutoffConfigRow(JSON.stringify(custom)), custom);
  assert.equal(isBeforeCutoff('morning', '2026-12-29', '2026-12-28T22:30:00+07:00', custom), true);
  assert.equal(isBeforeCutoff('morning', '2026-12-29', '2026-12-28T23:00:00+07:00', custom), false);
});
