import assert from 'node:assert/strict';
import test from 'node:test';
import { DAYS, buildWeeklySegments } from '../src/lib/botSchedule.js';

const rule = (days, start, end, enabled = true) => ({ days, start, end, enabled });
const week = (active) => Object.fromEntries(DAYS.map(({ key }) => [key, active[key] ?? []]));
const at = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

// Same rule as fs-api (routes/internal.js) and ae-api (agent_bot.py): after midnight a shift still belongs to the day it started.
for (const [name, rules, active] of [
  ['a daytime rule covers only its own days', [rule(['MON', 'WED'], '08:00', '12:00')], { MON: [[480, 720]], WED: [[480, 720]] }],
  ['a Friday night shift continues into Saturday morning', [rule(['FRI'], '21:00', '08:00')], { FRI: [[at('21:00'), 1440]], SAT: [[0, at('08:00')]] }],
  ['a Sunday night shift continues into Monday morning', [rule(['SUN'], '22:30', '05:00')], { SUN: [[at('22:30'), 1440]], MON: [[0, at('05:00')]] }],
  ['a shift ending at midnight does not touch the next day', [rule(['TUE'], '18:00', '00:00')], { TUE: [[at('18:00'), 1440]] }],
  ['equal start and end means the whole day', [rule(['THU'], '07:00', '07:00')], { THU: [[0, 1440]] }],
  ['overlapping and touching rules are drawn as one block', [rule(['MON'], '08:00', '12:00'), rule(['MON'], '10:00', '14:00'), rule(['MON'], '14:00', '15:00')], { MON: [[480, 900]] }],
  ['a disabled rule is not drawn', [rule(['MON'], '08:00', '12:00', false)], {}],
]) {
  test(`weekly bot timeline: ${name}`, () => assert.deepEqual(buildWeeklySegments(rules), week(active)));
}

test('weekly bot timeline: a nightly shift is active on both ends of every day', () => {
  const segments = buildWeeklySegments([rule(DAYS.map(({ key }) => key), '21:00', '08:00')]);
  for (const { key } of DAYS) assert.deepEqual(segments[key], [[0, 480], [1260, 1440]], key);
});
