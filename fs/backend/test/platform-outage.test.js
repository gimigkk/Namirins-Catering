// PostgreSQL restarting or refusing connections: the process must survive, answer honestly and recover by itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createOutboxWorker } from '../src/services/outbox.js';
import { assertErrorEnvelope, createDatabase, makeUser, startApp, within } from '../test-support/harness.js';

const terminate = (control, name) => control.query(
  'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1', [name]);

test('the API answers 503 while PostgreSQL is down and recovers in the same process', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { db, name, control } = await createDatabase(t);
  const { call } = await startApp(t, { db });
  const student = await makeUser(db);
  const health = () => call('GET', '/api/v1/health');
  assert.equal((await health()).status, 200);

  for (let outage = 1; outage <= 2; outage += 1) {
    await control.query(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS false`);
    await terminate(control, name);
    for (const response of await Promise.all(Array.from({ length: 25 }, health))) {
      assertErrorEnvelope(response, 503, 'DATABASE_UNAVAILABLE');
    }
    for (const path of ['/api/v1/packages', '/api/v1/student/dashboard']) {
      assertErrorEnvelope(await call('GET', path, { as: student }), 500, 'INTERNAL_ERROR');
    }
    await control.query(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS true`);
    assert.equal((await health()).status, 200, `health must recover after outage ${outage} without a restart`);
    const held = await Promise.all(Array.from({ length: 10 }, () => db.connect()));
    assert.equal(new Set(held.map((client) => client.processID)).size, 10, 'all ten pool slots must be usable again');
    held.forEach((client) => client.release());
    assert.deepEqual([db.waitingCount, db.totalCount], [0, 10]);
  }
  assert.equal((await call('GET', '/api/v1/auth/me', { as: student })).status, 200, 'sessions outlive the outage');
});

test('losing PostgreSQL in the middle of a transaction fails that request instead of killing the server', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { db, name, control } = await createDatabase(t);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const ended = new Promise((resolve) => { client.once('end', resolve); });
    await terminate(control, name);
    await within(ended, 'the pool client never noticed that its connection was gone');
    await assert.rejects(client.query('SELECT 1'), 'the interrupted transaction must report its failure');
  } finally {
    client.release();
  }
  assert.equal((await db.query('SELECT 1 AS ok')).rows[0].ok, 1, 'the dead connection must not be reused');
});

test('a WhatsApp message sent while PostgreSQL restarts is recorded, not sent again', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { db, name, control } = await createDatabase(t);
  const { rows: [{ id }] } = await db.query(
    `INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind, record_as_bot_turn)
     VALUES ('628111', '628111@c.us', 'Halo', 'AGENT_BOT_REPLY', TRUE) RETURNING id`);
  let sends = 0;
  const ae = { async sendWaMessage() { sends += 1; await terminate(control, name); return { wamid: 'w1' }; } };
  const worker = createOutboxWorker({ db, ae });
  for (let run = 0; run < 3; run += 1) {
    await worker.runOnce();
    await db.query("UPDATE outbox_messages SET next_retry_at = NOW() WHERE status = 'PENDING'");
  }
  const { rows: [row] } = await db.query('SELECT status, last_error FROM outbox_messages WHERE id = $1', [id]);
  assert.deepEqual([sends, row.status], [1, 'SENT'], `customer copies and final status (${row.last_error})`);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM chat_messages WHERE sender_role = 'bot'")).rows[0].n, 1);
});
