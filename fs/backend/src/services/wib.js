const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function todayWib(now = new Date()) {
  return calendar.format(new Date(now));
}

/** A real YYYY-MM-DD day that PostgreSQL accepts too: its calendar has no year 0. */
export function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

import { DEFAULT_SKIP_CUTOFFS, cutoffTimestampMs } from './skip-cutoffs.js';

export function isBeforeCutoff(session, deliveryDate, now = new Date(), cutoffs = DEFAULT_SKIP_CUTOFFS) {
  const date = typeof deliveryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)
    ? deliveryDate : todayWib(deliveryDate);
  const cutoffMs = cutoffTimestampMs(date, session, cutoffs);
  return cutoffMs !== null && new Date(now).getTime() < cutoffMs;
}
