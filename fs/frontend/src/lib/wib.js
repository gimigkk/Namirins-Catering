export const PREVIEW_TODAY_ISO = '2026-12-19';

export const DORM_BUILDINGS = [
  'A1',
  'A2',
  'A3',
  'A4',
  'A5',
  'C1',
  'C3',
  'SylvaEdu 1',
  'SylvaEdu 2',
];

const WIB_TZ = 'Asia/Jakarta';

function getWibParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: WIB_TZ,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const map = {};
  parts.forEach((p) => {
    if (p.type !== 'literal') map[p.type] = p.value;
  });
  return map;
}

export function todayWibIso(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: WIB_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function nowWibTime(now = new Date()) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now);
}

export function nowWibMinutes(now = new Date()) {
  const { hour, minute } = getWibParts(now);
  return Number(hour || 0) * 60 + Number(minute || 0);
}

export function nowWibDayKey(now = new Date()) {
  const { weekday } = getWibParts(now);
  const map = {
    Sun: 'SUN',
    Mon: 'MON',
    Tue: 'TUE',
    Wed: 'WED',
    Thu: 'THU',
    Fri: 'FRI',
    Sat: 'SAT',
  };
  return map[weekday] || 'MON';
}

export function getWibGreeting(now = new Date()) {
  const { hour } = getWibParts(now);
  const h = Number(hour || 0);
  if (h < 11) return 'Pagi';
  if (h < 15) return 'Siang';
  if (h < 18) return 'Sore';
  return 'Malam';
}

export function formatWibHeaderDate(now = new Date()) {
  const datePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(now);
  return `${datePart}, ${nowWibTime(now)} WIB`;
}

export function formatWibDateTime(raw) {
  if (!raw) return '';
  if (typeof raw === 'string' && raw.endsWith('WIB')) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return String(raw);
  const datePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TZ,
    day: 'numeric',
    month: 'short',
  }).format(parsed);
  const timePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(parsed);
  return `${datePart}, ${timePart} WIB`;
}

function formatRemainingMinutes(diffMin) {
  if (diffMin <= 0) return 'Sudah lewat';
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h > 0 && m > 0) return `${h}j ${m}m lagi`;
  if (h > 0) return `${h} jam lagi`;
  return `${m} menit lagi`;
}

import {
  DEFAULT_SKIP_CUTOFFS,
  formatSkipCutoffLabel,
  isBeforeSkipCutoff,
  normalizeSkipCutoffs,
} from '../student/skip-cutoff.mjs';

function cutoffOffsetMin(cutoffs, session) {
  const cfg = normalizeSkipCutoffs(cutoffs);
  const raw = session === 'morning' ? cfg.morning_time : cfg.afternoon_time;
  const offset = session === 'morning' ? cfg.morning_day_offset : cfg.afternoon_day_offset;
  const [hh, mm] = raw.split(':').map(Number);
  return offset * 1440 + hh * 60 + mm;
}

export function getCutoffStatus(now = new Date(), cutoffs = DEFAULT_SKIP_CUTOFFS) {
  const mins = nowWibMinutes(now);
  const morningMin = cutoffOffsetMin(cutoffs, 'morning');
  const afternoonMin = cutoffOffsetMin(cutoffs, 'afternoon');
  const morningClosed = mins >= morningMin;
  const afternoonClosed = mins >= afternoonMin;
  const morningLabel = formatSkipCutoffLabel(cutoffs, 'morning');
  const afternoonLabel = formatSkipCutoffLabel(cutoffs, 'afternoon');
  return {
    morningClosed,
    afternoonClosed,
    morningRemainingLabel: morningClosed
      ? `Cut-off Pagi (${morningLabel}) lewat`
      : `Pagi tutup ${formatRemainingMinutes(morningMin - mins)}`,
    afternoonRemainingLabel: afternoonClosed
      ? `Cut-off Sore (${afternoonLabel}) lewat`
      : `Sore tutup ${formatRemainingMinutes(afternoonMin - mins)}`,
  };
}

export function isSlotPastCutoff(dateIso, session, now = new Date(), referenceTodayIso = null, cutoffs = DEFAULT_SKIP_CUTOFFS) {
  if (!dateIso) return false;
  if (referenceTodayIso) {
    const mins = nowWibMinutes(now);
    const fakeNowMs = Date.parse(`${referenceTodayIso}T00:00:00+07:00`) + mins * 60 * 1000;
    return !isBeforeSkipCutoff(dateIso, session === 'afternoon' ? 'afternoon' : 'morning', new Date(fakeNowMs), cutoffs);
  }
  return !isBeforeSkipCutoff(dateIso, session === 'afternoon' ? 'afternoon' : 'morning', now, cutoffs);
}
