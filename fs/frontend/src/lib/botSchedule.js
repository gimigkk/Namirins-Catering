export const DAYS = [
  { key: 'MON', label: 'Sen' },
  { key: 'TUE', label: 'Sel' },
  { key: 'WED', label: 'Rab' },
  { key: 'THU', label: 'Kam' },
  { key: 'FRI', label: 'Jum' },
  { key: 'SAT', label: 'Sab' },
  { key: 'SUN', label: 'Min' },
];
const DAY_KEYS = DAYS.map(({ key }) => key);

function parseMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

// Active [startMin, endMin] blocks per day. An overnight shift belongs to the day it starts, as in fs-api and ae-api.
export function buildWeeklySegments(rules) {
  const byDay = Object.fromEntries(DAY_KEYS.map((key) => [key, []]));
  for (const rule of rules.filter((r) => r.enabled)) {
    const start = parseMinutes(rule.start);
    const end = parseMinutes(rule.end);
    for (const key of rule.days.filter((day) => byDay[day])) {
      if (start < end) byDay[key].push([start, end]);
      else if (start === end) byDay[key].push([0, 1440]);
      else {
        byDay[key].push([start, 1440]);
        if (end > 0) byDay[DAY_KEYS[(DAY_KEYS.indexOf(key) + 1) % 7]].push([0, end]);
      }
    }
  }
  for (const key of DAY_KEYS) {
    const merged = [];
    for (const [start, end] of byDay[key].sort((a, b) => a[0] - b[0])) {
      const last = merged.at(-1);
      if (last && start <= last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    byDay[key] = merged;
  }
  return byDay;
}
