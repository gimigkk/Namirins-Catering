// WhatsApp message in, reviewed change and reply out, across the real services, with every internal payload validated.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { INTERNAL_KEY, ROOT, chatCompletion, completion, startStack, waitFor } from './stack.mjs';

const Joi = createRequire(path.join(ROOT, 'fs/backend/package.json'))('joi');

/** Contract 2 as strict schemas: an undocumented field, a missing field or a new enum value fails. */
const date = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const clock = Joi.string().pattern(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
const slot = Joi.object({ date: date.required(), session: Joi.valid('morning', 'afternoon').required() });
const text = Joi.string().allow('').required();
const mode = Joi.valid('PASSIVE', 'AGENTIC').required();
const episode = {
  owner_takeover: Joi.boolean().required(), active_mode: mode, clock_wib: clock.required(), turn_id: Joi.number().integer().positive().required(),
  turns: Joi.array().max(12).items(Joi.object({ role: Joi.valid('user', 'admin', 'bot').required(), content: text, timestamp: clock.required() })).required(),
  // account_access, subscription_status, pending_skips and deescalation_attempted are contracted but not sent: docs/TESTING_STRATEGY.md section 5.
  customer_dossier: Joi.object({
    registered: Joi.boolean().required(), customer_id: Joi.string().guid().allow(null).required(), full_name: Joi.string().allow(null).required(),
    dorm_cluster: Joi.string().allow(null).required(), dietary_notes: text, allergens: Joi.array().items(Joi.string()).required(),
    remaining_quota: Joi.number().integer().min(0).required(),
    upcoming_deliveries: Joi.array().items(slot.keys({ status: Joi.valid('SCHEDULED', 'SKIPPED').required() })).required(),
  }).required(),
  context_doc: Joi.object({
    faqs: Joi.array().max(10).items(Joi.object({
      title: Joi.string().required(), question: Joi.string().required(), answer: Joi.string().required(),
      enabled: Joi.valid(true).required(),
    })).required(),
    today_menu: Joi.object({ morning: text, afternoon: text }).required(),
    upcoming_menus: Joi.array().required(),
    menu_catalog: Joi.array().required(),
    skip_cutoffs: Joi.object({
      morning_time: Joi.string().required(),
      morning_day_offset: Joi.number().integer().required(),
      afternoon_time: Joi.string().required(),
      afternoon_day_offset: Joi.number().integer().required(),
    }).required(),
    packages: Joi.array().required(),
  }).required(),
};
const CONTRACT = {
  'POST /internal/chat/turns': [
    Joi.object({ wamid: Joi.string().required(), chat_key: Joi.string().required(), wa_chat_id: Joi.string().required(), sender_role: Joi.valid('user', 'admin').required(),
      body: text, media_mime: Joi.string().allow(null).required(), sent_at: Joi.string().isoDate().required() }),
    Joi.object({ duplicate: Joi.boolean().required(), bot_schedule: Joi.array().required(), ...episode })],
  'POST /internal/hitl/ingest': [
    Joi.object({ chat_key: Joi.string().required(), wa_chat_id: Joi.string().required(), last_turn_id: Joi.number().integer().positive().required(), mode, degraded: Joi.boolean().required(),
      model_name: Joi.string().required(), latency_ms: Joi.number().integer().min(0).required(), agent_reply_text: Joi.string().allow(null).required(), deescalation_attempted: Joi.boolean().required(),
      decision: Joi.object({
        action: Joi.valid('APPLY_SKIP', 'CANCEL_SKIP', 'UPDATE_DIETARY', 'RENEW_PACKAGE', 'ESCALATE_OWNER', 'NEEDS_REVIEW_CLARIFY', 'QUERY_ONLY', 'CUTOFF_REJECTED', 'DEGRADED_MANUAL').required(),
        target_slots: Joi.array().items(slot).required(), rejected_slots: Joi.array().items(slot).required(),
        session: Joi.valid('morning', 'afternoon', 'both', 'mixed', 'unspecified').required(), package_tier: Joi.string().required(), dietary_notes: Joi.string().allow(null).required(),
        allergens: Joi.array().items(Joi.string()).required(), risk_flag: Joi.valid('SAFE_AUTOMATED', 'ESCALATE_TO_HUMAN').required(), confidence: Joi.number().min(0).max(1).required(),
        abstained: Joi.boolean().required(), cutoff_blocked: Joi.boolean().required(), raw_json: Joi.object().required(),
      }).required() }),
    Joi.alternatives(Joi.object({ ignored_stale: Joi.valid(true).required() }), Joi.object({ ignored_stale: Joi.valid(false).required(), draft_id: Joi.string().guid().allow(null).required(),
      draft_status: Joi.valid('DRAFT_PENDING', 'PROCESSING_DEGRADED', null).required(), draft_version: Joi.number().integer().allow(null).required(),
      validation_warnings: Joi.array().items(Joi.valid('UNREGISTERED_PHONE', 'NO_ACTIVE_SUBSCRIPTION', 'NO_DELIVERY_ON_DATE', 'ALREADY_SKIPPED', 'PARTIAL_CUTOFF', 'CUTOFF_MISSED')).required() }))],
  'GET /internal/chat/pending-episodes': [Joi.valid(null), Joi.array().items(Joi.object({ chat_key: Joi.string().required(), wa_chat_id: Joi.string().required(), ...episode }))],
  'POST /internal/wa/status-event': [
    Joi.object({ session: Joi.string().required(), status: Joi.string().required(), me_phone: Joi.string().allow(null).required(), detail: Joi.any().required() }),
    Joi.object({ wa_status: Joi.object().required() })],
  'POST /internal/wa/send': [
    Joi.object({ chat_id: Joi.string().pattern(/@(c\.us|lid|s\.whatsapp\.net)$/).required(), text: Joi.string().required(), send_seen: Joi.boolean().required() }),
    Joi.object({ wamid: Joi.string().max(160).required(), dry_run: Joi.boolean().required() })],
  'GET /internal/wa/status': [Joi.valid(null), Joi.object({ status: Joi.string().required(), me_phone: Joi.string().allow(null).required() })],
  'GET /internal/wa/qr': [Joi.valid(null), Joi.object({ mimetype: Joi.string().required(), data: text })],
  'POST /internal/faq-preview': [
    Joi.object({
      question: Joi.string().min(1).max(400).required(),
      faqs: Joi.array().max(10).items(Joi.object({
        title: Joi.string().min(1).max(60).required(),
        question: Joi.string().min(1).max(200).required(),
        answer: Joi.string().min(1).max(400).required(),
        enabled: Joi.valid(true).required(),
      })).required(),
    }),
    Joi.object({
      reply: Joi.string().allow(null).required(),
      faq_title: Joi.string().allow(null).required(),
      takeover: Joi.boolean().required(),
    }),
  ],
  'POST /internal/wa/pair-code': [Joi.object({ phone_number: Joi.string().pattern(/^\d{10,15}$/).required() }), Joi.object({ code: Joi.string().required() })],
};

/** The admin's menu for today: morning Ayam Bakar, afternoon Telur Balado, as the bot's context reads it from menu_schedule. */
async function seedTodayMenu(stack) {
  const [ayam, telur] = await Promise.all([
    stack.insert('menu_items', { code: 'uji-ayam-bakar', name: 'Ayam Bakar', category: 'Bento', description: 'Ayam bakar bumbu kecap' }),
    stack.insert('menu_items', { code: 'uji-telur-balado', name: 'Telur Balado', category: 'Bento', description: 'Telur balado pedas manis' }),
  ]);
  await stack.insert('menu_schedule', { menu_date: stack.day(0), session: 'morning', menu_item_id: ayam.id });
  await stack.insert('menu_schedule', { menu_date: stack.day(0), session: 'afternoon', menu_item_id: telur.id });
}

/** Reads one admin SSE stream through Caddy and records when each event arrived. */
async function openStream(t, stack, admin) {
  const abort = new AbortController();
  const response = await fetch(`${stack.base}/api/v1/admin/stream`, { headers: { Cookie: stack.cookie(admin) }, signal: abort.signal });
  assert.equal(response.status, 200);
  const events = [];
  (async () => {
    let buffer = '';
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
        const type = /^event: (.+)$/m.exec(buffer.slice(0, end))?.[1];
        if (type) events.push({ type, at: Date.now() });
        buffer = buffer.slice(end + 2);
      }
    }
  })().catch(() => {});
  t.after(() => abort.abort());
  return events;
}

test('WhatsApp to kitchen', async (t) => {
  const stack = await startStack({ record: true });
  t.after(() => stack.close());
  const admin = await stack.admin();
  await stack.config({ bot_mode_override: 'PASSIVE', bot_schedule: [] });
  const events = await openStream(t, stack, admin);
  const draftOf = (phone) => waitFor(`draft for ${phone}`, async () => (await stack.api('GET', '/api/v1/admin/hitl', { as: admin })).json.drafts
    .find((draft) => draft.chat_key === phone && draft.status !== 'APPROVED'));
  const decisions = async (phone) => (await stack.db.query('SELECT * FROM ai_decision_logs WHERE chat_key = $1 ORDER BY id', [phone])).rows;
  const llmPlan = (...replies) => {
    const queue = [...replies];
    stack.router.reply = () => chatCompletion(queue.shift() ?? { unexpected: true });
    stack.router.requests.length = 0;
  };

  await t.test('a skip request becomes a live draft, an approved schedule change and one receipt', async () => {
    const phone = '6281300000001';
    const { user } = await stack.student(phone, [[2, 'morning'], [3, 'morning']]);
    stack.llama.reply = () => completion({ a: 'APPLY_SKIP', d: [2], s: 'lunch' });
    const sentAt = Date.now();
    const bodies = ['Min', 'lusa pagi', 'skip ya'];
    for (const body of bodies) assert.equal((await stack.webhook(stack.message(phone, body))).json.queued, true);

    const event = await waitFor('SSE hitl.updated through Caddy', () => events.find((item) => item.type === 'hitl.updated' && item.at >= sentAt));
    assert.ok(event.at - sentAt < 3000, `the admin saw the draft after ${event.at - sentAt} ms, contract is 3 s`);
    const draft = await draftOf(phone);
    assert.equal(draft.ai_action, 'APPLY_SKIP');
    assert.deepEqual(draft.target_slots, [{ date: stack.day(2), session: 'morning' }]);
    assert.deepEqual(draft.messages.map((message) => message.body), bodies);
    assert.equal((await decisions(phone)).length, 1, 'a burst of messages must cost one inference');

    const approve = (expected_version) => stack.api('POST', `/api/v1/admin/hitl/${draft.id}/approve`, { as: admin, body: {
      expected_version, override_payload: { actions: [{ action: 'APPLY_SKIP', target_slots: draft.target_slots }] },
    } });
    const stale = await approve(draft.version + 1);
    assert.equal(stale.status, 409);
    assert.equal(stale.json.latest_draft.version, draft.version);
    assert.equal((await approve(draft.version)).status, 200);
    const meals = await stack.meals(user);
    assert.deepEqual(meals.map((meal) => meal.status), ['SKIPPED', 'SCHEDULED', 'SCHEDULED'], 'the skipped meal must move to the end');

    const receipt = await waitFor('receipt at WAHA', () => stack.sentTexts().find((message) => message.chatId === `${phone}@c.us`));
    assert.match(receipt.text, /Admin sudah meninjau skip makan/);
    const bot = await waitFor('bot turn', async () => (await stack.db.query("SELECT wamid FROM chat_messages WHERE chat_key = $1 AND sender_role = 'bot'", [phone])).rows[0]);
    assert.match(bot.wamid, /^true_/, 'the bot turn must carry the id WhatsApp returned');
    assert.equal((await stack.db.query('SELECT count(*)::int AS n FROM chat_messages WHERE chat_key = $1 AND consumed_by_draft_id = $2', [phone, draft.id])).rows[0].n, 3);
  });

  await t.test('25 copies of one webhook are stored and answered once', async () => {
    const phone = '6281300000002';
    stack.llama.reply = () => completion({ a: 'RENEW_PACKAGE', k: 'hemat' });
    const message = stack.message(phone, 'perpanjang paket hemat');
    const answers = await Promise.all(Array.from({ length: 25 }, () => stack.webhook(message)));
    assert.deepEqual([...new Set(answers.map((answer) => answer.status))], [200]);
    assert.equal(answers.filter((answer) => answer.json.queued).length, 1);
    await draftOf(phone);
    assert.equal((await stack.db.query('SELECT count(*)::int AS n FROM chat_messages WHERE chat_key = $1', [phone])).rows[0].n, 1);
    assert.equal((await decisions(phone)).length, 1);
  });

  await t.test('agentic mode answers a menu question with the real menu', async () => {
    const phone = '6281300000003';
    await stack.config({ bot_mode_override: 'AGENTIC' });
    await seedTodayMenu(stack);
    stack.llama.reply = () => completion({});
    llmPlan({ handling: 'routine', topics: ['menu'] }, 'Halo kakk, menu hari ini Ayam Bakar dan Telur Balado.', { valid: true });
    await stack.webhook(stack.message(phone, 'menu hari ini apa?'));
    const reply = await waitFor('agent reply at WAHA', () => stack.sentTexts().find((message) => message.chatId === `${phone}@c.us`));
    assert.equal(reply.text, 'Halo kakk, menu hari ini Ayam Bakar dan Telur Balado.');
    const briefing = JSON.stringify(stack.router.requests[1].body);
    for (const dish of ['Ayam Bakar', 'Telur Balado']) assert.ok(briefing.includes(dish), `the writer never received ${dish} from the admin's menu`);
    const { rows } = await stack.db.query('SELECT owner_takeover FROM hitl_drafts WHERE chat_key = $1', [phone]);
    assert.deepEqual(rows.filter((row) => row.owner_takeover), [], 'a routine question must not silence the bot');
  });

  await t.test('FAQ preview stays isolated, rejects stale revisions, and saved FAQ hands off with one notice', async () => {
    const phone = '6281300000005';
    const enabledFaq = { title: 'Lokasi loker', question: 'Di mana mengambil pesanan asrama?', answer: 'Ambil di loker biru pintu timur.', enabled: true };
    const disabledFaq = { title: 'Arsip lama', question: 'Aturan lama?', answer: 'Tidak aktif.', enabled: false };
    llmPlan(
      { handling: 'routine', topics: ['faq'], faq_index: 0 },
      'Halo kakk, pesanan asrama bisa diambil di loker biru pintu timur.',
      { valid: true },
    );
    const preview = await stack.api('POST', '/api/v1/admin/config/faq-preview', {
      as: admin,
      body: { question: 'ambil makanan di asrama sebelah mana?', faqs: [disabledFaq, enabledFaq] },
    });
    assert.equal(preview.status, 200, preview.text);
    assert.equal(preview.json.faq_title, 'Lokasi loker');
    assert.equal(preview.json.takeover, false);
    assert.match(preview.json.reply, /loker biru/i);
    assert.equal((await stack.db.query("SELECT id FROM outbox_messages WHERE kind = 'AGENT_BOT_REPLY' AND chat_key = $1", [phone])).rowCount, 0);
    assert.equal((await stack.db.query('SELECT id FROM chat_messages WHERE chat_key = $1', [phone])).rowCount, 0);
    assert.equal((await stack.db.query('SELECT id FROM hitl_drafts WHERE chat_key = $1', [phone])).rowCount, 0);

    const beforeCfg = (await stack.api('GET', '/api/v1/admin/config', { as: admin })).json.bot_faqs;
    const saved = await stack.api('PUT', '/api/v1/admin/config', {
      as: admin,
      body: { bot_faqs: { revision: beforeCfg.revision, items: [enabledFaq] } },
    });
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.json.bot_faqs.revision, beforeCfg.revision + 1);
    const stale = await stack.api('PUT', '/api/v1/admin/config', {
      as: admin,
      body: { bot_faqs: { revision: beforeCfg.revision, items: [] } },
    });
    assert.equal(stale.status, 409, stale.text);

    await stack.config({ bot_mode_override: 'AGENTIC' });
    stack.llama.reply = () => completion({});
    llmPlan(
      { handling: 'routine', topics: ['faq'], faq_index: 0 },
      'Halo kakk, pesanan asrama bisa diambil di loker biru pintu timur.',
      { valid: true },
    );
    await stack.webhook(stack.message(phone, 'ambil makanan di asrama di mana ya?'));
    const faqReply = await waitFor('FAQ reply at WAHA', () => stack.sentTexts().find((message) => message.chatId === `${phone}@c.us`));
    assert.match(faqReply.text, /loker biru/i);
    await waitFor('FAQ bot turn saved', async () => (await stack.db.query("SELECT id FROM chat_messages WHERE chat_key = $1 AND sender_role = 'bot'", [phone])).rowCount === 1);

    llmPlan({ handling: 'owner', topics: ['change'] });
    await stack.webhook(stack.message(phone, 'tolong ganti lokasi antar besok ya'));
    const notice = await waitFor('handoff notice at WAHA', () => stack.sentTexts().find((message) => message.chatId === `${phone}@c.us` && message.text.includes('chat ini dialihkan ke admin')));
    assert.equal(notice.text, '[_chat ini dialihkan ke admin, mohon ditunggu_]');
    const held = await draftOf(phone);
    assert.equal(held.owner_takeover, true);
    assert.equal((await stack.db.query("SELECT count(*)::int AS n FROM outbox_messages WHERE chat_key = $1 AND kind = 'HANDOFF_NOTICE'", [phone])).rows[0].n, 1);
    await waitFor('handoff bot turn saved', async () => (await stack.db.query("SELECT id FROM chat_messages WHERE chat_key = $1 AND sender_role = 'bot'", [phone])).rowCount === 2);
  });

  await t.test('the bot stays silent while the owner is typing', async () => {
    const phone = '6281300000004';
    llmPlan();
    await stack.webhook(stack.message(phone, 'halo min'));
    await stack.webhook(stack.message(phone, 'iya kak, saya bantu', { fromMe: true, source: 'app' }));
    await waitFor('decision', async () => (await decisions(phone)).length);
    assert.equal(stack.router.requests.length, 0, 'the LLM must not even be asked');
    assert.equal((await stack.db.query('SELECT count(*)::int AS n FROM outbox_messages WHERE chat_key = $1', [phone])).rows[0].n, 0);
  });

  for (const [name, behavior] of [['answers 500', { status: 500 }], ['resets the connection', 'reset'], ['never answers', 'hang'], ['answers nonsense', { body: '<html>' }]]) {
    await t.test(`when the LLM ${name}, the owner is alerted and the customer gets no made-up text`, async (t2) => {
      const phone = `62813000001${String(name.length).padStart(2, '0')}`;
      stack.router.behavior = behavior;
      t2.after(() => { stack.router.behavior = 'ok'; });
      await stack.webhook(stack.message(phone, 'kuota saya berapa?'));
      const draft = await draftOf(phone);
      assert.equal(draft.ai_action, 'ESCALATE_OWNER');
      assert.equal(draft.chat_held, true);
      assert.equal((await stack.db.query('SELECT count(*)::int AS n FROM outbox_messages WHERE chat_key = $1', [phone])).rows[0].n, 0);
    });
  }

  await t.test('WhatsApp sign-up, session status, pairing and QR work through both services', async () => {
    const phone = '6281300000050';
    assert.equal((await stack.api('POST', '/api/v1/auth/otp/request', { body: { phone: '0813-0000-0050', purpose: 'REGISTER' } })).status, 200);
    const [, otp] = /(\d{6})/.exec(stack.sentTexts().find((message) => message.chatId === `${phone}@c.us`).text);
    const registered = await stack.api('POST', '/api/v1/auth/register', { body: { phone, password: 'kata-sandi-uji', otp_code: otp, full_name: 'Siswa Baru' } });
    assert.equal(registered.status, 201, registered.text);
    assert.match(registered.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/);

    await stack.webhook({ status: 'SCAN_QR_CODE' }, { event: 'session.status' });
    await waitFor('SSE wa.status', () => events.find((event) => event.type === 'wa.status'));
    assert.equal((await stack.api('GET', '/api/v1/admin/config', { as: admin })).json.wa_status.status, 'SCAN_QR_CODE');
    assert.equal((await stack.api('GET', '/api/v1/admin/wa/status', { as: admin })).json.status, 'WORKING');
    const { reply } = stack.waha;
    stack.waha.reply = (request) => (request.path.endsWith('/request-code') ? { code: 'ABCD-EFGH' } : request.path.endsWith('/qr') ? { mimetype: 'image/png', data: 'aGk=' } : reply(request));
    assert.equal((await stack.api('POST', '/api/v1/admin/wa/pair-code', { as: admin, body: { phone_number: '0811 0000 000' } })).json.code, 'ABCD-EFGH');
    assert.equal((await stack.api('GET', '/api/v1/admin/wa/qr', { as: admin })).json.data, 'aGk=');
  });

  await t.test('every payload exchanged above matches Contract 2 exactly', () => {
    const exchanges = stack.exchanges();
    for (const { route, key, status, request, response } of exchanges) {
      assert.equal(key, INTERNAL_KEY, `${route} was called without the internal key`);
      if (route === 'GET /health') continue;
      assert.ok(CONTRACT[route], `undocumented internal route: ${route}`);
      assert.equal(status, 200, `${route}: ${JSON.stringify(response)}`);
      for (const [index, payload] of [request, response].entries()) {
        const { error } = CONTRACT[route][index].validate(payload, { abortEarly: false, convert: false });
        assert.equal(error, undefined, `${route} ${index ? 'response' : 'request'}: ${error?.message}\n${JSON.stringify(payload)}`);
      }
    }
    assert.deepEqual(Object.keys(CONTRACT).filter((route) => !exchanges.some((exchange) => exchange.route === route)), [], 'contract routes never exercised');
  });
});
