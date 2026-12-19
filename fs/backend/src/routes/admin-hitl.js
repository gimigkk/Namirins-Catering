import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import express from 'express';
import Joi from 'joi';
import {
  isSlotBeforeCutoff,
  normalizeTargetSlots,
  todayWibDate,
  wibParts,
} from '../services/hitl.js';

const OPEN_STATUSES = new Set(['DRAFT_PENDING', 'PROCESSING_DEGRADED']);
const ACTIONS = [
  'APPLY_SKIP',
  'CANCEL_SKIP',
  'UPDATE_DIETARY',
  'RENEW_PACKAGE',
  'QUERY_ONLY',
  'ESCALATE_OWNER',
  'CUTOFF_REJECTED',
  'DEGRADED_MANUAL',
  'CLARIFY',
  'NEEDS_REVIEW_CLARIFY',
  'COMPENSATE_QUOTA',
  'CANCEL_PORTION_ONLY',
  'LOG_ESCALATION_ONLY',
];
const URGENT_RESOLUTIONS = ['COMPENSATE_QUOTA', 'CANCEL_PORTION_ONLY', 'LOG_ESCALATION_ONLY'];
const CUSTOMER_ACTIONS = new Set([
  'APPLY_SKIP',
  'CANCEL_SKIP',
  'UPDATE_DIETARY',
  'RENEW_PACKAGE',
  'COMPENSATE_QUOTA',
  'CANCEL_PORTION_ONLY',
]);
const SLOT_MUTATION_ACTIONS = new Set([
  'APPLY_SKIP',
  'CANCEL_SKIP',
  'RENEW_PACKAGE',
  'COMPENSATE_QUOTA',
  'CANCEL_PORTION_ONLY',
]);
const FOLLOWUP_ACTIONS = new Set([
  'CUTOFF_REJECTED',
  'DEGRADED_MANUAL',
  'CLARIFY',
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
  CLARIFY: 'Klarifikasi Tanggal & Sesi',
  NEEDS_REVIEW_CLARIFY: 'Klarifikasi Tanggal & Sesi',
  COMPENSATE_QUOTA: 'Kompensasi Kuota',
  CANCEL_PORTION_ONLY: 'Batalkan Porsi Tanpa Kompensasi',
  LOG_ESCALATION_ONLY: 'Catat Eskalasi Saja',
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

const slotSchema = Joi.object({
  date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
      ? value
      : helpers.error('any.invalid');
  }).required(),
  session: Joi.string().valid('morning', 'afternoon', 'both').required(),
});

const overrideSchema = Joi.object({
  action: Joi.string().valid(...ACTIONS),
  target_slots: Joi.array().items(slotSchema).max(100),
  package_id: Joi.string().trim().min(1).max(64),
  dietary_notes: Joi.string().allow('', null).max(4000),
  allergens: Joi.array().items(Joi.string().trim().min(1).max(80)).max(50),
  compensation_quota: Joi.number().integer().min(0).max(100),
  urgent_resolution: Joi.string().valid(...URGENT_RESOLUTIONS),
  note: Joi.string().allow('', null).max(2000),
});

const approveSchema = Joi.object({
  expected_version: Joi.number().integer().min(1).required(),
  override_payload: overrideSchema.default({}),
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
  let status = Number.isInteger(error?.status) ? error.status : 500;
  if (status === 500 && error?.code === '22P02') status = 400;
  const safe = status < 500;
  const code = safe && typeof error?.code === 'string'
    ? error.code
    : (status === 400 ? 'INVALID_IDENTIFIER' : 'INTERNAL_ERROR');
  const message = safe && typeof error?.message === 'string' && error.message
    ? error.message
    : 'Terjadi kesalahan pada server.';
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

function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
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
    draft.title = 'Dugaan bahaya makanan';
    draft.subtitle = 'Bot dibungkam untuk chat ini sampai Admin menangani langsung.';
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
      WHERE s.id = $1`,
    [subscriptionId],
  );
  return row || null;
}

async function getActiveSubscription(client, customerId) {
  const { rows: [row] } = await client.query(
    `SELECT s.id, s.customer_id, s.package_id,
            p.delivery_days, p.sessions_allowed
       FROM subscriptions s
       JOIN packages p ON p.id = s.package_id
      WHERE s.customer_id = $1 AND s.status = 'ACTIVE'
      ORDER BY s.created_at DESC
      LIMIT 1
      FOR UPDATE OF s`,
    [customerId],
  );
  return row || null;
}

async function insertFreeDeliveries(client, {
  subscriptionId,
  customerId,
  packageRow,
  count,
  source,
}) {
  if (count <= 0) return [];
  const allowedDays = new Set(
    (packageRow.delivery_days ?? [1, 2, 3, 4, 5, 6])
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
  let maxSlot = null;
  for (const row of active) {
    const date = toIsoDate(row.delivery_date);
    if (!date) continue;
    occupied.add(`${date}|${row.session}`);
    const slot = { date, session: row.session };
    if (!maxSlot || compareSlots(slot, maxSlot) > 0) maxSlot = slot;
  }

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
      if (occupied.has(key)) continue;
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

async function applySkipSlots(client, customerId, slots) {
  let mutated = false;
  for (const slot of slots) {
    const delivery = await findDeliveryForUpdate(client, customerId, slot);
    if (!delivery || delivery.status !== 'SCHEDULED') continue;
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
      count: 1,
      source: 'HITL_WA',
    });
    mutated = true;
  }
  return mutated;
}

async function cancelSkipSlots(client, customerId, slots) {
  let mutated = false;
  for (const slot of slots) {
    if (!isSlotBeforeCutoff(slot.date, slot.session)) {
      throw httpError(409, 'CUTOFF_EXCEEDED', 'Batas waktu pembatalan skip sudah terlewat.');
    }
    const delivery = await findDeliveryForUpdate(client, customerId, slot);
    if (!delivery || delivery.status !== 'SKIPPED') continue;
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
    if (!tail) {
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
    mutated = true;
  }
  return mutated;
}

async function cancelPortionSlots(client, customerId, slots) {
  let mutated = false;
  for (const slot of slots) {
    const delivery = await findDeliveryForUpdate(client, customerId, slot);
    if (!delivery || delivery.status !== 'SCHEDULED') continue;
    await client.query(
      `UPDATE catering_deliveries
          SET status = 'CANCELLED', source = 'HITL_WA', updated_at = NOW()
        WHERE id = $1`,
      [delivery.id],
    );
    mutated = true;
  }
  return mutated;
}

async function updateDietary(client, customerId, override, draft) {
  const notes = override.dietary_notes !== undefined ? override.dietary_notes : draft.dietary_notes;
  const allergens = Array.isArray(override.allergens)
    ? override.allergens
    : (Array.isArray(draft.allergens) ? draft.allergens : []);
  await client.query(
    `UPDATE users
        SET dietary_notes = $1, allergens = $2, updated_at = NOW()
      WHERE id = $3`,
    [notes ?? '', allergens, customerId],
  );
}

async function renewPackage(client, {
  customerId,
  adminId,
  override,
  packageId,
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
    count: Number(pack.meals_included),
    source: 'HITL_WA',
  });
  void override;
}

function receiptBody(action) {
  if (action === 'APPLY_SKIP') {
    return 'Halo kak, permintaan skip makan sudah dikonfirmasi Admin. Terima kasih.';
  }
  if (action === 'CANCEL_SKIP') {
    return 'Halo kak, pembatalan skip sudah dikonfirmasi Admin. Terima kasih.';
  }
  if (action === 'UPDATE_DIETARY') {
    return 'Halo kak, catatan alergi dan pantangan sudah diperbarui Admin. Terima kasih.';
  }
  if (action === 'RENEW_PACKAGE') {
    return 'Halo kak, perpanjangan paket sudah diaktifkan Admin. Terima kasih.';
  }
  if (action === 'COMPENSATE_QUOTA' || action === 'CANCEL_PORTION_ONLY') {
    return 'Halo kak, laporan porsi makan kakak sudah ditangani Admin. Terima kasih.';
  }
  return 'Halo kak, permintaan kakak sudah dikonfirmasi Admin. Terima kasih.';
}

export function createAdminHitlRouter({ db, guards, sse } = {}) {
  if (!db) throw new Error('Admin HITL router requires db.');
  if (!guards?.requireAdmin) throw new Error('Admin HITL router requires guards.requireAdmin.');
  const router = express.Router();
  router.use(guards.requireAdmin);

  router.get('/', async (_req, res) => {
    try {
      const { rows } = await db.query(
        `SELECT d.*, u.full_name AS customer_name, u.phone AS customer_phone
           FROM hitl_drafts d
           LEFT JOIN users u ON u.id = d.customer_id
          WHERE d.status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED', 'APPROVED', 'REJECTED')
          ORDER BY CASE WHEN d.status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED') THEN 0 ELSE 1 END ASC,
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
        if (Number(draft.last_turn_id) < Number(watermark?.max_id ?? 0)) {
          throw staleError(draft);
        }

        const rawAction = override.action || draft.ai_action;
        let action = rawAction;
        if (action === 'ESCALATE_OWNER' && override.urgent_resolution) {
          action = override.urgent_resolution;
        }
        const targetSlots = normalizeTargetSlots(
          override.target_slots !== undefined ? override.target_slots : draft.target_slots,
        );
        if (CUSTOMER_ACTIONS.has(action) && !draft.customer_id) {
          throw httpError(409, 'CUSTOMER_REQUIRED', 'Draf belum terhubung ke pelanggan.');
        }
        if (SLOT_MUTATION_ACTIONS.has(action) && draft.customer_id) {
          await client.query(
            "SELECT pg_advisory_xact_lock(hashtext('cust:' || $1::text))",
            [draft.customer_id],
          );
        }

        let manifestMutated = false;
        if (action === 'APPLY_SKIP') {
          manifestMutated = await applySkipSlots(client, draft.customer_id, targetSlots);
        } else if (action === 'CANCEL_SKIP') {
          manifestMutated = await cancelSkipSlots(client, draft.customer_id, targetSlots);
        } else if (action === 'UPDATE_DIETARY') {
          await updateDietary(client, draft.customer_id, override, draft);
        } else if (action === 'RENEW_PACKAGE') {
          await renewPackage(client, {
            customerId: draft.customer_id,
            adminId,
            override,
            packageId: override.package_id,
          });
          manifestMutated = true;
        } else if (action === 'COMPENSATE_QUOTA' || action === 'CANCEL_PORTION_ONLY') {
          const cancelled = await cancelPortionSlots(client, draft.customer_id, targetSlots);
          manifestMutated = cancelled;
          if (action === 'COMPENSATE_QUOTA') {
            const count = override.compensation_quota ?? 1;
            if (count > 0) {
              const subscription = await getActiveSubscription(client, draft.customer_id);
              if (!subscription) {
                throw httpError(409, 'NO_ACTIVE_SUBSCRIPTION', 'Pelanggan tidak memiliki langganan aktif.');
              }
              await insertFreeDeliveries(client, {
                subscriptionId: subscription.id,
                customerId: draft.customer_id,
                packageRow: subscription,
                count,
                source: 'HITL_WA',
              });
              manifestMutated = true;
            }
          }
        }

        await client.query(
          `UPDATE chat_messages
              SET consumed_by_draft_id = $1
            WHERE chat_key = $2 AND consumed_by_draft_id IS NULL`,
          [draft.id, draft.chat_key],
        );

        const dietaryNotes = override.dietary_notes !== undefined
          ? (override.dietary_notes ?? '')
          : draft.dietary_notes;
        const allergens = Array.isArray(override.allergens)
          ? override.allergens
          : (Array.isArray(draft.allergens) ? draft.allergens : []);
        const { rows: [updated] } = await client.query(
          `UPDATE hitl_drafts
              SET status = 'APPROVED',
                  resolved_by = $1,
                  resolved_at = NOW(),
                  updated_at = NOW(),
                  target_slots = $2::jsonb,
                  dietary_notes = $3,
                  allergens = $4::text[]
            WHERE id = $5
            RETURNING *`,
          [adminId, JSON.stringify(targetSlots), dietaryNotes, allergens, draft.id],
        );

        if (sendReceipt !== false) {
          await client.query(
            `INSERT INTO outbox_messages
               (chat_key, wa_chat_id, body, kind, record_as_bot_turn, status, next_retry_at)
             VALUES ($1, $2, $3, 'APPROVE_RECEIPT', TRUE, 'PENDING', NOW())`,
            [draft.chat_key, draft.wa_chat_id, receiptBody(action)],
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
        await client.query(
          `UPDATE chat_messages
              SET consumed_by_draft_id = $1
            WHERE chat_key = $2 AND consumed_by_draft_id IS NULL`,
          [draft.id, draft.chat_key],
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
      if (!/^[0-9]{10,15}$/.test(normalizedPhone)) {
        throw httpError(400, 'INVALID_PHONE', 'Nomor telepon tidak valid.', {
          fields: ['phone'],
        });
      }

      const updated = await withTransaction(db, async (client) => {
        const draft = await lockDraft(client, id);
        const { rows: [existing] } = await client.query(
          'SELECT id, role, phone, full_name FROM users WHERE phone = $1',
          [normalizedPhone],
        );
        let customer = existing;
        if (customer && customer.role !== 'STUDENT') {
          throw httpError(409, 'PHONE_IN_USE', 'Nomor telepon sudah digunakan oleh akun non-pelanggan.');
        }
        if (!customer) {
          const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12);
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
        const { rows: [row] } = await client.query(
          `UPDATE hitl_drafts
              SET customer_id = $1, updated_at = NOW()
            WHERE id = $2
            RETURNING *`,
          [customer.id, draft.id],
        );
        return row;
      });
      res.json({ draft: updated });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
