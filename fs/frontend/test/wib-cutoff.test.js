import assert from 'node:assert/strict';
import test from 'node:test';
import { isBeforeCutoff, todayWib } from '../../backend/src/services/wib.js';
import { isSlotBeforeCutoff } from '../../backend/src/services/hitl.js';
import { isBeforeSkipCutoff } from '../src/student/skip-cutoff.mjs';
import {
  formatWibDateTime, formatWibHeaderDate, getCutoffStatus, getWibGreeting, isSlotPastCutoff, nowWibDayKey, nowWibMinutes, todayWibIso,
} from '../src/lib/wib.js';

const wib = (date, time) => new Date(`${date}T${time}+07:00`);

// A student abroad, a CI runner in UTC and a phone in Bogor must all see the kitchen's clock.
for (const zone of ['America/New_York', 'UTC', 'Asia/Jakarta', 'Pacific/Kiritimati']) {
  function inZone(name, run) {
    test(`${name} (browser in ${zone})`, (t) => {
      const original = process.env.TZ;
      t.after(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });
      process.env.TZ = zone;
      const local = new Date(2027, 0, 15, 12).toISOString();
      const expected = { 'America/New_York': 'T17:', UTC: 'T12:', 'Asia/Jakarta': 'T05:', 'Pacific/Kiritimati': 'T22:' }[zone];
      assert.ok(local.includes(expected), `TZ switch had no effect: local noon is ${local}`);
      run();
    });
  }

  inZone('skip buttons follow exactly the cutoff the server enforces', () => {
    // Year end, leap day and both US daylight-saving changes.
    for (const day of ['2026-12-31', '2027-01-01', '2028-02-29', '2027-03-14', '2027-11-07']) {
      for (const boundary of [wib(day, '00:00:00'), wib(day, '12:00:00'), wib(day, '07:00:00'), wib(day, '17:00:00')]) {
        for (const offset of [-60000, -1000, -1, 0, 1, 1000, 60000]) {
          const now = new Date(boundary.getTime() + offset);
          for (const session of ['morning', 'afternoon']) {
            const context = `${session} meal of ${day} at ${now.toISOString()}`;
            const server = isBeforeCutoff(session, day, now);
            assert.equal(isBeforeSkipCutoff(day, session, now), server, `student portal disagrees: ${context}`);
            assert.equal(!isSlotPastCutoff(day, session, now), server, `admin review disagrees: ${context}`);
            assert.equal(isSlotBeforeCutoff(day, session, now), server, `HITL approve disagrees: ${context}`);
          }
          assert.equal(todayWibIso(now), todayWib(now), `wrong kitchen day at ${now.toISOString()}`);
        }
      }
    }
  });

  inZone('the kitchen clock, weekday and greeting are in WIB', () => {
    const lastMinute = wib('2027-01-03', '23:59:59'); // Sunday
    const midnight = wib('2027-01-04', '00:00:00'); // Monday
    assert.deepEqual([todayWibIso(lastMinute), nowWibDayKey(lastMinute), nowWibMinutes(lastMinute)], ['2027-01-03', 'SUN', 1439]);
    assert.deepEqual([todayWibIso(midnight), nowWibDayKey(midnight), nowWibMinutes(midnight)], ['2027-01-04', 'MON', 0]);
    for (const [time, greeting] of [['00:00', 'Pagi'], ['10:59', 'Pagi'], ['11:00', 'Siang'], ['14:59', 'Siang'], ['15:00', 'Sore'], ['17:59', 'Sore'], ['18:00', 'Malam']]) {
      assert.equal(getWibGreeting(wib('2027-01-04', `${time}:00`)), greeting, time);
    }
    assert.equal(formatWibDateTime('2027-01-03T17:05:00.000Z'), '4 Jan, 00.05 WIB');
    assert.equal(formatWibHeaderDate(midnight), 'Senin, 4 Jan 2027, 00.00 WIB');
  });
}

test('the exact cutoff moment is already too late', () => {
  assert.equal(isBeforeSkipCutoff('2027-01-05', 'morning', wib('2027-01-04', '20:59:59.999')), true);
  assert.equal(isBeforeSkipCutoff('2027-01-05', 'morning', wib('2027-01-04', '21:00:00')), false);
  assert.equal(isBeforeSkipCutoff('2027-01-05', 'afternoon', wib('2027-01-05', '11:59:59.999')), true);
  assert.equal(isBeforeSkipCutoff('2027-01-05', 'afternoon', wib('2027-01-05', '12:00:00')), false);
  assert.equal(isBeforeSkipCutoff('2027-01-05', 'dinner', wib('2027-01-01', '00:00:00')), false, 'an unknown session is never skippable');
  assert.equal(isSlotPastCutoff('', 'morning'), false, 'a slot without a date is handled by the form, not as expired');
  // Custom skip_cutoffs override default cleanly
  const custom = { morning_time: '23:00', morning_day_offset: -1, afternoon_time: '14:00', afternoon_day_offset: 0 };
  assert.equal(isBeforeSkipCutoff('2027-01-05', 'morning', wib('2027-01-04', '22:30:00'), custom), true);
  assert.equal(isBeforeSkipCutoff('2027-01-05', 'morning', wib('2027-01-04', '23:00:00'), custom), false);
});

test('the dashboard says how long the afternoon session stays open', () => {
  for (const [time, closed, label] of [
    ['09:30:00', false, 'Sore tutup 2j 30m lagi'], ['10:00:00', false, 'Sore tutup 2 jam lagi'],
    ['11:59:30', false, 'Sore tutup 1 menit lagi'], ['12:00:00', true, 'Cut-off Sore (12:00 WIB) lewat'],
  ]) {
    const status = getCutoffStatus(wib('2027-01-04', time));
    assert.deepEqual([status.afternoonClosed, status.afternoonRemainingLabel, status.morningClosed], [closed, label, true], time);
  }
});

test('timestamps the server already formatted or cannot parse are shown as they are', () => {
  assert.equal(formatWibDateTime('4 Jan, 00.05 WIB'), '4 Jan, 00.05 WIB');
  assert.equal(formatWibDateTime('kemarin'), 'kemarin');
  assert.equal(formatWibDateTime(null), '');
});
