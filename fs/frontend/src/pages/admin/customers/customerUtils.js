export const DELIVERY_STATUS_META = {
  SCHEDULED: { label: 'Dimasak', cls: 'bg-[#f4f4f4] text-[#5c4338]' },
  DELIVERED: { label: 'Terkirim', cls: 'bg-[#eef7f1] text-[#2f6849]' },
  SKIPPED: { label: 'Skip', cls: 'bg-[#fbf1dd] text-[#8a4b08]' },
  CANCELLED: { label: 'Batal', cls: 'bg-[#fae9e7] text-[#9e1c14]' },
};

export function formatShortDeliveryDate(dateIso) {
  if (!dateIso) return '—';
  const parsed = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

export function waHrefForPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}
