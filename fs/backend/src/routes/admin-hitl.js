import express from 'express';
import Joi from 'joi';
import { markExhaustedIfDone } from '../services/deliveries.js';
import {
  computeValidationWarnings,
  isSlotBeforeCutoff,
  normalizeTargetSlots,
  todayWibDate,
  wibParts,
} from '../services/hitl.js';
import { canLogIn, normalizePhone } from '../services/phone.js';
import { unusablePasswordHash } from '../services/passwords.js';
import { isCalendarDate } from '../services/wib.js';
import { loadSkipCutoffs } from '../services/skip-cutoffs.js';

const OPEN_STATUSES = new Set(['DRAFT_PENDING', 'PROCESSING_DEGRADED']);
const executionOrder = ['ESCALATE_OWNER', 'CANCEL_SKIP', 'APPLY_SKIP', 'UPDATE_DIETARY', 'RENEW_PACKAGE', 'QUERY_ONLY'];
const FOLLOWUP_ACTIONS = new Set([
  'CUTOFF_REJECTED',
  'DEGRADED_MANUAL',
  'NEEDS_REVIEW_CLARIFY',
  'QUERY_ONLY',
]);
const ACTION_LABELS = {
  APPLY_SKIP: 'Skip Porsi',
  CANCEL_SKIP: 'Batalkan Skip',
  UPDATE_DIETARY: 'Ubah Pantangan Alergi',
  RENEW_PACKAGE: 'Perpanjang Paket Langganan',
  QUERY_ONLY: 'Pertanyaan Saja',
  ESCALATE_OWNER: 'Kasus Darurat',
  CUTOFF_REJECTED: 'Pengajuan Lewat Batas Waktu',
  DEGRADED_MANUAL: 'Tinjau Manual',
  NEEDS_REVIEW_CLARIFY: 'Klarifikasi Tanggal & Sesi',
};

const DATE_LABEL_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const idParamsSchema = Joi.object({
  id: Joi.string().trim().min(1).max(64).required(),
});

const resumeBotSchema = Joi.object({
  expected_version: Joi.number().integer().min(1).required(),
  last_turn_id: Joi.number().integer().min(0).required(),
});

const slotSchema = Joi.object({
  date: Joi.string().custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('any.invalid'))).required(),
  session: Joi.string().valid('morning', 'afternoon', 'both').required(),
});

const actionSchema = (action, fields = {}) => Joi.object({
  action: Joi.string().valid(action).required(),
  note: Joi.string().allow('').max(2000),
  ...fields,
});
const targets = Joi.array().items(slotSchema).min(1).max(100).required();
const escalation = (resolution, fields = {}) => actionSchema('ESCALATE_OWNER', {
  urgent_resolution: Joi.string().valid(resolution).required(), ...fields,
});
const oneSlot = targets.length(1);
const reviewedAction = Joi.alternatives().try(
  actionSchema('APPLY_SKIP', { target_slots: targets }),
  actionSchema('CANCEL_SKIP', { target_slots: targets }),
  actionSchema('UPDATE_DIETARY', {
    expected_dietary: Joi.object({
      dietary_notes: Joi.string().allow('').required(),
      allergens: Joi.array().items(Joi.string()).required(),
    }).required(),
    dietary_notes: Joi.string().allow('').max(2000).required(),
    allergens: Joi.array().items(Joi.string().trim().min(1).max(64)).max(50).required(),
  }),
  actionSchema('RENEW_PACKAGE', { package_id: Joi.string().trim().min(1).max(64).required() }),
  actionSchema('QUERY_ONLY'),
  escalation('LOG_ESCALATION_ONLY'),
  escalation('CANCEL_PORTION_ONLY', { target_slots: oneSlot }),
  escalation('COMPENSATE_QUOTA', {
    target_slots: oneSlot, compensation_quota: Joi.number().integer().min(1).max(10).required(),
  }),
);

function reviewedActions(items, draft) {
  const urgent = draft.ai_action === 'ESCALATE_OWNER';
  if (items.some(item => item.action === 'ESCALATE_OWNER') !== urgent ||
      (urgent && items[0].action !== 'ESCALATE_OWNER') ||
      (items.length > 1 && items.some(item => item.action === 'QUERY_ONLY'))) {
    throw httpError(400, 'INVALID_ACTIONS', 'Tindakan tidak sesuai dengan jenis draf.');
  }
  const seen = new Set();
  for (const item of items) {
    if (!item.target_slots) continue;
    const slots = item.target_slots.flatMap(slot => normalizeTargetSlots([slot]));
    if (item.action === 'ESCALATE_OWNER' && slots.length !== 1) {
      throw httpError(400, 'INVALID_PORTION', 'Pilih satu porsi terdampak.');
    }
    for (const slot of slots) {
      const key = slot.date + slot.session;
      if (seen.has(key)) throw httpError(400, 'DUPLICATE_SLOT', 'Satu porsi hanya boleh diubah sekali.');
      seen.add(key);
    }
    item.target_slots = slots;
  }
  return items.sort((a, b) => executionOrder.indexOf(a.action) - executionOrder.indexOf(b.action));
}

const approveSchema = Joi.object({
  expected_version: Joi.number().integer().min(1).required(),
  override_payload: Joi.object({
    actions: Joi.array().items(reviewedAction).min(1).max(5).unique('action').required(),
  }).required(),
  send_receipt: Joi.boolean().default(true),
});

const linkSchema = Joi.object({
  full_name: Joi.string().trim().min(1).max(120).required(),
  phone: Joi.string().trim().min(1).max(32).required(),
});

function httpError(status, code, message, details = {}) {
  return Object.assign(new Error(message), { status, code, details });
}

function parse(schema, value) {
  const { value: parsed, error } = schema.validate(value, { abortEarly: false });
  if (!error) return parsed;
  const fields = [...new Set(error.details.map((detail) => detail.path.join('.') || detail.type))];
  throw httpError(400, 'VALIDATION_ERROR', 'Data permintaan tidak valid.', { fields });
}

function sendError(res, error) {
  if (res.headersSent) return;
  const ours = Number.isInteger(error?.status);
  // SQLSTATE class 22: PostgreSQL could not read a value of the request. Never show its own code or text.
  const status = ours ? error.status : (/^22/.test(error?.code) ? 400 : 500);
  const safe = ours && status < 500;
  const code = safe && typeof error?.code === 'string'
    ? error.code
    : (status === 400 ? 'INVALID_IDENTIFIER' : 'INTERNAL_ERROR');
  const message = safe && typeof error?.message === 'string' && error.message
    ? error.message
    : (status === 400 ? 'Data permintaan tidak valid.' : 'Terjadi kesalahan pada server.');
  const envelope = code === 'STALE_DRAFT'
    ? { code, message }
    : { code, message, details: error?.details && typeof error.details === 'object' ? error.details : {} };
  const body = { error: envelope };
  if (error?.latestDraft) body.latest_draft = error.latestDraft;
  res.status(status).json(body);
}

function staleError(draft) {
  const error = httpError(
    409,
    'STALE_DRAFT',
    'Pesan baru masuk saat meninjau draf. Draf terbaru telah dimuat.',
  );
  error.latestDraft = draft;
  return error;
}

function publish(sse, type, data) {
  try {
    sse?.publish?.(type, data);
  } catch {
    // SSE delivery is best effort after a committed transaction.
  }
}

function formatWibTime(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = wibParts(parsed);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

function formatWibDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : DATE_LABEL_FORMATTER.format(parsed);
}

function summarizeSlots(slots) {
  return slots
    .map((slot) => `${slot.date} ${slot.session === 'morning' ? 'pagi' : 'sore'}`)
    .join(', ');
}

function decorateDraft(row) {
  const slots = Array.isArray(row.target_slots) ? row.target_slots : [];
  const label = ACTION_LABELS[row.ai_action] || 'Tinjau Pesan';
  const group = row.ai_action === 'ESCALATE_OWNER'
    ? 'urgent'
    : (row.status === 'PROCESSING_DEGRADED' || FOLLOWUP_ACTIONS.has(row.ai_action) ? 'followup' : 'decision');
  const draft = {
    ...row,
    group,
    action_title: label,
    summary_line: slots.length
      ? summarizeSlots(slots)
      : (row.status === 'PROCESSING_DEGRADED' ? 'Menunggu tinjauan manual Admin' : label),
    received_time: formatWibTime(row.created_at),
    date_label: formatWibDate(row.created_at),
    messages: [],
  };
  if (row.ai_action === 'ESCALATE_OWNER') {
    draft.title = 'Laporan perlu ditinjau';
    draft.subtitle = 'Balasan otomatis dijeda. Periksa percakapan dan hubungi pelanggan.';
    draft.highlight_red = true;
  }
  return draft;
}

async function withTransaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Keep the original error.
    }
    throw error;
  } finally {
    client.release();
  }
}

async function lockDraft(client, id) {
  const { rows: [found] } = await client.query('SELECT * FROM hitl_drafts WHERE id = $1', [id]);
  if (!found) throw httpError(404, 'DRAFT_NOT_FOUND', 'Draf HITL tidak ditemukan.');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [found.chat_key]);
  const { rows: [draft] } = await client.query('SELECT * FROM hitl_drafts WHERE id = $1 FOR UPDATE', [id]);
  if (!draft) throw httpError(404, 'DRAFT_NOT_FOUND', 'Draf HITL tidak ditemukan.');
  return draft;
}

function toIsoDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function sessionRank(session) {
  return session === 'afternoon' ? 2 : 1;
}

function compareSlots(left, right) {
  if (left.date !== right.date) return left.date < right.date ? -1 : 1;
  return sessionRank(left.session) - sessionRank(right.session);
}

function isoWeekday(date) {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function addDaysIso(date, offset) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
}

async function findDeliveryForUpdate(client, customerId, slot) {
  const { rows: [delivery] } = await client.query(
    `SELECT id, subscription_id, customer_id,
            delivery_date::text AS delivery_date, session, status
       FROM catering_deliveries
      WHERE customer_id = $1
        AND delivery_date = $2
        AND session = $3
        AND status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED')
      ORDER BY id DESC
      LIMIT 1
      FOR UPDATE`,
    [customerId, slot.date, slot.session],
  );
  return delivery || null;
}

async function getSubscriptionPackage(client, subscriptionId) {
  const { rows: [row] } = await client.query(
    `SELECT s.id, s.customer_id, s.package_id,
            p.delivery_days, p.sessions_allowed
       FROM subscriptions s
       JOIN packages p ON p.id = s.package_id
      WHERE s.id = $1 AND s.status = 'ACTIVE'`,
    [subscriptionId],
  );
  return row || null;
}

async function insertFreeDeliveries(client, {
  subscriptionId,
  customerId,
  packageRow,
  count,
  source,
  excludedSlot,
}) {
  if (count <= 0) return [];
  const allowedDays = new Set(
    (packageRow.delivery_days ?? [1, 2, 3, 4, 5, 6, 7])
      .map(Number)
      .filter((day) => day >= 1 && day <= 7),
  );
  const allowedSessions = ['morning', 'afternoon'].filter((session) => (
    packageRow.sessions_allowed ?? ['morning', 'afternoon']
  ).includes(session));
  if (allowedDays.size === 0 || allowedSessions.length === 0) {
    throw httpError(409, 'INVALID_PACKAGE_SCHEDULE', 'Paket tidak memiliki jadwal pengiriman yang valid.');
  }

  const { rows: active } = await client.query(
    `SELECT delivery_date::text AS delivery_date, session
       FROM catering_deliveries
      WHERE customer_id = $1
        AND status IN ('SCHEDULED', 'SKIPPED', 'DELIVERED')`,
    [customerId],
  );
  const occupied = new Set();
  if (excludedSlot) occupied.add(excludedSlot.date + '|' + excludedSlot.session);
  let maxSlot = null;
  for (const row of active) {
    const date = toIsoDate(row.delivery_date);
    if (!date) continue;
    occupied.add(`${date}|${row.session}`);
    const slot = { date, session: row.session };
    if (!maxSlot || compareSlots(slot, maxSlot) > 0) maxSlot = slot;
  }

  const cutoffs = await loadSkipCutoffs(client);
  const today = todayWibDate();
  const startDate = maxSlot && maxSlot.date > today ? maxSlot.date : today;
  const inserted = [];
  for (let offset = 0; inserted.length < count && offset < 3700; offset += 1) {
    const date = addDaysIso(startDate, offset);
    if (!allowedDays.has(isoWeekday(date))) continue;
    for (const session of allowedSessions) {
      if (maxSlot) {
        const comparison = date !== maxSlot.date
          ? (date < maxSlot.date ? -1 : 1)
          : sessionRank(session) - sessionRank(maxSlot.session);
        if (comparison <= 0) continue;
      }
      const key = `${date}|${session}`;
      if (occupied.has(key) || !isSlotBeforeCutoff(date, session, new Date(), cutoffs)) continue;
      const { rows: [row] } = await client.query(
        `INSERT INTO catering_deliveries
           (subscription_id, customer_id, delivery_date, session, status, source)
         VALUES ($1, $2, $3, $4, 'SCHEDULED', $5)
         RETURNING *`,
        [subscriptionId, customerId, date, session, source],
      );
      occupied.add(key);
      inserted.push(row);
      if (inserted.length >= count) break;
    }
  }
  if (inserted.length < count) {
    throw httpError(409, 'NO_FREE_DELIVERY_SLOT', 'Tidak ada slot pengiriman kosong yang tersedia.');
  }
  return inserted;
}

async function applySkip(client, customerId, delivery, excludedSlot) {
  await client.query(
    `UPDATE catering_deliveries
        SET status = 'SKIPPED', source = 'HITL_WA', updated_at = NOW()
      WHERE id = $1`,
    [delivery.id],
  );
  const subscription = await getSubscriptionPackage(client, delivery.subscription_id);
  if (!subscription) {
    throw httpError(404, 'SUBSCRIPTION_NOT_FOUND', 'Langganan untuk slot ini tidak ditemukan.');
  }
  await insertFreeDeliveries(client, {
    subscriptionId: subscription.id,
    customerId,
    packageRow: subscription,
    count: 1, excludedSlot,
    source: 'HITL_WA',
  });
}

async function cancelSkip(client, delivery, protectedIds) {
  const { rows: [tail] } = await client.query(
    `SELECT id, delivery_date::text AS delivery_date, session
       FROM catering_deliveries
      WHERE subscription_id = $1 AND status = 'SCHEDULED' AND id <> $2
      ORDER BY delivery_date DESC,
               CASE session WHEN 'afternoon' THEN 2 ELSE 1 END DESC,
               id DESC
      LIMIT 1
      FOR UPDATE`,
    [delivery.subscription_id, delivery.id],
  );
  if (!tail || protectedIds.has(tail.id)) {
    throw httpError(409, 'TAIL_NOT_FOUND', 'Slot pengganti untuk pembatalan skip tidak ditemukan.');
  }
  const tailSlot = { date: toIsoDate(tail.delivery_date), session: tail.session };
  const targetSlot = { date: delivery.delivery_date, session: delivery.session };
  if (!tailSlot.date || compareSlots(tailSlot, targetSlot) <= 0) {
    throw httpError(409, 'TAIL_NOT_FOUND', 'Slot pengganti untuk pembatalan skip tidak ditemukan.');
  }
  await client.query(
    `UPDATE catering_deliveries
        SET status = 'SCHEDULED', source = 'HITL_WA', updated_at = NOW()
      WHERE id = $1`,
    [delivery.id],
  );
  await client.query('DELETE FROM catering_deliveries WHERE id = $1', [tail.id]);
}

async function cancelPortion(client, delivery) {
  await client.query(
    `UPDATE catering_deliveries
        SET status = 'CANCELLED', source = 'HITL_WA', updated_at = NOW()
      WHERE id = $1`,
    [delivery.id],
  );
}

async function updateDietary(client, customerId, item) {
  const prior = item.expected_dietary;
  const { rowCount } = await client.query(
    `UPDATE users
        SET dietary_notes = $1, allergens = $2, updated_at = NOW()
      WHERE id = $3 AND dietary_notes = $4 AND allergens = $5::text[]`,
    [item.dietary_notes, item.allergens, customerId, prior.dietary_notes, prior.allergens],
  );
  if (!rowCount) throw httpError(409, 'DIETARY_CHANGED', 'Profil pantangan berubah. Tinjau ulang data pelanggan.');
}

async function renewPackage(client, {
  customerId,
  adminId,
  packageId,
  excludedSlot,
}) {
  if (!packageId) {
    throw httpError(400, 'PACKAGE_REQUIRED', 'Paket perpanjangan wajib dipilih.');
  }
  const { rows: [pack] } = await client.query(
    `SELECT id, code, name, tier, meals_included, sessions_allowed, delivery_days, is_active
       FROM packages
      WHERE id = $1 AND is_active = TRUE`,
    [packageId],
  );
  if (!pack) throw httpError(404, 'PACKAGE_NOT_FOUND', 'Paket tidak ditemukan.');
  const { rows: [subscription] } = await client.query(
    `INSERT INTO subscriptions
       (customer_id, package_id, status, total_meals, start_date, approved_by, approved_at)
     VALUES ($1, $2, 'ACTIVE', $3, $4, $5, NOW())
     RETURNING *`,
    [customerId, pack.id, pack.meals_included, todayWibDate(), adminId],
  );
  await insertFreeDeliveries(client, {
    subscriptionId: subscription.id,
    customerId,
    packageRow: pack,
    count: Number(pack.meals_included), excludedSlot,
    source: 'HITL_WA',
  });
}

async function applyBatch(client, draft, actions, adminId) {
  const customerId = draft.customer_id;
  if (actions.some(item => item.target_slots || ['UPDATE_DIETARY', 'RENEW_PACKAGE'].includes(item.action))) {
    if (!customerId) throw httpError(409, 'CUSTOMER_REQUIRED', 'Draf belum terhubung ke pelanggan.');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('cust:' || $1::text))", [customerId]);
  }

  // Resolve every original delivery before a replacement can become another target.
  // Do not immediately re-create a cancelled portion as a replacement or renewal.
  const excludedSlot = actions[0].action === 'ESCALATE_OWNER' ? actions[0].target_slots?.[0] : null;
  const targetsBySlot = new Map();
  const protectedIds = new Set();
  const cutoffs = await loadSkipCutoffs(client);
  for (const item of actions) {
    for (const slot of item.target_slots ?? []) {
      if (item.action !== 'ESCALATE_OWNER' && !isSlotBeforeCutoff(slot.date, slot.session, new Date(), cutoffs)) {
        throw httpError(409, 'CUTOFF_EXCEEDED', 'Batas waktu perubahan sudah terlewat.');
      }
      const row = await findDeliveryForUpdate(client, customerId, slot);
      if (row?.status !== (item.action === 'CANCEL_SKIP' ? 'SKIPPED' : 'SCHEDULED')) {
        throw httpError(409, 'SLOT_UNAVAILABLE', 'Status porsi tidak sesuai. Periksa kembali jadwal pelanggan.');
      }
      targetsBySlot.set(slot, row);
      protectedIds.add(row.id);
    }
  }

  for (const item of actions) {
    for (const slot of item.target_slots ?? []) {
      const row = targetsBySlot.get(slot);
      if (item.action === 'APPLY_SKIP') await applySkip(client, customerId, row, excludedSlot);
      else if (item.action === 'CANCEL_SKIP') await cancelSkip(client, row, protectedIds);
      else {
        await cancelPortion(client, row);
        if (item.urgent_resolution === 'COMPENSATE_QUOTA') {
          const subscription = await getSubscriptionPackage(client, row.subscription_id);
          if (!subscription) throw httpError(409, 'NO_ACTIVE_SUBSCRIPTION', 'Langganan tidak aktif.');
          await insertFreeDeliveries(client, {
            subscriptionId: subscription.id, customerId, packageRow: subscription,
            count: item.compensation_quota, excludedSlot, source: 'HITL_WA',
          });
        }
        await markExhaustedIfDone(client, row.subscription_id);
      }
    }
    if (item.action === 'UPDATE_DIETARY') await updateDietary(client, customerId, item);
    if (item.action === 'RENEW_PACKAGE') {
      await renewPackage(client, { customerId, adminId, packageId: item.package_id, excludedSlot });
    }
  }
  return protectedIds.size > 0 || actions.some(item => item.action === 'RENEW_PACKAGE');
}

function receiptBody(actions) {
  const labels = {
    APPLY_SKIP: 'skip makan', CANCEL_SKIP: 'pembatalan skip', UPDATE_DIETARY: 'perubahan pantangan',
    RENEW_PACKAGE: 'perpanjangan paket', QUERY_ONLY: 'pesan kakak',
  };
  return 'Halo kak, Admin sudah meninjau ' + actions.map(item => labels[item.action]).join(' dan ') + '. Terima kasih.';
}

export function createAdminHitlRouter({ db, guards, sse } = {}) {
  if (!db) throw new Error('Admin HITL router requires db.');
  if (!guards?.requireAdmin) throw new Error('Admin HITL router requires guards.requireAdmin.');
  const router = express.Router();
  router.use(guards.requireAdmin);

  router.get('/', async (_req, res) => {
    try {
      const { rows } = await db.query(
        `SELECT d.*, EXISTS (SELECT 1 FROM hitl_drafts h WHERE h.chat_key = d.chat_key AND h.owner_takeover) AS chat_held,
                GREATEST(d.last_turn_id, COALESCE((SELECT MAX(cm.id) FROM chat_messages cm WHERE cm.chat_key = d.chat_key), 0))::bigint AS hold_last_turn_id,
                u.full_name AS customer_name, u.phone AS customer_phone,
                COALESCE((
                  SELECT jsonb_agg(jsonb_build_object('date', meal.delivery_date, 'session', meal.session,
                           'status', meal.status) ORDER BY meal.delivery_date, meal.session DESC)
                    FROM catering_deliveries meal
                   WHERE d.status IN ('DRAFT_PENDING','PROCESSING_DEGRADED')
                     AND meal.customer_id = d.customer_id AND meal.status IN ('SCHEDULED','SKIPPED')
                ), '[]'::jsonb) AS delivery_options
           FROM hitl_drafts d
           LEFT JOIN users u ON u.id = d.customer_id
          WHERE d.status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED', 'APPROVED', 'REJECTED')
          ORDER BY CASE WHEN d.status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED') THEN 0 WHEN d.owner_takeover THEN 1 ELSE 2 END ASC,
                   CASE WHEN d.status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED')
                        THEN d.created_at ELSE COALESCE(d.resolved_at, d.created_at) END DESC
          LIMIT 100`,
      );
      const drafts = rows.map(decorateDraft);
      if (drafts.length > 0) {
        const draftIds = drafts.map((draft) => draft.id);
        const chatKeys = [...new Set(drafts.map((draft) => draft.chat_key))];
        const { rows: messages } = await db.query(
          `SELECT id, chat_key, sender_role, body, media_mime, sent_at, consumed_by_draft_id
             FROM chat_messages
            WHERE consumed_by_draft_id = ANY($1::uuid[])
               OR (consumed_by_draft_id IS NULL AND chat_key = ANY($2::text[]))
            ORDER BY id ASC`,
          [draftIds, chatKeys],
        );
        const byId = new Map(drafts.map((draft) => [draft.id, draft]));
        const openByChat = new Map();
        for (const draft of drafts) {
          if (OPEN_STATUSES.has(draft.status)) openByChat.set(draft.chat_key, draft);
        }
        for (const message of messages) {
          const target = message.consumed_by_draft_id
            ? byId.get(message.consumed_by_draft_id)
            : openByChat.get(message.chat_key);
          if (!target) continue;
          target.messages.push({
            id: message.id,
            sender_role: message.sender_role,
            body: message.body,
            media_mime: message.media_mime,
            sent_at: message.sent_at,
            time: formatWibTime(message.sent_at),
          });
        }
      }
      res.json({ drafts });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/:id/approve', async (req, res) => {
    try {
      const { id } = parse(idParamsSchema, req.params);
      const {
        expected_version: expectedVersion,
        override_payload: override,
        send_receipt: sendReceipt,
      } = parse(approveSchema, req.body ?? {});
      const adminId = req.user?.id ?? req.user?.sub ?? null;

      const outcome = await withTransaction(db, async (client) => {
        const draft = await lockDraft(client, id);
        if (!OPEN_STATUSES.has(draft.status)) {
          throw httpError(409, 'DRAFT_NOT_OPEN', 'Draf sudah diselesaikan.');
        }
        if (Number(draft.version) !== expectedVersion) throw staleError(draft);

        const { rows: [watermark] } = await client.query(
          `SELECT COALESCE(MAX(id), 0) AS max_id
             FROM chat_messages
            WHERE chat_key = $1
              AND consumed_by_draft_id IS NULL
              AND sender_role <> 'bot'`,
          [draft.chat_key],
        );
        if (BigInt(draft.last_turn_id) < BigInt(watermark?.max_id ?? 0)) {
          throw staleError(draft);
        }

        const actions = reviewedActions(override.actions, draft);
        const manifestMutated = await applyBatch(client, draft, actions, adminId);

        await client.query(
          `UPDATE chat_messages
              SET consumed_by_draft_id = $1
            WHERE chat_key = $2 AND consumed_by_draft_id IS NULL`,
          [draft.id, draft.chat_key],
        );

        const { rows: [updated] } = await client.query(
          `UPDATE hitl_drafts
              SET status = 'APPROVED', resolved_by = $1, resolved_at = NOW(),
                  updated_at = NOW(), approved_actions = $2::jsonb
            WHERE id = $3 RETURNING *`,
          [adminId, JSON.stringify(actions), draft.id],
        );

        if (sendReceipt && draft.ai_action !== 'ESCALATE_OWNER' && !draft.owner_takeover) {
          await client.query(
            `INSERT INTO outbox_messages
               (chat_key, wa_chat_id, body, kind, record_as_bot_turn, status, next_retry_at)
             SELECT $1::varchar, $2, $3, 'APPROVE_RECEIPT', TRUE, 'PENDING', NOW()
              WHERE NOT EXISTS (SELECT 1 FROM hitl_drafts WHERE chat_key = $1 AND owner_takeover)`,
            [draft.chat_key, draft.wa_chat_id, receiptBody(actions)],
          );
        }

        return { draft: updated, manifestMutated };
      });

      const ts = new Date().toISOString();
      publish(sse, 'hitl.updated', { id: outcome.draft.id, ts });
      if (outcome.manifestMutated) {
        publish(sse, 'manifest.updated', { id: outcome.draft.id, ts });
      }
      res.json({ draft: outcome.draft });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/:id/reject', async (req, res) => {
    try {
      const { id } = parse(idParamsSchema, req.params);
      const adminId = req.user?.id ?? req.user?.sub ?? null;
      const updated = await withTransaction(db, async (client) => {
        const draft = await lockDraft(client, id);
        if (!OPEN_STATUSES.has(draft.status)) {
          throw httpError(409, 'DRAFT_NOT_OPEN', 'Draf sudah diselesaikan.');
        }
        // A message that arrived after this draft was not reviewed yet and must still open its own.
        await client.query(
          `UPDATE chat_messages
              SET consumed_by_draft_id = $1
            WHERE chat_key = $2 AND consumed_by_draft_id IS NULL AND id <= $3`,
          [draft.id, draft.chat_key, draft.last_turn_id],
        );
        const { rows: [row] } = await client.query(
          `UPDATE hitl_drafts
              SET status = 'REJECTED',
                  resolved_by = $1,
                  resolved_at = NOW(),
                  updated_at = NOW()
            WHERE id = $2
            RETURNING *`,
          [adminId, draft.id],
        );
        return row;
      });
      publish(sse, 'hitl.updated', { id: updated.id, ts: new Date().toISOString() });
      res.json({ draft: updated });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/:id/link-customer', async (req, res) => {
    try {
      const { id } = parse(idParamsSchema, req.params);
      const { full_name: fullName, phone } = parse(linkSchema, req.body ?? {});
      const normalizedPhone = normalizePhone(phone);
      if (!canLogIn(normalizedPhone)) {
        throw httpError(400, 'INVALID_PHONE', 'Nomor telepon tidak valid.', {
          fields: ['phone'],
        });
      }

      const updated = await withTransaction(db, async (client) => {
        const draft = await lockDraft(client, id);
        if (!OPEN_STATUSES.has(draft.status)) throw httpError(409, 'DRAFT_NOT_OPEN', 'Draf sudah diselesaikan.');
        const { rows: [existing] } = await client.query(
          'SELECT id, role, phone, full_name FROM users WHERE phone = $1',
          [normalizedPhone],
        );
        let customer = existing;
        if (customer && customer.role !== 'STUDENT') {
          throw httpError(409, 'PHONE_IN_USE', 'Nomor telepon sudah digunakan oleh akun non-pelanggan.');
        }
        if (!customer) {
          const passwordHash = await unusablePasswordHash();
          const { rows: [created] } = await client.query(
            `INSERT INTO users (role, phone, full_name, password_hash)
             VALUES ('STUDENT', $1, $2, $3)
             ON CONFLICT (phone) DO NOTHING
             RETURNING id`,
            [normalizedPhone, fullName, passwordHash],
          );
          if (created) {
            customer = created;
          } else {
            const { rows: [raced] } = await client.query(
              'SELECT id, role FROM users WHERE phone = $1',
              [normalizedPhone],
            );
            if (!raced) throw httpError(409, 'LINK_CONFLICT', 'Gagal menautkan pelanggan.');
            if (raced.role !== 'STUDENT') {
              throw httpError(409, 'PHONE_IN_USE', 'Nomor telepon sudah digunakan oleh akun non-pelanggan.');
            }
            customer = raced;
          }
        }
        const warnings = await computeValidationWarnings(client, {
          customerId: customer.id, targetSlots: draft.target_slots, lastTurnId: draft.last_turn_id,
        });
        const { rows: [row] } = await client.query(
          `UPDATE hitl_drafts
              SET customer_id = $1, validation_warnings = $3::jsonb, version = version + 1, updated_at = NOW()
            WHERE id = $2
            RETURNING *`,
          [customer.id, draft.id, JSON.stringify(warnings)],
        );
        return row;
      });
      res.json({ draft: updated });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/:id/resume-bot', async (req, res) => {
    try {
      const { id } = parse(idParamsSchema, req.params);
      const { expected_version: expectedVersion, last_turn_id: lastTurnId } = parse(resumeBotSchema, req.body ?? {});
      const updated = await withTransaction(db, async (client) => {
        const draft = await lockDraft(client, id);
        if (!draft.owner_takeover) {
          throw httpError(409, 'HOLD_NOT_ACTIVE', 'Bot tidak sedang dijeda untuk percakapan ini.', { latest_draft: draft });
        }
        if (Number(draft.version) !== expectedVersion) {
          throw httpError(409, 'VERSION_CONFLICT', 'Draf berubah. Muat ulang sebelum mengaktifkan bot.', { latest_draft: draft });
        }
        const { rows: [latest] } = await client.query(
          'SELECT COALESCE(MAX(id), 0)::bigint AS latest_turn_id FROM chat_messages WHERE chat_key = $1',
          [draft.chat_key],
        );
        const currentWatermark = Math.max(Number(draft.last_turn_id), Number(latest?.latest_turn_id || 0));
        if (currentWatermark !== lastTurnId) {
          throw httpError(409, 'WATERMARK_CHANGED', 'Ada pesan baru selama bot dijeda. Tinjau ulang sebelum mengaktifkan bot.', {
            latest_draft: { ...draft, hold_last_turn_id: currentWatermark },
          });
        }
        const { rows: [row] } = await client.query(
          `UPDATE hitl_drafts
              SET owner_takeover = FALSE,
                  version = version + 1,
                  updated_at = NOW()
            WHERE id = $1
            RETURNING *`,
          [draft.id],
        );
        await client.query(
          `UPDATE outbox_messages
              SET status = 'FAILED', last_error = 'BOT_RESUMED'
            WHERE chat_key = $1
              AND status = 'PENDING'
              AND kind IN ('AGENT_BOT_REPLY', 'HANDOFF_NOTICE')`,
          [draft.chat_key],
        );
        await client.query(
          `INSERT INTO ai_decision_logs
             (draft_id, chat_key, mode, model_name, input_turn_count, last_turn_id, raw_output, action, latency_ms, degraded)
           VALUES ($1, $2, 'AGENTIC', 'owner_resume', 0, $3, '{"event":"BOT_RESUMED"}'::jsonb, 'BOT_RESUMED', 0, FALSE)`,
          [draft.id, draft.chat_key, currentWatermark],
        );
        return row;
      });
      publish(sse, 'hitl.updated', { id: updated.id, ts: new Date().toISOString() });
      res.json({ draft: updated });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
