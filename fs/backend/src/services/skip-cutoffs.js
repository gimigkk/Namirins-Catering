export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_SKIP_CUTOFFS = Object.freeze({
  morning_time: '21:00',
  morning_day_offset: -1,
  afternoon_time: '12:00',
  afternoon_day_offset: 0,
});

function toMinutesFromDayStart(timeStr, dayOffset) {
  const [hh, mm] = timeStr.split(':').map(Number);
  return dayOffset * 24 * 60 + hh * 60 + mm;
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
  const candidate = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  if (candidate && isValidSkipCutoffs(candidate)) {
    return {
      morning_time: candidate.morning_time,
      morning_day_offset: candidate.morning_day_offset,
      afternoon_time: candidate.afternoon_time,
      afternoon_day_offset: candidate.afternoon_day_offset,
    };
  }
  return { ...DEFAULT_SKIP_CUTOFFS };
}

export function cutoffTimestampMs(deliveryDate, session, cutoffs = DEFAULT_SKIP_CUTOFFS) {
  const cfg = normalizeSkipCutoffs(cutoffs);
  const timeStr = session === 'morning' ? cfg.morning_time : session === 'afternoon' ? cfg.afternoon_time : null;
  if (timeStr === null) return null;
  const offset = session === 'morning' ? cfg.morning_day_offset : cfg.afternoon_day_offset;
  return Date.parse(`${deliveryDate}T00:00:00+07:00`) + toMinutesFromDayStart(timeStr, offset) * 60 * 1000;
}

export function formatCutoffLabel(cutoffs, session) {
  const cfg = normalizeSkipCutoffs(cutoffs);
  const timeStr = session === 'morning' ? cfg.morning_time : cfg.afternoon_time;
  const offset = session === 'morning' ? cfg.morning_day_offset : cfg.afternoon_day_offset;
  return offset === -1 ? `${timeStr} WIB (H-1)` : `${timeStr} WIB`;
}

export function parseCutoffConfigRow(value) {
  if (typeof value === 'string') {
    try {
      return normalizeSkipCutoffs(JSON.parse(value));
    } catch {
      return { ...DEFAULT_SKIP_CUTOFFS };
    }
  }
  return normalizeSkipCutoffs(value);
}

export async function loadSkipCutoffs(db) {
  try {
    const { rows } = await db.query("SELECT value FROM app_config WHERE key = 'skip_cutoffs'");
    return parseCutoffConfigRow(rows[0]?.value);
  } catch {
    return { ...DEFAULT_SKIP_CUTOFFS };
  }
}
