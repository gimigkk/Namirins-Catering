export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_SKIP_CUTOFFS = Object.freeze({
  morning_time: '21:00',
  morning_day_offset: -1,
  afternoon_time: '12:00',
  afternoon_day_offset: 0,
});

function toMinutesFromDayStart(timeStr, dayOffset) {
  const [hh, mm] = String(timeStr || '00:00').split(':').map(Number);
  return dayOffset * 1440 + hh * 60 + mm;
}

export function isValidSkipCutoffs(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  if (!TIME_PATTERN.test(raw.morning_time) || !TIME_PATTERN.test(raw.afternoon_time)) return false;
  if (raw.morning_day_offset !== -1 && raw.morning_day_offset !== 0) return false;
  if (raw.afternoon_day_offset !== -1 && raw.afternoon_day_offset !== 0) return false;
  return toMinutesFromDayStart(raw.morning_time, raw.morning_day_offset)
    < toMinutesFromDayStart(raw.afternoon_time, raw.afternoon_day_offset);
}

export function normalizeSkipCutoffs(raw) {
  if (raw && isValidSkipCutoffs(raw)) {
    return {
      morning_time: raw.morning_time,
      morning_day_offset: raw.morning_day_offset,
      afternoon_time: raw.afternoon_time,
      afternoon_day_offset: raw.afternoon_day_offset,
    };
  }
  return { ...DEFAULT_SKIP_CUTOFFS };
}

export function formatSkipCutoffLabel(cutoffs, session, { dot = false } = {}) {
  const cfg = normalizeSkipCutoffs(cutoffs);
  const rawTime = session === 'morning' ? cfg.morning_time : cfg.afternoon_time;
  const offset = session === 'morning' ? cfg.morning_day_offset : cfg.afternoon_day_offset;
  const displayTime = dot ? rawTime.replace(':', '.') : rawTime;
  return offset === -1 ? `${displayTime} WIB (H-1)` : `${displayTime} WIB`;
}

// The API validates eligibility again when a skip or cancellation is submitted.
export function isBeforeSkipCutoff(deliveryDate, session, now = new Date(), cutoffs = DEFAULT_SKIP_CUTOFFS) {
  if (session !== 'morning' && session !== 'afternoon') return false;
  if (typeof deliveryDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) return false;
  const cfg = normalizeSkipCutoffs(cutoffs);
  const timeStr = session === 'morning' ? cfg.morning_time : cfg.afternoon_time;
  const offset = session === 'morning' ? cfg.morning_day_offset : cfg.afternoon_day_offset;
  const deadlineMs = Date.parse(`${deliveryDate}T00:00:00+07:00`) + toMinutesFromDayStart(timeStr, offset) * 60 * 1000;
  return new Date(now).getTime() < deadlineMs;
}
