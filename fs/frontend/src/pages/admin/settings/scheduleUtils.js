export function formatWibClock(hhmm) {
  return String(hhmm || '00:00').replace(':', '.');
}

export function parseMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function formatHour(minutes) {
  const clamped = Math.max(0, Math.min(1440, minutes));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}.${m}`;
}

export function formatDurationLabel(start, end) {
  const s = parseMinutes(start);
  const e = parseMinutes(end);
  if (s === e) return 'Pilih jam berbeda';
  const overnight = s > e;
  const totalMin = overnight ? 1440 - s + e : e - s;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const dur = m > 0 ? `${h}j ${m}m` : `${h} jam`;
  return overnight ? `Aktif ${dur} · Lintas hari` : `Aktif ${dur}`;
}

export const BOT_MODES = [
  { id: 'AGENTIC', title: 'Selalu', description: 'Bot membalas sepanjang hari tanpa menunggu jadwal.' },
  { id: 'PASSIVE', title: 'Manual', description: 'Bot hanya mencatat pesan. Admin yang membalas.' },
  { id: 'AUTO', title: 'Terjadwal', description: 'Bot membalas sesuai jadwal mingguan.' },
];

export const DAYS = [
  { key: 'MON', label: 'Sen', full: 'Senin' },
  { key: 'TUE', label: 'Sel', full: 'Selasa' },
  { key: 'WED', label: 'Rab', full: 'Rabu' },
  { key: 'THU', label: 'Kam', full: 'Kamis' },
  { key: 'FRI', label: 'Jum', full: 'Jumat' },
  { key: 'SAT', label: 'Sab', full: 'Sabtu' },
  { key: 'SUN', label: 'Min', full: 'Minggu' },
];

export const WA_STATUS_TEXT = {
  SCAN_QR_CODE: 'Belum terhubung, menunggu scan QR',
  STARTING: 'Sedang menghubungkan',
  STOPPED: 'Belum terhubung, sesi WhatsApp berhenti',
  FAILED: 'Koneksi gagal, tautkan ulang perangkat',
};

export const HOURS_AXIS = [0, 4, 8, 12, 16, 20, 24];

export function formatDaysIndonesian(dayKeys) {
  if (dayKeys.length === 7) return 'Setiap hari';
  const weekdays = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
  if (weekdays.every((d) => dayKeys.includes(d)) && dayKeys.length === 5) {
    return 'Sen–Jum';
  }
  const map = {
    MON: 'Senin',
    TUE: 'Selasa',
    WED: 'Rabu',
    THU: 'Kamis',
    FRI: 'Jumat',
    SAT: 'Sabtu',
    SUN: 'Minggu',
  };
  return dayKeys.map((k) => map[k] || k).join(', ');
}

export const RULE_TONES = [
  { bar: '#7b1e2b', label: 'Marun' },
  { bar: '#c46237', label: 'Terakota' },
  { bar: '#b88224', label: 'Oker' },
  { bar: '#2f6849', label: 'Sage' },
];

export function getRuleTone(index) {
  return RULE_TONES[index % RULE_TONES.length];
}

export function buildWeeklySegments(rules) {
  const byDay = Object.fromEntries(DAYS.map((d) => [d.key, []]));

  rules.forEach((rule, idx) => {
    if (!rule.enabled) return;
    const tone = getRuleTone(idx);
    const start = parseMinutes(rule.start);
    const end = parseMinutes(rule.end);
    rule.days.forEach((dayKey) => {
      if (!byDay[dayKey]) return;
      if (start < end) {
        byDay[dayKey].push({ start, end, rule, tone, clip: null });
      } else if (start > end) {
        byDay[dayKey].push({ start: 0, end, rule, tone, clip: 'left' });
        byDay[dayKey].push({ start, end: 1440, rule, tone, clip: 'right' });
      }
    });
  });

  DAYS.forEach(({ key }) => {
    byDay[key].sort((a, b) => a.start - b.start);
  });

  return byDay;
}

