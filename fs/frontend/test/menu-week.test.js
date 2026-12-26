import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWeekDates, formatWeekRangeLabel, shiftIsoDays, startOfIsoWeek } from '../src/lib/menuWeek.js';
import { formatSkipCutoffLabel, isValidSkipCutoffs, normalizeSkipCutoffs } from '../src/student/skip-cutoff.mjs';

test('startOfIsoWeek resolves Monday across week boundaries including Sunday', () => {
  assert.equal(startOfIsoWeek('2026-12-27'), '2026-12-21'); // Sunday -> Monday
  assert.equal(startOfIsoWeek('2026-12-21'), '2026-12-21'); // Monday -> Monday
  assert.equal(startOfIsoWeek('2026-12-26'), '2026-12-21'); // Saturday -> Monday
});

test('buildWeekDates returns 7 Mon-Sun days and formatWeekRangeLabel handles month crosses', () => {
  const days = buildWeekDates('2026-12-28');
  assert.equal(days.length, 7);
  assert.equal(days[0].dayShort, 'Sen');
  assert.equal(days[6].dayShort, 'Min');
  assert.equal(days[6].date, '2027-01-03');
  assert.equal(formatWeekRangeLabel('2026-12-21'), '21–27 Des');
  assert.equal(formatWeekRangeLabel('2026-12-28'), '28 Des – 3 Jan');
  assert.equal(shiftIsoDays('2026-12-21', 7), '2026-12-28');
});

test('skip_cutoffs validation rejects inverted ordering and formats H-1 labels', () => {
  assert.equal(isValidSkipCutoffs({ morning_time: '21:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 }), true);
  assert.equal(isValidSkipCutoffs({ morning_time: '14:00', morning_day_offset: 0, afternoon_time: '12:00', afternoon_day_offset: 0 }), false);
  assert.equal(isValidSkipCutoffs({ morning_time: '25:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 }), false);
  assert.deepEqual(normalizeSkipCutoffs(null), {
    morning_time: '21:00',
    morning_day_offset: -1,
    afternoon_time: '12:00',
    afternoon_day_offset: 0,
  });
  assert.equal(formatSkipCutoffLabel({ morning_time: '21:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 }, 'morning', { dot: true }), '21.00 WIB (H-1)');
  assert.equal(formatSkipCutoffLabel({ morning_time: '21:00', morning_day_offset: -1, afternoon_time: '12:00', afternoon_day_offset: 0 }, 'afternoon'), '12:00 WIB');
});
