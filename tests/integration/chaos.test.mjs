// Break one dependency at a time and check that people can still order, skip and cook, and that nothing is lost.
import assert from 'node:assert/strict';
import test from 'node:test';
import { completion, startStack, waitFor } from './stack.mjs';

test('fault injection', async (t) => {
  const stack = await startStack();
  t.after(() => stack.close());
  const admin = await stack.admin();
  await stack.config({ bot_mode_override: 'PASSIVE' });
  let phones = 6281400000000;
  const nextPhone = () => String(phones += 1);
  const queue = (phone, extra = {}) => stack.insert('outbox_messages', { chat_key: phone, wa_chat_id: `${phone}@c.us`, body: `pesan ${phone}`, kind: 'APPROVE_RECEIPT', record_as_bot_turn: true, ...extra });
  const outbox = async (id) => (await stack.db.query('SELECT status, attempts, last_error FROM outbox_messages WHERE id = $1', [id])).rows[0];
  const sentTo = (phone) => stack.sentTexts().filter((message) => message.chatId === `${phone}@c.us`);
  const draftOf = (phone) => waitFor(`draft for ${phone}`, async () => (await stack.db.query('SELECT * FROM hitl_drafts WHERE chat_key = $1', [phone])).rows[0], { timeout: 20_000 });

  /** Everything a student and the kitchen must be able to do by hand. */
  async function manualDay() {
    const { user } = await stack.student(nextPhone(), [[2, 'morning'], [3, 'morning'], [4, 'afternoon']]);
    const ok = async (method, route, options, status = 200) => {
      const started = Date.now();
      const response = await stack.api(method, route, options);
      assert.equal(response.status, status, `${method} ${route}: ${response.text}`);
      assert.ok(Date.now() - started < 4000, `${method} ${route} took ${Date.now() - started} ms during the outage`);
      return response.json;
    };
    const [first] = await stack.meals(user);
    await ok('GET', '/order');
    await ok('GET', '/api/v1/packages');
    await ok('GET', '/api/v1/student/dashboard', { as: user });
    await ok('POST', '/api/v1/student/skips', { as: user, body: { delivery_id: first.id } });
    await ok('DELETE', `/api/v1/student/skips/${first.id}`, { as: user });
    await ok('PATCH', '/api/v1/student/profile', { as: user, body: { allergens: ['udang'] } });
    const { rows: [pack] } = await stack.db.query('SELECT id FROM packages LIMIT 1');
    const order = await ok('POST', '/api/v1/student/subscriptions', { as: user, body: { package_id: pack.id } }, 201);
    await ok('POST', `/api/v1/admin/subscriptions/${order.subscription.id}/approve`, { as: admin });
    await ok('GET', '/api/v1/admin/hitl', { as: admin });
    const manifest = await ok('GET', `/api/v1/admin/manifest?date=${stack.day(2)}`, { as: admin });
    assert.ok(manifest.deliveries.some((delivery) => delivery.customer_id === user.id));
    await ok('PATCH', `/api/v1/admin/deliveries/${first.id}`, { as: admin, body: { status: 'CANCELLED' } });
    await ok('POST', '/api/v1/admin/customers', { as: admin, body: { full_name: 'Pelanggan Telepon', phone: nextPhone() } }, 201);
  }

  await t.test('model offline: the message still reaches the admin as a manual review', async (t2) => {
    stack.llama.behavior = 'reset';
    t2.after(() => { stack.llama.behavior = 'ok'; });
    const phone = nextPhone();
    await stack.webhook(stack.message(phone, 'besok skip ya'));
    const draft = await draftOf(phone);
    assert.deepEqual([draft.status, draft.ai_action], ['PROCESSING_DEGRADED', 'DEGRADED_MANUAL']);
    await manualDay();
  });

  await t.test('ae-api offline: every manual workflow works and WhatsApp features fail fast and clearly', async () => {
    await stack.kill('ae-api');
    await manualDay();
    for (const [method, route, body] of [['GET', '/api/v1/admin/wa/status'], ['GET', '/api/v1/admin/wa/qr'], ['POST', '/api/v1/admin/wa/pair-code', { phone_number: '628110000000' }], ['POST', '/api/v1/auth/otp/request', { phone: nextPhone(), purpose: 'REGISTER' }]]) {
      const response = await stack.api(method, route, { as: admin, body });
      assert.equal(response.status, 503, route);
      assert.equal(response.json.error.code, 'AE_UNAVAILABLE');
    }
    assert.doesNotMatch(stack.logs['fs-api'], /unhandled|TypeError|ReferenceError/i);
  });

  await t.test('ae-api back: a message stored before the crash is processed without a duplicate', async () => {
    const phone = nextPhone();
    stack.llama.reply = () => completion({ a: 'RENEW_PACKAGE' });
    await stack.db.query(`INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at) VALUES ($1, $2, $3, 'user', 'perpanjang dong', NOW() - INTERVAL '10 seconds')`, [phone, `${phone}@c.us`, `crash-${phone}`]);
    await stack.start('ae-api');
    await draftOf(phone);
    await stack.kill('ae-api');
    await stack.start('ae-api');
    await manualDay();
    assert.equal((await stack.db.query('SELECT count(*)::int AS n FROM ai_decision_logs WHERE chat_key = $1', [phone])).rows[0].n, 1, 'the second restart processed it again');
  });

  await t.test('WhatsApp down: messages back off, stop at attempt 8 and never block the queue', async () => {
    const [fresh, last, healthy] = [nextPhone(), nextPhone(), nextPhone()];
    for (const behavior of [{ status: 503 }, 'reset', 'hang']) {
      stack.waha.behavior = behavior;
      const row = await queue(fresh);
      const tried = await waitFor(`first attempt while WAHA is ${JSON.stringify(behavior)}`, async () => { const state = await outbox(row.id); return state.attempts === 1 && state; }, { timeout: 25_000 });
      assert.equal(tried.status, 'PENDING');
      await stack.db.query('DELETE FROM outbox_messages WHERE id = $1', [row.id]);
    }
    stack.waha.behavior = { status: 503 };
    const doomed = await queue(last, { attempts: 7 });
    await waitFor('eighth attempt', async () => (await outbox(doomed.id)).status === 'FAILED');
    assert.equal((await outbox(doomed.id)).attempts, 8);
    assert.equal((await stack.db.query("SELECT count(*)::int AS n FROM chat_messages WHERE sender_role = 'bot' AND chat_key = ANY($1)", [[fresh, last]])).rows[0].n, 0, 'an unsent message was recorded as said');
    stack.waha.behavior = 'ok';
    const next = await queue(healthy);
    await waitFor('delivery after recovery', async () => (await outbox(next.id)).status === 'SENT');
  });

  await t.test('fs-api killed with a full queue: every message is delivered once after the restart', async () => {
    await stack.kill('fs-api');
    const recipients = Array.from({ length: 12 }, nextPhone);
    for (const phone of recipients) await queue(phone);
    await stack.insert('ds_analytics_refresh_jobs', { request_key: 'admin:2026-01-05:morning:1', service_date: '2026-01-05', session: 'morning', snapshot_version: 1, finalized_at: new Date() });
    await stack.start('fs-api');
    await waitFor('empty queue', async () => (await stack.db.query("SELECT count(*)::int AS n FROM outbox_messages WHERE status = 'PENDING'")).rows[0].n === 0, { timeout: 20_000 });
    assert.deepEqual(recipients.map((phone) => sentTo(phone).length), recipients.map(() => 1));
    await waitFor('analytics job', async () => (await stack.db.query("SELECT status FROM ds_analytics_refresh_jobs WHERE service_date = '2026-01-05'")).rows[0].status === 'SUCCEEDED');
  });

  await t.test('fs-api briefly down while a message is being analysed: the draft is not lost', async (t2) => {
    const phone = nextPhone();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const { reply } = stack.llama;
    stack.llama.reply = async (request) => { if (request.path === '/completion') await held; return completion({ a: 'RENEW_PACKAGE' }); };
    t2.after(() => { stack.llama.reply = reply; });
    await stack.webhook(stack.message(phone, 'perpanjang'));
    await waitFor('inference to start', () => stack.llama.requests.some((request) => request.path === '/completion' && request.body.prompt.includes('perpanjang')));
    await stack.kill('fs-api');
    const back = stack.start('fs-api');
    release();
    await back;
    await draftOf(phone);
  });

  await t.test('database cut: honest 503, no crash, instant recovery without a restart', async () => {
    stack.pgProxy.cut();
    const health = await stack.api('GET', '/api/v1/health');
    assert.equal(health.status, 503);
    assert.equal(health.json.error.code, 'DATABASE_UNAVAILABLE');
    const packages = await stack.api('GET', '/api/v1/packages');
    assert.ok(packages.status >= 500 && packages.json?.error?.code, `expected an error envelope, got ${packages.status} ${packages.text}`);
    assert.equal((await stack.api('GET', '/')).status, 200, 'the landing page must survive a database outage');
    stack.pgProxy.restore();
    const started = Date.now();
    await waitFor('health after the database returns', async () => (await stack.api('GET', '/api/v1/health')).status === 200, { timeout: 5000 });
    assert.ok(Date.now() - started < 5000);
    await manualDay();
    assert.doesNotMatch(stack.logs['fs-api'], /unhandled/i);
  });
});
