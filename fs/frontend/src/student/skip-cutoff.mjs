const WIB_CLOCK = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const CUTOFF_BY_SESSION = new Map([
  ['morning', '00:00'],
  ['afternoon', '12:00'],
]);

// The API validates eligibility again when a skip or cancellation is submitted.
export function isBeforeSkipCutoff(deliveryDate, session, now = new Date()) {
  const cutoff = CUTOFF_BY_SESSION.get(session);
  if (!cutoff) return false;

  const parts = Object.fromEntries(
    WIB_CLOCK.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const time = `${parts.hour}:${parts.minute}`;

  return deliveryDate > today || (deliveryDate === today && time < cutoff);
}
