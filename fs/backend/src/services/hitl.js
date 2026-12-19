const WIB_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const CUTOFF_MINUTES = { morning: 0, afternoon: 12 * 60 };

export function wibParts(now = new Date()) {
  const parts = Object.fromEntries(
    WIB_FORMATTER.formatToParts(now)
      .filter(({ type }) => type !== 'literal')
      .map(({ type, value }) => [type, value]),
  );
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour,
    minute,
    minutes: hour * 60 + minute,
  };
}

export function todayWibDate(now = new Date()) {
  return wibParts(now).date;
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeTargetSlots(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const slots = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const date = String(item.date ?? '').trim();
    if (!isIsoDate(date)) continue;
    const rawSession = String(item.session ?? '').trim().toLowerCase();
    const sessions = rawSession === 'both'
      ? ['morning', 'afternoon']
      : (rawSession === 'morning' || rawSession === 'afternoon' ? [rawSession] : []);
    for (const session of sessions) {
      const key = `${date}|${session}`;
      if (seen.has(key)) continue;
      seen.add(key);
      slots.push({ date, session });
    }
  }
  return slots;
}

export function isSlotBeforeCutoff(date, session, now = new Date()) {
  if (!isIsoDate(date) || !(session in CUTOFF_MINUTES)) return false;
  const parts = wibParts(now);
  if (date < parts.date) return false;
  if (date > parts.date) return true;
  return parts.minutes < CUTOFF_MINUTES[session];
}

function toIsoDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value == null) return null;
  const text = String(value).slice(0, 10);
  return isIsoDate(text) ? text : null;
}

export async function computeValidationWarnings(client, { chatKey, targetSlots, lastTurnId } = {}) {
  const { rows: [user] } = await client.query(
    `SELECT u.id,
            (SELECT m.sent_at FROM chat_messages m WHERE m.id = $2) AS last_turn_sent_at
       FROM users u
      WHERE u.phone = $1 AND u.role = 'STUDENT'
      LIMIT 1`,
    [chatKey, lastTurnId ?? null],
  );
  if (!user) return ['UNREGISTERED_PHONE'];

  const { rows: [subscription] } = await client.query(
    `SELECT id FROM subscriptions
      WHERE customer_id = $1 AND status = 'ACTIVE'
      ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  if (!subscription) return ['NO_ACTIVE_SUBSCRIPTION'];

  const warnings = [];
  const slots = normalizeTargetSlots(targetSlots);
  if (slots.length === 0) return warnings;

  const dates = [...new Set(slots.map((slot) => slot.date))];
  const sessions = [...new Set(slots.map((slot) => slot.session))];
  const { rows: deliveries } = await client.query(
    `SELECT delivery_date::text AS delivery_date, session, status
       FROM catering_deliveries
      WHERE customer_id = $1
        AND status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED')
        AND delivery_date = ANY($2::date[])
        AND session = ANY($3::text[])`,
    [user.id, dates, sessions],
  );
  const statusBySlot = new Map();
  for (const row of deliveries) {
    const date = toIsoDate(row.delivery_date);
    if (date) statusBySlot.set(`${date}|${row.session}`, row.status);
  }

  let missingDelivery = false;
  let alreadySkipped = false;
  for (const slot of slots) {
    const status = statusBySlot.get(`${slot.date}|${slot.session}`);
    if (!status) missingDelivery = true;
    else if (status === 'SKIPPED') alreadySkipped = true;
  }
  if (missingDelivery) warnings.push('NO_DELIVERY_ON_DATE');
  if (alreadySkipped) warnings.push('ALREADY_SKIPPED');

  let reference = new Date();
  if (user.last_turn_sent_at) {
    const parsed = new Date(user.last_turn_sent_at);
    if (!Number.isNaN(parsed.getTime())) reference = parsed;
  }
  let expired = 0;
  for (const slot of slots) {
    if (!isSlotBeforeCutoff(slot.date, slot.session, reference)) expired += 1;
  }
  if (expired === slots.length) warnings.push('CUTOFF_MISSED');
  else if (expired > 0) warnings.push('PARTIAL_CUTOFF');

  return warnings;
}
