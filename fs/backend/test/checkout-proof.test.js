// Paying: hostile files, order limits, and which WhatsApp number is told about a new proof.
import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { createAeClient } from '../src/services/ae-client.js';
import { loadMenuLabelMap, loadTodayAndUpcomingMenus, resolveLabelsFromMap } from '../src/services/menus.js';
import { createOutboxWorker } from '../src/services/outbox.js';
import { loadPaymentInfo } from '../src/services/payment-proof.js';
import { todayWib } from '../src/services/wib.js';
import { addDays, assertErrorEnvelope, createDatabase, makeAdmin, makePackage, makeUser, startAe, startApp } from '../test-support/harness.js';

const { db } = await createDatabase({ after });
// Production trusts the address Caddy forwards, so every upload can come from its own phone.
const { call } = await startApp({ after }, { db, config: { nodeEnv: 'production' } });
beforeEach(() => db.query('DELETE FROM outbox_messages'));
let phones = 0;
const admin = await makeAdmin(db);
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const image = (size, fill = 0) => Buffer.concat([PNG, Buffer.alloc(size - PNG.length, fill)]);
const LIMIT = 3 * 1024 * 1024;

async function order(overrides = {}) {
  const [customer, pack] = [await makeUser(db, overrides), await makePackage(db)];
  const response = await call('POST', '/api/v1/student/subscriptions', { as: customer, body: { package_id: pack.id } });
  assert.equal(response.status, 201, response.text);
  return { customer, pack, id: response.json.subscription.id };
}
const upload = ({ id, customer }, raw, type = 'image/png', headers = {}) => call('PUT', `/api/v1/student/subscriptions/${id}/proof`, { as: customer, raw, headers: { 'Content-Type': type, 'X-Forwarded-For': `10.1.${(phones += 1) >> 8}.${phones & 255}`, ...headers } });
const alerts = async (id) => (await db.query('SELECT id::int, wa_chat_id, status, last_error, kind, record_as_bot_turn FROM outbox_messages WHERE chat_key = $1 ORDER BY id', [`payment:${id}`])).rows;

test('only a real JPG, PNG or WebP up to exactly 3 MiB is stored, whatever its name or type claims', async () => {
  const target = await order();
  const text = (value) => Buffer.from(value);
  for (const [label, body, type, status] of [
    ['HTML named image/jpeg', text('<html><script>alert(1)</script></html>'), 'image/jpeg', 400],
    ['SVG with script named image/png', text('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'), 'image/png', 400],
    ['PHP named image/jpeg', text('<?php system($_GET["c"]); ?>'), 'image/jpeg', 400],
    ['Windows program named image/png', Buffer.concat([text('MZ'), Buffer.alloc(64)]), 'image/png', 400],
    ['zip named image/webp', Buffer.concat([text('PK\x03\x04'), Buffer.alloc(64)]), 'image/webp', 400],
    ['GIF', Buffer.concat([text('GIF89a'), Buffer.alloc(64)]), 'image/png', 400],
    ['RIFF that is a WAV', Buffer.concat([text('RIFF\0\0\0\0WAVE'), Buffer.alloc(64)]), 'image/webp', 400],
    ['a PNG signature alone', PNG, 'image/png', 400],
    ['0 bytes', Buffer.alloc(0), 'image/png', 400],
    ['an honest SVG type', text('<svg/>'), 'image/svg+xml', 400],
    ['multipart form', image(64), 'multipart/form-data; boundary=x', 400],
    ['3 MiB + 1 byte', image(LIMIT + 1), 'image/png', 413],
  ]) assertErrorEnvelope(await upload(target, body, type), status, status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_IMAGE', label);
  assert.equal((await alerts(target.id)).length, 0, 'a refused file must not alert the kitchen');

  // The declared type is ignored: the stored type is what the bytes are.
  const accepted = await upload(target, image(LIMIT), 'image/jpeg', { 'Content-Disposition': 'attachment; filename="../../proof.php.jpg"' });
  assert.equal(accepted.status, 200, accepted.text);
  assert.deepEqual([accepted.json.payment.proof_mime, accepted.json.payment.proof_size], ['image/png', LIMIT]);
  for (const path of [`/api/v1/admin/subscriptions/${target.id}/proof`, `/api/v1/student/subscriptions/${target.id}/proof`]) {
    const served = await call('GET', path, { as: path.includes('admin') ? admin : target.customer });
    assert.equal(served.status, 200);
    assert.deepEqual(['content-type', 'x-content-type-options', 'cache-control'].map((name) => served.headers.get(name)), ['image/png', 'nosniff', 'private, no-store']);
  }
  assertErrorEnvelope(await call('GET', `/api/v1/student/subscriptions/${target.id}/proof`, { as: await makeUser(db) }), 404, 'PROOF_NOT_FOUND');
});

test('uploading the same proof again alerts once, a different one alerts again and withdraws the first alert', async (t) => {
  const target = await order();
  const [first, second] = await Promise.all([upload(target, image(64)), upload(target, image(64))]);
  assert.deepEqual([first.status, second.status], [200, 200]);
  assert.equal((await alerts(target.id)).length, 1, 'a double tap alerted twice');
  assert.equal((await upload(target, image(64, 7))).status, 200);
  assert.equal((await alerts(target.id)).length, 2);

  await db.query("INSERT INTO app_config (key, value) VALUES ('payment_notification_phone', '\"6281200000077\"') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value");
  const ae = await startAe(t);
  await createOutboxWorker({ db, ae: createAeClient({ baseUrl: ae.url, internalApiKey: 'k' }) }).runOnce();
  assert.deepEqual((await alerts(target.id)).map(({ status, last_error: error }) => [status, error]), [['FAILED', 'PROOF_SUPERSEDED'], ['SENT', null]]);
  assert.deepEqual(ae.requests.map(({ body }) => [body.chat_id, body.send_seen]), [['6281200000077@c.us', false]]);
  assert.match(ae.requests[0].body.text, new RegExp(`Referensi NMR-\\d{8}-\\w{4}[\\s\\S]*#proof=${target.id}`));
});

test('a payment alert goes to the configured number, else the business number, else the paired phone', async (t) => {
  const setting = async (key, value) => (value === null ? db.query('DELETE FROM app_config WHERE key = $1', [key])
    : db.query('INSERT INTO app_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(value)]));
  let session = { status: 'WORKING', me_phone: '628110000001' };
  const ae = await startAe(t, (path) => (path.endsWith('/status') ? session : { wamid: `w-${ae.requests.length}`, dry_run: false }));
  const worker = createOutboxWorker({ db, ae: createAeClient({ baseUrl: ae.url, internalApiKey: 'k' }) });
  async function dispatch(before, atSend = before) {
    await setting('payment_info', before.info ? { whatsapp_phone: before.info } : null);
    await setting('payment_notification_phone', before.override ?? null);
    const target = await order();
    assert.equal((await upload(target, image(64))).status, 200);
    await setting('payment_notification_phone', atSend.override ?? null);
    const sentBefore = ae.requests.length;
    await worker.runOnce();
    const [alert] = await alerts(target.id);
    const send = ae.requests.slice(sentBefore).find(({ path }) => path.endsWith('/send'));
    return { to: send?.body.chat_id, alert };
  }
  assert.equal((await dispatch({ override: '628120000002', info: '628110000003' })).to, '628120000002@c.us');
  assert.equal((await dispatch({ info: '628110000003' })).to, '628110000003@c.us');
  assert.equal((await dispatch({})).to, '628110000001@c.us');
  assert.equal((await dispatch({}, { override: '628120000004' })).to, '628120000004@c.us', 'a number changed while the alert waits must be used');
  assert.equal((await dispatch({ info: 'not a phone' })).to, '628110000001@c.us', 'an unusable stored number must not swallow alerts');
  for (const [label, state, override] of [['logged-out session', { status: 'SCAN_QR_CODE', me_phone: null }], ['session without a phone', { status: 'WORKING', me_phone: null }], ['invalid override', session, '0812']]) {
    session = state;
    const { to, alert } = await dispatch({ override });
    assert.equal(to, undefined, label);
    assert.deepEqual([alert.status, Boolean(alert.last_error)], ['PENDING', true], `${label}: the alert must be retried, not lost`);
  }
  assert.ok((await db.query("SELECT bool_and(kind = 'ADMIN_MANUAL' AND NOT record_as_bot_turn) AS ok FROM outbox_messages WHERE chat_key LIKE 'payment:%'")).rows[0].ok, 'alerts must stay out of customer chats');
});

test('an order that was approved or cancelled sends no alert that is still queued', async (t) => {
  const ae = await startAe(t);
  for (const close of [
    ({ id }) => call('POST', `/api/v1/admin/subscriptions/${id}/approve`, { as: admin }),
    ({ id, customer }) => call('DELETE', `/api/v1/student/subscriptions/${id}`, { as: customer }),
    ({ id }) => call('POST', `/api/v1/admin/subscriptions/${id}/reject`, { as: admin, body: { reason: 'buram', allow_reupload: true } }),
  ]) {
    const target = await order();
    await upload(target, image(64));
    assert.equal((await close(target)).status, 200);
    await createOutboxWorker({ db, ae: createAeClient({ baseUrl: ae.url, internalApiKey: 'k' }) }).runOnce();
    assert.equal((await alerts(target.id))[0].last_error, 'PROOF_SUPERSEDED');
  }
  assert.ok(ae.requests.every(({ body }) => !body.text.includes('Bukti pembayaran')), 'an outdated alert was sent');
});

test('the start date is limited to today through 30 days ahead in WIB', async () => {
  const pack = await makePackage(db);
  for (const [offset, status] of [[-1, 400], [0, 201], [30, 201], [31, 400]]) {
    const customer = await makeUser(db);
    const start = addDays(todayWib(), offset);
    const response = await call('POST', '/api/v1/student/subscriptions', { as: customer, body: { package_id: pack.id, start_date: start } });
    if (status === 400) assertErrorEnvelope(response, 400, 'INVALID_START_DATE');
    else assert.deepEqual([response.status, response.json.subscription.start_date], [201, start], `offset ${offset}`);
  }
});

test('a proof needs a complete address, also a custom one, and a retired package cannot be ordered', async () => {
  for (const [address, complete] of [
    [{ dorm_cluster: 'UNASSIGNED', room_detail: 'C1' }, false], [{ dorm_cluster: 'unassigned', room_detail: 'C1' }, false], [{ dorm_cluster: 'Asrama IPB', room_detail: null }, false],
    [{ dorm_cluster: 'Asrama IPB', room_detail: '   ' }, false], [{ dorm_cluster: 'Apartemen Melati', room_detail: 'Jl. Babakan Raya 12' }, true],
  ]) {
    const target = await order(address);
    const response = await upload(target, image(64));
    if (complete) assert.equal(response.status, 200, response.text);
    else assertErrorEnvelope(response, 400, 'ADDRESS_REQUIRED');
  }
  const customer = await makeUser(db);
  const retired = await makePackage(db, { is_active: false });
  assertErrorEnvelope(await call('POST', '/api/v1/student/subscriptions', { as: customer, body: { package_id: retired.id } }), 404, 'PACKAGE_NOT_FOUND');
});

test('menu wishes accept each known dish once and nothing else', async () => {
  const target = await order();
  const patch = (body) => call('PATCH', `/api/v1/student/subscriptions/${target.id}/checkout`, { as: target.customer, body });
  const labelMap = await loadMenuLabelMap(db);
  const optionIds = Array.from(labelMap.keys());
  assert.ok(optionIds.length >= 2);
  assert.deepEqual((await patch({ menu_preferences: optionIds })).json.checkout.menu_preferences, optionIds);
  for (const wrong of [['menu-unknown'], [optionIds[0], optionIds[0]], optionIds[0], [null]]) assertErrorEnvelope(await patch({ menu_preferences: wrong }), 400);
  assert.deepEqual((await patch({ menu_preferences: [] })).json.checkout.menu_preferences, []);
  assert.deepEqual(resolveLabelsFromMap(['menu-ayam-kecap-mie', 'retired-dish'], labelMap), ['Rice Bowl Ayam Kecap & Mie Pokcoy']);
  assert.deepEqual(resolveLabelsFromMap(null, labelMap), []);
});

test('damaged settings fall back to the official QRIS and an empty menu instead of breaking the checkout', async () => {
  const official = await loadPaymentInfo({ query: async () => ({ rows: [] }) });
  const stored = (value) => ({ query: async () => ({ rows: [{ value }] }) });
  for (const value of [null, 'x', [], { merchant_name: ' ', nmid: 5, qris_image_url: 'javascript:alert(1)', instructions: '', is_placeholder: 'yes', whatsapp_phone: '0812' },
    { qris_image_url: '//evil.example/qris.png' }, { qris_image_url: 'http://insecure.example/q.png' }, { qris_image_url: { a: 1 } }]) {
    assert.deepEqual(await loadPaymentInfo(stored(value)), official, JSON.stringify(value));
  }
  assert.deepEqual(await loadPaymentInfo({ query: async () => { throw new Error('down'); } }), official);
  const custom = { merchant_name: 'Namirims B', nmid: 'ID1', qris_image_url: 'https://cdn.example/q.png', instructions: 'Scan', is_placeholder: true, whatsapp_phone: '628110000001' };
  assert.deepEqual(await loadPaymentInfo(stored(custom)), custom);
  for (const query of [async () => { throw new Error('down'); }, async () => ({ rows: [] }), async () => ({ rows: [{ value: 'x' }] })]) assert.ok(!(await loadTodayAndUpcomingMenus({ query }, '2026-12-19')).today_menu?.morning);
});

test('one address can upload 20 proofs per quarter hour, others are not affected', async () => {
  const target = await order();
  const from = (address) => upload(target, image(64), 'image/png', { 'X-Forwarded-For': address });
  for (let i = 0; i < 20; i += 1) assert.equal((await from('10.9.9.9')).status, 200, `upload ${i + 1}`);
  assertErrorEnvelope(await from('10.9.9.9'), 429, 'RATE_LIMITED');
  assert.equal((await from('10.9.9.10')).status, 200);
});
