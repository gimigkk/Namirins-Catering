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

export function createOutboxWorker({ db, ae, logger } = {}) {
  let timer = null;
  let inFlight = false;

  async function runOnce() {
    if (inFlight) return 0;
    inFlight = true;
    let processed = 0;
    try {
      await withTransaction(db, async (client) => {
        const { rows } = await client.query(
          `SELECT id, chat_key, wa_chat_id, body, kind, record_as_bot_turn, attempts
           FROM outbox_messages
           WHERE status = 'PENDING' AND next_retry_at <= NOW()
             AND (kind = 'ADMIN_MANUAL' OR NOT EXISTS (
               SELECT 1 FROM hitl_drafts WHERE chat_key = outbox_messages.chat_key AND owner_takeover
             ))
           ORDER BY id ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED`,
          [BATCH_SIZE],
        );
        for (const row of rows) {
          // A takeover may have committed after this batch was selected.
          if (row.kind !== 'ADMIN_MANUAL') {
            const { rows: [lock] } = await client.query(
              'SELECT pg_try_advisory_xact_lock(hashtext($1)) AS acquired', [row.chat_key],
            );
            if (!lock.acquired) continue;
            const hold = await client.query(
              'SELECT id FROM hitl_drafts WHERE chat_key = $1 AND owner_takeover', [row.chat_key],
            );
            if (hold.rows.length) continue;
          }
          processed += 1;
          try {
            const paymentAlert = row.kind === 'ADMIN_MANUAL' && row.chat_key.startsWith('payment:');
            const chatId = paymentAlert ? await paymentDestination(client, ae, row) : row.wa_chat_id;
            if (paymentAlert && !chatId) {
              await client.query(
                "UPDATE outbox_messages SET status = 'FAILED', last_error = 'PROOF_SUPERSEDED' WHERE id = $1",
                [row.id],
              );
              continue;
            }
            const result = await ae.sendWaMessage({
              chatId,
              text: row.body,
              sendSeen: !paymentAlert,
            });
            const wamid = result?.wamid ?? null;
            await client.query(
              `UPDATE outbox_messages
               SET status = 'SENT', sent_wamid = $1, sent_at = NOW(), last_error = NULL, wa_chat_id = $3
               WHERE id = $2`,
              [wamid, row.id, chatId],
            );
            if (row.record_as_bot_turn) {
              await client.query(
                `INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at)
                 VALUES ($1, $2, $3, 'bot', $4, NOW())
                 ON CONFLICT (wamid) DO NOTHING`,
                [row.chat_key, row.wa_chat_id, wamid, row.body],
              );
            }
          } catch (error) {
            const attempts = Number(row.attempts || 0) + 1;
            const lastError = String(error?.message || error).slice(0, 1000);
            if (attempts >= MAX_ATTEMPTS) {
              await client.query(
                `UPDATE outbox_messages
                 SET attempts = $1, status = 'FAILED', last_error = $2
                 WHERE id = $3`,
                [attempts, lastError, row.id],
              );
            } else {
              const delayMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * (2 ** (attempts - 1)));
              await client.query(
                `UPDATE outbox_messages
                 SET attempts = $1, last_error = $2, next_retry_at = $3
                 WHERE id = $4`,
                [attempts, lastError, new Date(Date.now() + delayMs), row.id],
              );
            }
            logger?.warn?.(`Outbox message ${row.id} failed on attempt ${attempts}.`);
          }
        }
      });
    } finally {
      inFlight = false;
    }
    return processed;
  }

  function start(intervalMs = 5000) {
    if (timer) return;
    const tick = () => {
      runOnce().catch((error) => {
        logger?.error?.(`Outbox worker run failed: ${error?.message || error}`);
      });
    };
    timer = globalThis.setInterval(tick, intervalMs);
    timer.unref?.();
    tick();
  }

  function stop() {
    if (timer) {
      globalThis.clearInterval(timer);
      timer = null;
    }
  }

  return { runOnce, start, stop };
}
