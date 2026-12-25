import { nowWibMinutes, todayWibIso } from '../../../lib/wib.js';

export const STATUS_OPTIONS = [
  { value: 'SCHEDULED', label: 'Dimasak', hint: 'Masuk daftar masak & antar' },
  { value: 'DELIVERED', label: 'Terkirim', hint: 'Sudah diterima pelanggan' },
  { value: 'SKIPPED', label: 'Skip', hint: 'Dilewati, diganti di akhir jadwal' },
  { value: 'CANCELLED', label: 'Batal', hint: 'Dibatalkan manual oleh admin' },
];

export const STATUS_LABELS = {
  SCHEDULED: 'Dimasak',
  DELIVERED: 'Terkirim',
  SKIPPED: 'Skip',
  CANCELLED: 'Batal',
};

export const SOURCE_LABELS = {
  SYSTEM: 'Sistem',
  WEB_PORTAL: 'Portal Mahasiswa',
  HITL_WA: 'Antrean WhatsApp',
  ADMIN_MANUAL: 'Ubah manual Admin',
};

export function defaultSessionForNow() {
  return nowWibMinutes() < 10 * 60 ? 'morning' : 'afternoon';
}

export function formatCompactDate(dateIso) {
  if (!dateIso) return 'Tgl';
  const parsed = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

export function formatShortDate(dateIso) {
  if (!dateIso) return 'Pilih tanggal';
  const parsed = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

export function shiftIsoDate(dateIso, deltaDays) {
  const base = dateIso || todayWibIso();
  const parsed = new Date(`${base}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return base;
  parsed.setUTCDate(parsed.getUTCDate() + deltaDays);
  return parsed.toISOString().slice(0, 10);
}

export function hasSpecialNote(row) {
  return (row.allergens?.length || 0) > 0 || Boolean(row.dietary_notes?.trim());
}

export function formatDietarySummary(row) {
  const parts = [];
  if (row.allergens?.length) parts.push(`Alergi: ${row.allergens.join(', ')}`);
  if (row.dietary_notes?.trim()) parts.push(row.dietary_notes.trim());
  return parts.join(', ');
}

export function buildShareText(date, session, rows) {
  const sessionLabel = session === 'morning' ? 'PAGI' : 'SORE';
  const lines = [
    `*DAFTAR MASAK NAMIRIMS (${date})*`,
    `Sesi: ${sessionLabel}, Total Dimasak: ${rows.length} porsi`,
    '',
  ];
  rows.forEach((r, idx) => {
    const notes = [
      r.allergens?.length ? `ALERGI: ${r.allergens.join(', ')}` : '',
      r.dietary_notes?.trim() || '',
    ]
      .filter(Boolean)
      .join(', ');
    lines.push(`${idx + 1}. ${r.full_name} (${r.room_detail})${notes ? ` — [${notes}]` : ''}`);
  });
  return lines.join('\n').trim();
}
