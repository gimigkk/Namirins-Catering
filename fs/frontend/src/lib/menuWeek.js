const DAY_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const DAY_FULL = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

export function shiftIsoDays(isoDate, delta) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** ISO Monday (1) start of the week containing isoDate. */
export function startOfIsoWeek(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

export function buildWeekDates(weekStartIso) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftIsoDays(weekStartIso, i);
    const [, mm, dd] = date.split('-').map(Number);
    return {
      date,
      dayShort: DAY_SHORT[i],
      dayFull: DAY_FULL[i],
      dayNum: dd,
      monthShort: MONTH_SHORT[mm - 1],
    };
  });
}

export function formatWeekRangeLabel(weekStartIso) {
  const days = buildWeekDates(weekStartIso);
  const first = days[0];
  const last = days[6];
  if (first.monthShort === last.monthShort) {
    return `${first.dayNum}–${last.dayNum} ${last.monthShort}`;
  }
  return `${first.dayNum} ${first.monthShort} – ${last.dayNum} ${last.monthShort}`;
}

export function menuPhotoSrc(item) {
  if (!item) return null;
  return item.photo_url || null;
}
