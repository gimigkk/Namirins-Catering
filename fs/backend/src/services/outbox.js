import { paymentDestination } from './payment-notice.js';

const BATCH_SIZE = 20;
const MAX_ATTEMPTS = 8;
const BASE_BACKOFF_MS = 30_000;
const MAX_BACKOFF_MS = 3_600_000;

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

const retryAt = (attempts) => new Date(Date.now() + Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * (2 ** (attempts - 1))));

export function createOutboxWorker({ db, ae, logger } = {}) {
  let timer = null;
  let running = null;
  let stopping = false;

  async function recordFailure(client, { id, attempts }, error) {
    const lastError = String(error?.message || error).slice(0, 1000);
    if (attempts >= MAX_ATTEMPTS) {
      await client.query(
        "UPDATE outbox_messages SET attempts = $1, status = 'FAILED', last_error = $2 WHERE id = $3",
        [attempts, lastError, id],
      );
    } else {
      await client.query(
        'UPDATE outbox_messages SET attempts = $1, last_error = $2, next_retry_at = $3 WHERE id = $4',
        [attempts, lastError, retryAt(attempts), id],
      );
    }
  }

  // Commit the attempt before sending, so a crash or failed bookkeeping can never resend forever.
  // The backoff doubles as a lease: other workers cannot pick the message while it is in flight.
  function claimNext(afterId) {
    return withTransaction(db, async (client) => {
      const { rows: [row] } = await client.query(
        `SELECT id, chat_key, wa_chat_id, body, kind, record_as_bot_turn, attempts
         FROM outbox_messages
         WHERE status = 'PENDING' AND next_retry_at <= NOW() AND id > $2
           AND (kind = 'ADMIN_MANUAL' OR NOT EXISTS (
             SELECT 1 FROM hitl_drafts WHERE chat_key = outbox_messages.chat_key AND owner_takeover
           ))
         ORDER BY id ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [1, afterId],
      );
      if (!row) return null;
      const attempts = Number(row.attempts || 0);
      if (attempts >= MAX_ATTEMPTS) {
        await recordFailure(client, { id: row.id, attempts }, 'SEND_INTERRUPTED');
        return { ...row, exhausted: true };
      }
      await client.query(
        'UPDATE outbox_messages SET attempts = $1, last_error = $2, next_retry_at = $3 WHERE id = $4',
        [attempts + 1, 'SEND_INTERRUPTED', retryAt(attempts + 1), row.id],
      );
      return { ...row, attempts: attempts + 1 };
    });
  }

  // The chat lock is held until the send is recorded, so a takeover commits either before it or after it.
  async function mayReply(client, row) {
    const { rows: [lock] } = await client.query(
      'SELECT pg_try_advisory_xact_lock(hashtext($1)) AS acquired', [row.chat_key],
    );
    if (!lock.acquired) return false;
    const hold = await client.query(
      'SELECT id FROM hitl_drafts WHERE chat_key = $1 AND owner_takeover', [row.chat_key],
    );
    return hold.rows.length === 0;
  }

  async function recordSent(client, row, chatId, wamid, note = null) {
    await client.query(
      `UPDATE outbox_messages
       SET status = 'SENT', sent_wamid = $1, sent_at = NOW(), last_error = $4, wa_chat_id = $3
       WHERE id = $2`,
      [wamid, row.id, chatId, note],
    );
    if (row.record_as_bot_turn) {
      await client.query(
        `INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at)
         VALUES ($1, $2, $3, 'bot', $4, NOW())
         ON CONFLICT (wamid) DO NOTHING`,
        [row.chat_key, row.wa_chat_id, wamid, row.body],
      );
    }
  }

  /** Returns false when the message must wait, true once its outcome is recorded. */
  async function deliver(row) {
    let deliveredTo = null;
    try {
      return await withTransaction(db, async (client) => {
        if (row.kind !== 'ADMIN_MANUAL' && !await mayReply(client, row)) {
          await client.query(
            'UPDATE outbox_messages SET attempts = attempts - 1, last_error = NULL, next_retry_at = NOW() WHERE id = $1',
            [row.id],
          );
          return false;
        }
        const paymentAlert = row.kind === 'ADMIN_MANUAL' && row.chat_key.startsWith('payment:');
        const chatId = paymentAlert ? await paymentDestination(client, ae, row) : row.wa_chat_id;
        if (paymentAlert && !chatId) {
          await client.query(
            "UPDATE outbox_messages SET status = 'FAILED', last_error = 'PROOF_SUPERSEDED' WHERE id = $1",
            [row.id],
          );
          return true;
        }
        const result = await ae.sendWaMessage({ chatId, text: row.body, sendSeen: !paymentAlert });
        deliveredTo = chatId;
        await recordSent(client, row, chatId, result?.wamid ?? null);
        return true;
      });
    } catch (error) {
      if (deliveredTo === null) throw error;
      // The customer already has this message: record that on its own, even without a storable receipt.
      const note = `RECEIPT_NOT_STORED: ${error?.message || error}`.slice(0, 1000);
      await withTransaction(db, (client) => recordSent(client, row, deliveredTo, null, note));
      return true;
    }
  }

  async function drain() {
    let processed = 0;
    let lastId = 0;
    for (let taken = 0; taken < BATCH_SIZE && !stopping; taken += 1) {
      const row = await claimNext(lastId);
      if (!row) break;
      lastId = row.id;
      if (row.exhausted) continue;
      try {
        if (await deliver(row)) processed += 1;
      } catch (error) {
        processed += 1;
        await recordFailure(db, row, error);
        logger?.warn?.(`Outbox message ${row.id} failed on attempt ${row.attempts}.`);
      }
    }
    return processed;
  }

  async function runOnce() {
    if (running) return 0;
    running = drain();
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  function start(intervalMs = 5000) {
    if (timer) return;
    stopping = false;
    const tick = () => {
      runOnce().catch((error) => {
        logger?.error?.(`Outbox worker run failed: ${error?.message || error}`);
      });
    };
    timer = globalThis.setInterval(tick, intervalMs);
    timer.unref?.();
    tick();
  }

  /** Resolves once the message being sent, if any, is recorded. The rest stays queued. */
  async function stop() {
    stopping = true;
    globalThis.clearInterval(timer);
    timer = null;
    await running?.catch(() => {});
  }

  return { runOnce, start, stop };
}
