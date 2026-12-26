import { activeFaqs } from '../services/faqs.js';
import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import Joi from 'joi';
import { computeValidationWarnings } from '../services/hitl.js';
import { listMenuItems, loadTodayAndUpcomingMenus } from '../services/menus.js';
import { parseCutoffConfigRow } from '../services/skip-cutoffs.js';
import { todayWib } from '../services/wib.js';
import { receiveWhatsAppLink } from './google.js';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_ALIASES = {
  MON: 0, MONDAY: 0, SEN: 0, SENIN: 0, '1': 0,
  TUE: 1, TUESDAY: 1, SEL: 1, SELASA: 1, '2': 1,
  WED: 2, WEDNESDAY: 2, RAB: 2, RABU: 2, '3': 2,
  THU: 3, THURSDAY: 3, KAM: 3, KAMIS: 3, '4': 3,
  FRI: 4, FRIDAY: 4, JUM: 4, JUMAT: 4, '5': 4,
  SAT: 5, SATURDAY: 5, SAB: 5, SABTU: 5, '6': 5,
  SUN: 6, SUNDAY: 6, MIN: 6, MINGGU: 6, '7': 6,
};

const slotSchema = Joi.object({
  date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  session: Joi.string().valid('morning', 'afternoon').required(),
});

const chatTurnSchema = Joi.object({
  wamid: Joi.string().max(160).required(),
  chat_key: Joi.string().max(64).required(),
  wa_chat_id: Joi.string().max(80).required(),
  sender_role: Joi.string().valid('user', 'admin').required(),
  body: Joi.string().allow('').required(),
  media_mime: Joi.string().max(64).allow(null).default(null),
  sent_at: Joi.date().iso().required(),
}).unknown(true);

const ingestSchema = Joi.object({
  chat_key: Joi.string().max(64).required(),
  wa_chat_id: Joi.string().max(80).required(),
  last_turn_id: Joi.number().integer().min(1).max(Number.MAX_SAFE_INTEGER).required(),
  mode: Joi.string().uppercase().valid('PASSIVE', 'AGENTIC').required(),
  degraded: Joi.boolean().default(false),
  model_name: Joi.string().max(64).required(),
  latency_ms: Joi.number().integer().min(0).max(2147483647).required(),
  decision: Joi.object({
    action: Joi.string().trim().min(1).max(32).required(),
    target_slots: Joi.array().items(slotSchema).default([]),
    rejected_slots: Joi.array().items(slotSchema).default([]),
    session: Joi.string().max(16).allow(null, '').default('unspecified'),
    package_tier: Joi.string().max(32).allow(null, '').default('unspecified'),
    dietary_notes: Joi.string().allow(null, '').default(null),
    allergens: Joi.array().items(Joi.string().trim().min(1).max(64)).default([]),
    risk_flag: Joi.string().max(24).allow(null, '').default('SAFE_AUTOMATED'),
    confidence: Joi.number().min(0).max(1).allow(null).default(null),
    abstained: Joi.boolean().default(false),
    cutoff_blocked: Joi.boolean().default(false),
    raw_json: Joi.object().unknown(true).allow(null).default({}),
  }).required(),
  agent_reply_text: Joi.string().allow(null, '').default(null),
}).unknown(true);

const statusEventSchema = Joi.object({
  session: Joi.string().max(64).required(),
  status: Joi.string().max(64).required(),
  me_phone: Joi.string().max(32).allow(null, '').default(null),
  detail: Joi.any().default(null),
}).unknown(true);

function jsonb(value) {
  return JSON.stringify(value ?? null);
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function toDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function wibParts(value) {
  const d = new Date(toDate(value).getTime() + WIB_OFFSET_MS);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour,
    minute,
    second: d.getUTCSeconds(),
    weekday: (d.getUTCDay() + 6) % 7,
    minutes: hour * 60 + minute,
  };
}

function formatWib(value) {
  const p = wibParts(value);
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

function parseHhmm(raw) {
  const text = String(raw ?? '').trim();
  if (text === '24:00') return 1440;
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function ruleMatches(value, rule) {
  if (!rule || typeof rule !== 'object' || rule.enabled === false) return false;
  const days = new Set();
  if (Array.isArray(rule.days)) {
    for (const item of rule.days) {
      const key = String(item ?? '').trim().toUpperCase();
      if (key in DAY_ALIASES) days.add(DAY_ALIASES[key]);
    }
  }
  if (days.size === 0) return false;
  const start = parseHhmm(rule.start);
  const end = parseHhmm(rule.end);
  if (start === null || end === null) return false;
  const p = wibParts(value);
  const yesterday = (p.weekday + 6) % 7;
  if (start === end) return days.has(p.weekday);
  if (start < end) return days.has(p.weekday) && p.minutes >= start && p.minutes < end;
  return (days.has(p.weekday) && p.minutes >= start) || (days.has(yesterday) && p.minutes < end);
}

function resolveActiveMode(override, schedule, at) {
  const mode = String(override || 'PASSIVE').trim().toUpperCase();
  if (mode === 'AGENTIC' || mode === 'PASSIVE') return mode;
  if (mode === 'AUTO') {
    const rules = Array.isArray(schedule) ? schedule : [];
    return rules.some((rule) => ruleMatches(at, rule)) ? 'AGENTIC' : 'PASSIVE';
  }
  return 'PASSIVE';
}

async function ownerHold(client, chatKey) {
  const { rows } = await client.query(
    'SELECT id FROM hitl_drafts WHERE chat_key = $1 AND owner_takeover', [chatKey],
  );
  return rows.length > 0;
}

async function loadRuntime(client, at) {
  const { rows } = await client.query(
    "SELECT key, value FROM app_config WHERE key IN ('bot_mode_override', 'bot_schedule', 'skip_cutoffs', 'bot_faqs')",
  );
  const config = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const schedule = parseJson(config.bot_schedule, []);
  const botSchedule = Array.isArray(schedule) ? schedule : [];
  const [{ today_menu, upcoming_menus }, pkgResult, activeMenuItems] = await Promise.all([
    loadTodayAndUpcomingMenus(client, todayWib(at), 7),
    client.query(
      `SELECT code, name, tier, meals_included, sessions_allowed, delivery_days, price_idr
       FROM packages WHERE is_active = TRUE ORDER BY price_idr, code`,
    ),
    listMenuItems(client, { includeInactive: false }),
  ]);
  const menu_catalog = (activeMenuItems ?? []).map((item) => ({
    name: item.name,
    category: item.category,
    description: item.description,
    allergens: Array.isArray(item.allergens) ? item.allergens : [],
  }));
  return {
    bot_schedule: botSchedule,
    active_mode: resolveActiveMode(config.bot_mode_override, botSchedule, at),
    context_doc: {
      faqs: activeFaqs(config.bot_faqs),
      today_menu,
      upcoming_menus,
      menu_catalog,
      skip_cutoffs: parseCutoffConfigRow(config.skip_cutoffs),
      packages: pkgResult?.rows ?? [],
    },
  };
}

async function loadTurns(client, chatKey) {
  const { rows } = await client.query(
    `SELECT id, sender_role, body, sent_at FROM (
       SELECT id, sender_role, body, sent_at
       FROM chat_messages
       WHERE chat_key = $1 AND consumed_by_draft_id IS NULL
         AND sent_at >= NOW() - INTERVAL '12 hours'
       ORDER BY id DESC
       LIMIT 12
     ) window_rows
     ORDER BY id ASC`,
    [chatKey],
  );
  return rows.map((row) => ({
    role: row.sender_role,
    content: row.body,
    timestamp: formatWib(row.sent_at),
  }));
}

async function loadDossier(client, chatKey) {
  const { rows } = await client.query(
    `SELECT u.id, u.full_name, u.dorm_cluster, u.dietary_notes, u.allergens,
       (SELECT COUNT(*)::int
        FROM catering_deliveries d
        JOIN subscriptions s ON s.id = d.subscription_id
        WHERE d.customer_id = u.id AND d.status = 'SCHEDULED' AND s.status = 'ACTIVE') AS remaining_quota
     FROM users u
     WHERE u.phone = $1`,
    [chatKey],
  );
  const customer = rows[0];
  if (!customer) {
    return {
      registered: false,
      customer_id: null,
      full_name: null,
      dorm_cluster: null,
      dietary_notes: '',
      allergens: [],
      remaining_quota: 0,
      upcoming_deliveries: [],
    };
  }
  const { rows: deliveries } = await client.query(
    `SELECT to_char(delivery_date, 'YYYY-MM-DD') AS date, session, status
     FROM catering_deliveries
     WHERE customer_id = $1 AND status IN ('SCHEDULED', 'SKIPPED')
       AND delivery_date >= (NOW() AT TIME ZONE 'Asia/Jakarta')::date
     ORDER BY delivery_date ASC, CASE session WHEN 'morning' THEN 1 ELSE 2 END ASC
     LIMIT 10`,
    [customer.id],
  );
  return {
    registered: true,
    customer_id: customer.id,
    full_name: customer.full_name,
    dorm_cluster: customer.dorm_cluster,
    dietary_notes: customer.dietary_notes ?? '',
    allergens: Array.isArray(customer.allergens) ? customer.allergens : [],
    remaining_quota: Number(customer.remaining_quota) || 0,
    upcoming_deliveries: deliveries.map((row) => ({
      date: typeof row.date === 'string' ? row.date : formatWib(row.date).slice(0, 10),
      session: row.session,
      status: row.status,
    })),
  };
}

async function withTransaction(db, fn) {
  if (typeof db?.connect !== 'function') return fn(db);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original failure.
    }
    throw error;
  } finally {
    client.release?.();
  }
}

function invalidBody(res, error) {
  return res.status(400).json({
    error: {
      code: 'INVALID_REQUEST',
      message: 'Data permintaan tidak valid.',
      details: { fields: error.details.map((detail) => detail.path.join('.')).join(', ') },
    },
  });
}

function sameSecret(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected.length === 0) return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function createInternalRouter({ db, config, sse } = {}) {
  const router = express.Router();

  router.use((req, res, next) => {
    if (!sameSecret(req.get('X-Internal-Api-Key'), config?.internalApiKey)) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Kunci internal API tidak valid.', details: {} },
      });
      return;
    }
    next();
  });

  router.post('/auth/google/whatsapp', async (req, res) => {
    const { error, value } = Joi.object({
      token: Joi.string().pattern(/^[A-Za-z0-9_-]{32}$/).required(),
      phone: Joi.string().pattern(/^62\d{8,13}$/).required(),
      wamid: Joi.string().trim().max(512).required(),
    }).required().validate(req.body);
    if (error) return invalidBody(res, error);
    await receiveWhatsAppLink(db, value);
    res.json({ ok: true });
  });

  router.post('/chat/turns', async (req, res) => {
    const { error, value } = chatTurnSchema.validate(req.body, { abortEarly: false });
    if (error) return invalidBody(res, error);

    const sentAt = value.sent_at;
    let duplicate = false;
    let turnId;
    let turnAt = sentAt;

    const { inserted, held, reviewId } = await withTransaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [value.chat_key]);
      const inserted = await client.query(
        `INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, media_mime, sent_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (wamid) DO NOTHING
         RETURNING id`,
        [value.chat_key, value.wa_chat_id, value.wamid, value.sender_role, value.body, value.media_mime, sentAt],
      );
      const held = await ownerHold(client, value.chat_key);
      if (!held || !inserted.rows.length) return { inserted, held };

      // Held chats bypass inference. Advance the review here, preserving the escalation.
      const { rows: [open] } = await client.query(
        `UPDATE hitl_drafts SET last_turn_id = $2, version = version + 1, updated_at = NOW()
         WHERE chat_key = $1 AND status IN ('DRAFT_PENDING','PROCESSING_DEGRADED') RETURNING id`,
        [value.chat_key, inserted.rows[0].id],
      );
      if (open || value.sender_role !== 'user') return { inserted, held, reviewId: open?.id };
      const { rows: [manual] } = await client.query(
        `INSERT INTO hitl_drafts (chat_key, wa_chat_id, customer_id, status, last_turn_id, ai_action)
         SELECT chat_key, $2, customer_id, 'DRAFT_PENDING', $3, 'DEGRADED_MANUAL'
         FROM hitl_drafts WHERE chat_key = $1 AND owner_takeover RETURNING id`,
        [value.chat_key, value.wa_chat_id, inserted.rows[0].id],
      );
      return { inserted, held, reviewId: manual.id };
    });
    if (reviewId) sse?.publish?.('hitl.updated', { id: reviewId, ts: new Date().toISOString() });
    if (inserted.rows.length > 0) {
      turnId = Number(inserted.rows[0].id);
    } else {
      duplicate = true;
      const existing = await db.query('SELECT id, sent_at FROM chat_messages WHERE wamid = $1', [value.wamid]);
      if (existing.rows.length === 0) throw new Error('Duplicate wamid lookup returned no row.');
      turnId = Number(existing.rows[0].id);
      turnAt = toDate(existing.rows[0].sent_at);
    }

    const runtime = await loadRuntime(db, turnAt);
    const turns = await loadTurns(db, value.chat_key);
    const customerDossier = await loadDossier(db, value.chat_key);

    res.json({
      duplicate,
      owner_takeover: held,
      turn_id: turnId,
      active_mode: runtime.active_mode,
      bot_schedule: runtime.bot_schedule,
      clock_wib: formatWib(turnAt),
      turns,
      customer_dossier: customerDossier,
      context_doc: runtime.context_doc,
    });
  });

  router.post('/hitl/ingest', async (req, res) => {
    const { error, value } = ingestSchema.validate(req.body, { abortEarly: false });
    if (error) return invalidBody(res, error);

    const {
      chat_key: chatKey,
      wa_chat_id: waChatId,
      last_turn_id: lastTurnId,
      mode,
      degraded,
      model_name: modelName,
      latency_ms: latencyMs,
      decision,
      agent_reply_text: agentReplyText,
    } = value;

    const outcome = await withTransaction(db, async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [chatKey]);

      const { rows: [watermark] } = await client.query(
        `SELECT MAX(id) AS max_id
         FROM chat_messages
         WHERE chat_key = $1 AND consumed_by_draft_id IS NULL AND sender_role <> 'bot'`,
        [chatKey],
      );
      const maxTurnId = watermark?.max_id == null ? 0 : Number(watermark.max_id);
      if (lastTurnId !== maxTurnId) return { ignored_stale: true };
      // Every processed turn leaves a decision log, so a second ingest of it is an AE retry.
      const { rows: processed } = await client.query(
        'SELECT 1 FROM ai_decision_logs WHERE chat_key = $1 AND last_turn_id >= $2 LIMIT 1',
        [chatKey, lastTurnId],
      );
      if (processed.length) return { ignored_stale: true };

      const { rows: [openDraft] } = await client.query(
        `SELECT id, customer_id, status, version, target_slots, ai_action, retraction_hint, validation_warnings
         FROM hitl_drafts
         WHERE chat_key = $1 AND status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED')
         FOR UPDATE`,
        [chatKey],
      );

      if (await ownerHold(client, chatKey)) return { ignored_stale: true };
      const { rows: [customer] } = await client.query(
        "SELECT id FROM users WHERE phone = $1 AND role = 'STUDENT'", [chatKey],
      );
      // The customer an admin linked by hand wins over the chat number.
      const customerId = openDraft?.customer_id ?? customer?.id ?? null;
      const action = decision.action;
      const takeOver = action === 'ESCALATE_OWNER';
      let draft = null;
      let warnings = [];
      let publish = false;

      if (mode === 'PASSIVE' && action === 'QUERY_ONLY') {
        if (openDraft) {
          const { rows: [updated] } = await client.query(
            `UPDATE hitl_drafts
             SET retraction_hint = TRUE, last_turn_id = $2, version = version + 1, updated_at = NOW()
             WHERE id = $1
             RETURNING id, status, version`,
            [openDraft.id, lastTurnId],
          );
          draft = updated;
          warnings = parseJson(openDraft.validation_warnings, []);
          if (!Array.isArray(warnings)) warnings = [];
          publish = true;
        }
      } else {
        const computed = await computeValidationWarnings(client, {
          customerId,
          targetSlots: decision.target_slots ?? [],
          lastTurnId,
        });
        warnings = Array.isArray(computed) ? computed : [];

        const status = degraded || action === 'DEGRADED_MANUAL' ? 'PROCESSING_DEGRADED' : 'DRAFT_PENDING';
        const session = decision.session || 'unspecified';
        const tier = decision.package_tier || 'unspecified';
        const riskFlag = decision.risk_flag || 'SAFE_AUTOMATED';
        const dietaryNotes = decision.dietary_notes ?? null;
        const allergens = decision.allergens ?? [];
        const confidence = decision.confidence ?? null;
        const targetSlots = jsonb(decision.target_slots ?? []);
        const rejectedSlots = jsonb(decision.rejected_slots ?? []);
        const warningsJson = jsonb(warnings);

        if (openDraft) {
          // An allergy still waiting for review stays when the newest messages no longer mention it.
          const { rows: [updated] } = await client.query(
            `UPDATE hitl_drafts
             SET wa_chat_id = $1, customer_id = $2, status = $3, version = version + 1,
                 last_turn_id = $4, ai_action = $5, target_slots = $6::jsonb, rejected_slots = $7::jsonb,
                 target_session = $8, package_tier = $9, dietary_notes = COALESCE($10, dietary_notes),
                 allergens = CASE WHEN $10::text IS NULL THEN allergens ELSE $11::text[] END,
                 risk_flag = $12, confidence = $13, retraction_hint = FALSE,
                 validation_warnings = $14::jsonb, owner_takeover = owner_takeover OR $16, updated_at = NOW()
             WHERE id = $15
             RETURNING id, status, version`,
            [
              waChatId, customerId, status, lastTurnId, action, targetSlots, rejectedSlots,
              session, tier, dietaryNotes, allergens, riskFlag, confidence, warningsJson, openDraft.id, takeOver,
            ],
          );
          draft = updated;
        } else {
          const { rows: [inserted] } = await client.query(
            `INSERT INTO hitl_drafts
               (chat_key, wa_chat_id, customer_id, status, version, last_turn_id, ai_action,
                target_slots, rejected_slots, target_session, package_tier, dietary_notes,
                allergens, risk_flag, confidence, retraction_hint, validation_warnings, owner_takeover)
             VALUES ($1, $2, $3, $4, 1, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12::text[], $13, $14, FALSE, $15::jsonb, $16)
             RETURNING id, status, version`,
            [
              chatKey, waChatId, customerId, status, lastTurnId, action, targetSlots, rejectedSlots,
              session, tier, dietaryNotes, allergens, riskFlag, confidence, warningsJson, takeOver,
            ],
          );
          draft = inserted;
        }
        publish = true;
      }

      const { rows: [countRow] } = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM chat_messages
         WHERE chat_key = $1 AND consumed_by_draft_id IS NULL
           AND sent_at >= NOW() - INTERVAL '12 hours'`,
        [chatKey],
      );
      const inputTurnCount = Number(countRow?.count) || 0;

      await client.query(
        `INSERT INTO ai_decision_logs
           (draft_id, chat_key, mode, model_name, input_turn_count, last_turn_id,
            raw_output, action, confidence, latency_ms, degraded)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11)`,
        [
          draft?.id ?? openDraft?.id ?? null, chatKey, mode, modelName, inputTurnCount, lastTurnId,
          jsonb(decision.raw_json ?? {}), action, decision.confidence ?? null, latencyMs, Boolean(degraded),
        ],
      );

      if (takeOver && mode === 'AGENTIC' && !degraded &&
          agentReplyText === '[_Saya teruskan ke admin. Mohon ditunggu, ya._]') {
        const turns = await loadTurns(client, chatKey);
        const previous = turns.findLast(turn => turn.role !== 'user');
        if (turns.at(-1)?.role === 'user' && previous?.role === 'bot') {
          await client.query(
            `INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind, record_as_bot_turn)
             VALUES ($1, $2, $3, 'HANDOFF_NOTICE', TRUE)`,
            [chatKey, waChatId, agentReplyText],
          );
        }
      } else if (!takeOver && typeof agentReplyText === 'string' && agentReplyText.length > 0) {
        await client.query(
          `INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind, record_as_bot_turn)
           VALUES ($1, $2, $3, 'AGENT_BOT_REPLY', TRUE)`,
          [chatKey, waChatId, agentReplyText],
        );
      }

      return {
        ignored_stale: false,
        draft_id: draft?.id ?? null,
        draft_status: draft?.status ?? null,
        draft_version: draft ? Number(draft.version) : null,
        validation_warnings: warnings,
        publish,
        publishId: draft?.id ?? openDraft?.id ?? null,
      };
    });

    if (!outcome.ignored_stale) {
      if (outcome.publish) {
        sse?.publish?.('hitl.updated', { id: outcome.publishId, ts: new Date().toISOString() });
      }
      res.json({
        ignored_stale: false,
        draft_id: outcome.draft_id,
        draft_status: outcome.draft_status,
        draft_version: outcome.draft_version,
        validation_warnings: outcome.validation_warnings,
      });
      return;
    }
    res.json({ ignored_stale: true });
  });

  router.get('/chat/pending-episodes', async (_req, res) => {
    const { rows } = await db.query(
      `WITH recent AS (
         SELECT chat_key, wa_chat_id, id, sender_role, sent_at
         FROM chat_messages
         WHERE sent_at >= NOW() - INTERVAL '12 hours'
       ),
       per_chat AS (
         SELECT chat_key,
                MAX(id) FILTER (WHERE sender_role <> 'bot') AS turn_id,
                MAX(sent_at) FILTER (WHERE sender_role <> 'bot') AS last_turn_at
         FROM recent
         GROUP BY chat_key
       )
       SELECT p.chat_key, p.turn_id, p.last_turn_at,
              (SELECT r.wa_chat_id
               FROM recent r
               WHERE r.chat_key = p.chat_key AND r.sender_role <> 'bot'
               ORDER BY r.id DESC
               LIMIT 1) AS wa_chat_id
       FROM per_chat p
       LEFT JOIN hitl_drafts d
         ON d.chat_key = p.chat_key AND d.status IN ('DRAFT_PENDING', 'PROCESSING_DEGRADED')
       LEFT JOIN (
         SELECT chat_key, MAX(last_turn_id) AS last_turn_id
         FROM ai_decision_logs
         GROUP BY chat_key
       ) a ON a.chat_key = p.chat_key
       WHERE p.turn_id IS NOT NULL
         AND p.last_turn_at < NOW() - INTERVAL '5 seconds'
         AND p.turn_id > GREATEST(COALESCE(d.last_turn_id, 0), COALESCE(a.last_turn_id, 0))
       ORDER BY p.last_turn_at ASC`,
    );

    const episodes = [];
    for (const row of rows) {
      const lastTurnAt = toDate(row.last_turn_at);
      const runtime = await loadRuntime(db, lastTurnAt);
      const turns = await loadTurns(db, row.chat_key);
      const customerDossier = await loadDossier(db, row.chat_key);
      episodes.push({
        chat_key: row.chat_key,
        wa_chat_id: row.wa_chat_id,
        turn_id: Number(row.turn_id),
        owner_takeover: await ownerHold(db, row.chat_key),
        active_mode: runtime.active_mode,
        clock_wib: formatWib(lastTurnAt),
        turns,
        customer_dossier: customerDossier,
        context_doc: runtime.context_doc,
      });
    }
    res.json(episodes);
  });

  router.post('/wa/status-event', async (req, res) => {
    const { error, value } = statusEventSchema.validate(req.body, { abortEarly: false });
    if (error) return invalidBody(res, error);

    const payload = {
      session: value.session,
      status: value.status,
      me_phone: value.me_phone || null,
      detail: value.detail ?? null,
    };
    await db.query(
      `INSERT INTO app_config (key, value, updated_at)
       VALUES ('wa_status', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [jsonb(payload)],
    );
    sse?.publish?.('wa.status', { id: payload.status, ts: new Date().toISOString() });
    res.json({ wa_status: payload });
  });

  return router;
}
