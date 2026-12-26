// The WhatsApp outbox on real PostgreSQL: what customers receive when sends, bookkeeping or the process fail.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutboxWorker } from '../src/services/outbox.js';
import { createDatabase, within } from '../test-support/harness.js';

const NOW = Date.parse('2027-03-01T03:00:00Z');

async function setup(t, send = () => ({})) {
  const { db } = await createDatabase(t);
  const sent = [];
  const warnings = [];
  const ae = {
    async sendWaMessage(message) {
      sent.push(message.text);
      const receipt = await send(message.text, sent.length);
      return { wamid: `wamid-${sent.length}`, dry_run: false, ...receipt };
    },
    getStatus: async () => ({ status: 'STOPPED' }),
  };
  const logger = { warn: (line) => warnings.push(line), error: (line) => warnings.push(line) };
  const worker = createOutboxWorker({ db, ae, logger });
  return {
    db, sent, warnings, worker, ae, logger,
    async queue(body, { chat = `chat-${body}`, kind = 'AGENT_BOT_REPLY', bot = false, attempts = 0 } = {}) {
      const { rows: [row] } = await db.query(
        `INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind, record_as_bot_turn, attempts)
         VALUES ($1::varchar, $1::varchar || '@c.us', $2, $3, $4, $5) RETURNING id`, [chat, body, kind, bot, attempts]);
      return row.id;
    },
    hold: (chat) => db.query(
      `INSERT INTO hitl_drafts (chat_key, wa_chat_id, status, last_turn_id, ai_action, owner_takeover)
       VALUES ($1::varchar, $1::varchar || '@c.us', 'DRAFT_PENDING', 1, 'ESCALATE_OWNER', TRUE)`, [chat]),
    makeDue: () => db.query("UPDATE outbox_messages SET next_retry_at = NOW() WHERE status = 'PENDING'"),
    async row(body) {
      return (await db.query(
        'SELECT *, next_retry_at <= NOW() AS due FROM outbox_messages WHERE body = $1', [body])).rows[0];
    },
    async statuses() {
      const { rows } = await db.query('SELECT body, status FROM outbox_messages ORDER BY id');
      return Object.fromEntries(rows.map(({ body, status }) => [body, status]));
    },
  };
}

function gate() {
  let open;
  const opened = new Promise((resolve) => { open = resolve; });
  return { open, opened };
}

test('a WhatsApp id too long to store never sends any customer the same message twice', async (t) => {
  const { queue, worker, sent, makeDue, statuses, row, db } = await setup(t, (text) => (
    text === 'second' ? { wamid: 'x'.repeat(161) } : {}));
  for (const body of ['first', 'second', 'third']) await queue(body, { bot: true });
  for (let run = 0; run < 3; run += 1) {
    await worker.runOnce().catch(() => {});
    await makeDue();
  }
  assert.deepEqual(sent, ['first', 'second', 'third'], 'each customer must receive exactly one copy');
  assert.deepEqual(await statuses(), { first: 'SENT', second: 'SENT', third: 'SENT' });
  const second = await row('second');
  assert.equal(second.sent_wamid, null);
  assert.ok(second.last_error, 'an unstorable WhatsApp id must leave a trace for the operator');
  const { rows: turns } = await db.query("SELECT body FROM chat_messages WHERE sender_role = 'bot' ORDER BY id");
  assert.deepEqual(turns.map(({ body }) => body), ['first', 'second', 'third'], 'the bot must remember every delivered reply');
});

test('a crash mid-batch resends at most the message in flight, because earlier sends are already committed', async (t) => {
  const seen = [];
  const context = await setup(t, async (text) => {
    if (text !== 'second') return;
    const [first, second, third] = [await context.row('first'), await context.row('second'), await context.row('third')];
    seen.push(first.status, [second.attempts, second.due], [third.attempts, third.due]);
  });
  for (const body of ['first', 'second', 'third']) await context.queue(body);
  await context.worker.runOnce();
  assert.deepEqual(seen, ['SENT', [1, false], [0, true]],
    'while the second message is in flight: first committed as SENT, second already counted and backed off, third untouched');
  assert.deepEqual(context.sent, ['first', 'second', 'third']);
});

test('a message whose delivery can never be recorded stops after eight sends instead of repeating forever', async (t) => {
  const { db, queue, worker, sent, makeDue, row, statuses } = await setup(t);
  await db.query(`
    CREATE FUNCTION refuse_sent() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'disk full'; END $$;
    CREATE TRIGGER refuse BEFORE UPDATE ON outbox_messages FOR EACH ROW
      WHEN (NEW.status = 'SENT' AND NEW.body = 'broken') EXECUTE FUNCTION refuse_sent()`);
  await queue('broken');
  await queue('healthy');
  for (let run = 0; run < 12; run += 1) {
    await worker.runOnce().catch(() => {});
    await makeDue();
  }
  assert.deepEqual(await statuses(), { broken: 'FAILED', healthy: 'SENT' });
  assert.equal(sent.filter((body) => body === 'broken').length, 8, 'sends of the unrecordable message');
  assert.equal(sent.filter((body) => body === 'healthy').length, 1, 'its neighbour must be sent once');
  assert.match((await row('broken')).last_error, /disk full/);
});

test('failed sends back off 30s, 1m, 2m .. 32m and are marked FAILED on the eighth attempt', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const { queue, worker, sent, makeDue, row } = await setup(t, () => { throw new Error('WAHA 503'); });
  await queue('hello');
  const delays = [];
  for (let attempt = 1; attempt <= 7; attempt += 1) {
    await makeDue();
    await worker.runOnce();
    const state = await row('hello');
    assert.deepEqual([state.status, state.attempts, state.last_error], ['PENDING', attempt, 'WAHA 503']);
    delays.push((state.next_retry_at - NOW) / 1000);
  }
  assert.deepEqual(delays, [30, 60, 120, 240, 480, 960, 1920]);
  await makeDue();
  await worker.runOnce();
  const state = await row('hello');
  assert.deepEqual([state.status, state.attempts, sent.length], ['FAILED', 8, 8]);
});

test('a crash during the final attempt ends as FAILED without a ninth send', async (t) => {
  const { queue, worker, sent, row } = await setup(t);
  await queue('interrupted', { attempts: 8 });
  assert.equal(await worker.runOnce(), 0);
  assert.deepEqual([(await row('interrupted')).status, sent], ['FAILED', []]);
});

test('one unreachable customer does not delay the others', async (t) => {
  const { queue, worker, statuses, warnings } = await setup(t, (text) => { if (text === 'bad') throw new Error('WAHA 422'); });
  for (const body of ['good-1', 'bad', 'good-2']) await queue(body);
  assert.equal(await worker.runOnce(), 3);
  assert.deepEqual(await statuses(), { 'good-1': 'SENT', bad: 'PENDING', 'good-2': 'SENT' });
  assert.equal(warnings.length, 1);
});

test('the bot stays silent in a chat the owner takes over while the batch is running', async (t) => {
  const context = await setup(t, async (text) => { if (text === 'other chat') await context.hold('held'); });
  await context.queue('other chat');
  await context.queue('bot reply', { chat: 'held' });
  await context.queue('receipt', { chat: 'held', kind: 'APPROVE_RECEIPT' });
  await context.queue('from the owner', { chat: 'held', kind: 'ADMIN_MANUAL' });
  await context.worker.runOnce();
  await context.worker.runOnce();
  assert.deepEqual(context.sent, ['other chat', 'from the owner']);
  assert.deepEqual([(await context.row('bot reply')).attempts, (await context.row('receipt')).attempts], [0, 0],
    'waiting for the owner must not use up delivery attempts');
});

test('a takeover committed after a message is picked but before it is sent still silences the bot', async (t) => {
  const context = await setup(t);
  await context.queue('bot reply', { chat: 'held' });
  let held = false;
  const db = {
    query: (...args) => context.db.query(...args),
    async connect() {
      const client = await context.db.connect();
      const { query } = client;
      client.query = async (...args) => {
        const result = await query.apply(client, args);
        if (!held && /FOR UPDATE SKIP LOCKED/.test(args[0])) { held = true; await context.hold('held'); }
        return result;
      };
      const { release } = client;
      client.release = (...args) => { client.query = query; release(...args); };
      return client;
    },
  };
  await createOutboxWorker({ db, ae: context.ae, logger: context.logger }).runOnce();
  assert.ok(held, 'the takeover hook never ran: the worker no longer selects with FOR UPDATE SKIP LOCKED');
  assert.deepEqual(context.sent, [], 'the bot talked over the owner');
  const row = await context.row('bot reply');
  assert.deepEqual([row.status, row.attempts, row.due], ['PENDING', 0, true]);
});

test('a chat being ingested right now is left for the next run without losing an attempt', async (t) => {
  const { db, queue, worker, sent, row } = await setup(t);
  await queue('reply', { chat: 'busy' });
  const ingest = await db.connect();
  try {
    await ingest.query('BEGIN');
    await ingest.query("SELECT pg_advisory_xact_lock(hashtext('busy'))");
    assert.equal(await worker.runOnce(), 0);
    const state = await row('reply');
    assert.deepEqual([sent, state.attempts, state.due], [[], 0, true]);
  } finally {
    await ingest.query('ROLLBACK');
    ingest.release();
  }
  assert.equal(await worker.runOnce(), 1);
  assert.deepEqual(sent, ['reply']);
});

test('two servers draining the same outbox deliver every message once', async (t) => {
  const release = gate();
  const started = gate();
  const context = await setup(t, async (text) => { if (text === 'a') { started.open(); await release.opened; } });
  for (const body of ['a', 'b', 'c']) await context.queue(body);
  const slow = context.worker.runOnce();
  await started.opened;
  const other = createOutboxWorker({ db: context.db, ae: context.ae, logger: context.logger });
  const taken = [await other.runOnce(), await context.worker.runOnce()];
  release.open();
  await slow;
  assert.deepEqual(taken, [2, 0], 'the second server takes what the first is not sending, and a worker never overlaps itself');
  assert.deepEqual(context.sent.toSorted(), ['a', 'b', 'c']);
  assert.deepEqual(await context.statuses(), { a: 'SENT', b: 'SENT', c: 'SENT' });
});

test('shutdown waits for the message being sent and leaves the rest queued for the next start', async (t) => {
  const release = gate();
  const started = gate();
  const context = await setup(t, async (text) => { if (text === 'current') { started.open(); await release.opened; } });
  for (const body of ['current', 'next', 'last']) await context.queue(body);
  context.worker.start();
  await started.opened;
  const stopped = context.worker.stop();
  const early = await Promise.race([Promise.resolve(stopped).then(() => 'stopped'), new Promise(globalThis.setImmediate).then(() => 'waiting')]);
  release.open();
  await stopped;
  assert.equal(early, 'waiting', 'stop() must not resolve while a message is still being sent');
  assert.deepEqual(context.sent, ['current'], 'stop() must end the loop after the message in flight');
  assert.deepEqual(await context.statuses(), { current: 'SENT', next: 'PENDING', last: 'PENDING' });
  assert.deepEqual([(await context.row('next')).attempts, (await context.row('last')).attempts], [0, 0]);
  context.worker.start();
  await context.worker.stop();
  assert.deepEqual(context.sent, ['current', 'next'], 'a restarted worker resumes the queue');
});

test('only replies flagged as bot turns enter the conversation memory', async (t) => {
  const { db, queue, worker } = await setup(t);
  await queue('reply', { bot: true });
  await queue('receipt', { kind: 'APPROVE_RECEIPT' });
  await worker.runOnce();
  const { rows } = await db.query('SELECT chat_key, wa_chat_id, wamid, sender_role, body FROM chat_messages');
  assert.deepEqual(rows, [{ chat_key: 'chat-reply', wa_chat_id: 'chat-reply@c.us', wamid: 'wamid-1', sender_role: 'bot', body: 'reply' }]);
});

test('a poll that fails because the database does not answer is followed by the next one, which sends the message once', async (t) => {
  const arrived = gate();
  const context = await setup(t, () => { arrived.open(); return {}; });
  await context.queue('halo');
  let failures = 2;
  const db = { connect: () => ((failures -= 1) >= 0 ? Promise.reject(new Error('timeout exceeded when trying to connect')) : context.db.connect()), query: (...args) => context.db.query(...args) };
  const worker = createOutboxWorker({ db, ae: context.ae, logger: context.logger });
  worker.start(10);
  await within(arrived.opened, 'the worker gave up after a failed poll');
  await worker.stop();
  assert.equal(context.warnings.length, 2, 'each failed poll must be logged');
  assert.deepEqual([context.sent, await context.statuses()], [['halo'], { halo: 'SENT' }]);
});

const admin = (context, chat) => context.db.query("INSERT INTO chat_messages (chat_key, wa_chat_id, sender_role, body, sent_at) VALUES ($1::varchar, 'x', 'admin', 'saya bantu ya', NOW())", [chat]);

test('a bot reply that is still waiting is dropped once the owner has answered by hand', async (t) => {
  let down = true;
  const context = await setup(t, () => { if (down) throw new Error('WAHA down'); return {}; });
  await context.queue('bot answer', { chat: 'owner-chat' });
  await context.queue('receipt', { chat: 'owner-chat', kind: 'APPROVE_RECEIPT' });
  await context.queue('other chat', { chat: 'quiet-chat' });
  await context.worker.runOnce();
  await admin(context, 'owner-chat');
  await context.makeDue();
  down = false;
  context.sent.length = 0;
  await context.worker.runOnce();
  assert.deepEqual(context.sent, ['receipt', 'other chat'], 'the bot talked over the owner');
  const { status, last_error: error } = await context.row('bot answer');
  assert.deepEqual([status, error], ['FAILED', 'SUPERSEDED_BY_OWNER']);
});

test('an owner message from before the bot reply was queued does not hold that reply back', async (t) => {
  const context = await setup(t);
  await admin(context, 'chat');
  await context.queue('answer to a newer question', { chat: 'chat' });
  await context.worker.runOnce();
  assert.deepEqual(context.sent, ['answer to a newer question']);
});

test('a delivered message is not sent again when PostgreSQL is away while it should be recorded', async (t) => {
  let away = false;
  const context = await setup(t, (text) => { away = text === 'halo'; return {}; });
  const refused = () => Object.assign(new Error('database is not currently accepting connections'), { code: '55000' });
  const db = {
    query: (...args) => (away ? Promise.reject(refused()) : context.db.query(...args)),
    async connect() {
      if (away) throw refused();
      const client = await context.db.connect();
      return { query: (...args) => (away && !/ROLLBACK/.test(args[0]) ? Promise.reject(refused()) : client.query(...args)), release: () => client.release() };
    },
  };
  const worker = createOutboxWorker({ db, ae: context.ae, logger: context.logger });
  await context.queue('halo', { bot: true });
  await context.queue('berikutnya');
  await worker.runOnce().catch(() => {});
  await worker.runOnce().catch(() => {});
  assert.deepEqual(context.sent, ['halo'], 'nothing may be sent while a delivery is unrecorded');
  away = false;
  await context.makeDue(); // the lease of the first attempt has run out
  await worker.runOnce();
  assert.deepEqual(context.sent, ['halo', 'berikutnya'], 'the customer got the same message twice');
  const { status, sent_wamid: wamid, attempts } = await context.row('halo');
  assert.deepEqual([status, wamid, attempts], ['SENT', 'wamid-1', 1], 'the known WhatsApp id must be kept');
});

test('a confirmation lost right after the commit does not record the bot reply twice', async (t) => {
  const context = await setup(t);
  let lose = false;
  const db = {
    query: (...args) => context.db.query(...args),
    async connect() {
      const client = await context.db.connect();
      return { release: () => client.release(), async query(...args) {
        const result = await client.query(...args);
        if (/SET status = 'SENT'/.test(args[0])) lose = true;
        else if (args[0] === 'COMMIT' && lose) { lose = false; throw new Error('Connection terminated unexpectedly'); }
        return result;
      } };
    },
  };
  await context.queue('halo', { bot: true });
  await createOutboxWorker({ db, ae: context.ae, logger: context.logger }).runOnce();
  assert.deepEqual((await context.db.query("SELECT wamid, body FROM chat_messages WHERE sender_role = 'bot'")).rows, [{ wamid: 'wamid-1', body: 'halo' }]);
  const { status, sent_wamid: wamid } = await context.row('halo');
  assert.deepEqual([status, wamid, context.sent.length], ['SENT', 'wamid-1', 1]);
});

test('only a current handoff notice crosses a hold and an admin answer supersedes it', async (t) => {
  const context = await setup(t);
  for (const chat of ['held', 'released', 'answered']) {
    if (chat !== 'released') await context.hold(chat);
    await context.queue(chat, { chat, kind: 'HANDOFF_NOTICE', bot: true });
  }
  await context.db.query(
    `INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at)
     VALUES ('answered', 'x', 'admin-1', 'admin', 'Halo', NOW())`,
  );
  await context.worker.runOnce();
  await context.worker.runOnce();
  assert.deepEqual(context.sent, ['held']);
  assert.equal((await context.row('released')).last_error, 'HOLD_RELEASED');
  assert.equal((await context.row('answered')).last_error, 'SUPERSEDED_BY_OWNER');
  assert.equal((await context.db.query("SELECT id FROM chat_messages WHERE sender_role = 'bot'")).rowCount, 1);
});
