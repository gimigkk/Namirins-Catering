import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { createOutboxWorker } from '../src/services/outbox.js';
import { createApp } from '../src/app.js';
import { testConfig } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { detectImageMime, generateReferenceCode } from '../src/services/payment-proof.js';
import { todayWib } from '../src/services/wib.js';

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const WEBP_BYTES = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0x00, 0x00, 0x00]), Buffer.from('WEBP'), Buffer.from('VP8 ')]);

test('detectImageMime validates magic bytes strictly and reference code format matches contract', () => {
  assert.equal(detectImageMime(JPEG_BYTES), 'image/jpeg');
  assert.equal(detectImageMime(PNG_BYTES), 'image/png');
  assert.equal(detectImageMime(WEBP_BYTES), 'image/webp');
  assert.equal(detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageMime(Buffer.from('<!doctype html><html><body>x</body></html>')), null);
  assert.equal(detectImageMime(Buffer.from('%PDF-1.7\nhello world')), null);
  assert.equal(detectImageMime(Buffer.alloc(4)), null);
  assert.match(generateReferenceCode(new Date('2026-12-20T10:00:00Z')), /^NMR-20261220-[A-Z0-9]{4}$/);
});

test('checkout payment lifecycle end-to-end on PostgreSQL 16', async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip('DATABASE_URL not set; skipping PostgreSQL integration test');
    return;
  }

  const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await control.connect();
  const databaseName = `fs_checkout_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${databaseName}`;
  let database;
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (database) await database.end();
    await control.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await control.end();
  });

  await control.query(`CREATE DATABASE "${databaseName}"`);
  database = createPool(url.toString());
  await migrate(database);

  const { rows: [admin] } = await database.query(`
    INSERT INTO users (role, phone, password_hash, full_name)
    VALUES ('ADMIN', '628111111111', 'hash', 'Admin Test') RETURNING id, role, full_name
  `);
  const { rows: [studentA] } = await database.query(`
    INSERT INTO users (role, phone, password_hash, full_name, dorm_cluster, room_detail)
    VALUES ('STUDENT', '628222222222', 'hash', 'Mahasiswa A', 'Asrama IPB', 'C1-101') RETURNING id, role, full_name
  `);
  const { rows: [studentB] } = await database.query(`
    INSERT INTO users (role, phone, password_hash, full_name, dorm_cluster)
    VALUES ('STUDENT', '628333333333', 'hash', 'Mahasiswa B', 'Kost') RETURNING id, role, full_name
  `);
  const { rows: [pkg1] } = await database.query(`
    INSERT INTO packages (code, name, tier, meals_included, price_idr)
    VALUES ('PKT_5_PAGI', 'Paket 5 Pagi', 'hemat', 5, 80000) RETURNING *
  `);
  const { rows: [pkg2] } = await database.query(`
    INSERT INTO packages (code, name, tier, meals_included, price_idr)
    VALUES ('PKT_10_FULL', 'Paket 10 Full', 'reguler', 10, 150000) RETURNING *
  `);
  const { rows: [pkg3] } = await database.query(`
    INSERT INTO packages (code, name, tier, meals_included, price_idr)
    VALUES ('PKT_15_FULL', 'Paket 15 Full', 'reguler', 15, 220000) RETURNING *
  `);
  const { rows: [pkg4] } = await database.query(`
    INSERT INTO packages (code, name, tier, meals_included, price_idr)
    VALUES ('PKT_20_FULL', 'Paket 20 Full', 'reguler', 20, 290000) RETURNING *
  `);

  const app = createApp(database, testConfig);
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const cookieFor = (user) => {
    const token = jwt.sign({}, testConfig.jwtSecret, { subject: user.id, algorithm: 'HS256', expiresIn: 3600 });
    return `${testConfig.cookieName}=${token}`;
  };
  const cA = cookieFor(studentA);
  const cB = cookieFor(studentB);
  const cAdmin = cookieFor(admin);

  const today = todayWib();

  // Student without complete delivery address can open checkout draft,
  // and can save a long custom ("Lainnya") street address via PATCH /profile.
  const rOpenNoAddr = await fetch(`${base}/student/subscriptions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cB },
    body: JSON.stringify({ package_id: pkg1.id, start_date: today }),
  });
  assert.equal(rOpenNoAddr.status, 201);
  const subBId = (await rOpenNoAddr.json()).subscription.id;
  const rProofNoAddrB = await fetch(`${base}/student/subscriptions/${subBId}/proof`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg', Cookie: cB },
    body: JPEG_BYTES,
  });
  assert.equal(rProofNoAddrB.status, 400);
  assert.equal((await rProofNoAddrB.json()).error.code, 'ADDRESS_REQUIRED');
  const longAddr = 'Jl. Babakan Raya No. 12 RT 03/02, Kel. Dramaga, Kec. Dramaga | Patokan: Depan Indomaret';
  const rSaveCustomAddr = await fetch(`${base}/student/profile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cB },
    body: JSON.stringify({ dorm_cluster: 'Apartemen Taman Melati', room_detail: longAddr }),
  });
  assert.equal(rSaveCustomAddr.status, 200);
  assert.equal((await rSaveCustomAddr.json()).profile.room_detail, longAddr);
  await fetch(`${base}/student/subscriptions/${subBId}`, { method: 'DELETE', headers: { Cookie: cB } });

  // Create order + snapshot price + reuse duplicate
  const r1 = await fetch(`${base}/student/subscriptions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({ package_id: pkg1.id, start_date: today }),
  });
  assert.equal(r1.status, 201);
  const created = await r1.json();
  assert.equal(created.reused, false);
  assert.equal(created.subscription.amount_idr, 80000);
  assert.match(created.subscription.reference_code, /^NMR-\d{8}-[A-Z0-9]{4}$/);
  const subId = created.subscription.id;

  // Duplicate click reuses same UNPAID order
  const rReuse = await fetch(`${base}/student/subscriptions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({ package_id: pkg1.id }),
  });
  assert.equal(rReuse.status, 200);
  const reused = await rReuse.json();
  assert.equal(reused.reused, true);
  assert.equal(reused.subscription.id, subId);

  // Price update on package does NOT mutate snapshotted amount_idr
  await database.query('UPDATE packages SET price_idr = 99000 WHERE id = $1', [pkg1.id]);
  const rCheckout = await fetch(`${base}/student/subscriptions/${subId}/checkout`, {
    headers: { Cookie: cA },
  });
  assert.equal(rCheckout.status, 200);
  const checkoutData = await rCheckout.json();
  assert.equal(checkoutData.checkout.amount_idr, 80000);
  assert.equal(checkoutData.checkout.current_price_idr, 99000);
  assert.equal(checkoutData.payment_info.qris_image_url, '/qris-namirims.jpg');
  assert.equal(checkoutData.payment_info.merchant_name, 'Namirims');
  assert.equal(checkoutData.payment_info.nmid, 'ID1025382308589');
  assert.equal(checkoutData.payment_info.is_placeholder, false);

  // IDOR protection: Student B cannot read/patch/upload/delete Student A's order
  assert.equal((await fetch(`${base}/student/subscriptions/${subId}/checkout`, { headers: { Cookie: cB } })).status, 404);
  assert.equal((await fetch(`${base}/student/subscriptions/${subId}/proof`, { headers: { Cookie: cB } })).status, 404);
  assert.equal((await fetch(`${base}/student/subscriptions/${subId}/proof`, {
    method: 'PUT', headers: { 'Content-Type': 'image/jpeg', Cookie: cB }, body: JPEG_BYTES,
  })).status, 404);
  assert.equal((await fetch(`${base}/student/subscriptions/${subId}`, {
    method: 'DELETE', headers: { Cookie: cB },
  })).status, 404);

  // Reject spoofed SVG pretending to be JPEG & reject > 3 MB
  const rSpoof = await fetch(`${base}/student/subscriptions/${subId}/proof`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg', Cookie: cA },
    body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  });
  assert.equal(rSpoof.status, 400);
  const rTooLarge = await fetch(`${base}/student/subscriptions/${subId}/proof`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/png', Cookie: cA },
    body: Buffer.concat([PNG_BYTES, Buffer.alloc(3 * 1024 * 1024 + 64)]),
  });
  assert.equal(rTooLarge.status, 413);

  // Reject unknown menu option IDs
  const rBadMenu = await fetch(`${base}/student/subscriptions/${subId}/checkout`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({ menu_preferences: ['menu-fiktif'] }),
  });
  assert.equal(rBadMenu.status, 400);

  // Valid upload + note + menu preferences patch + stream proof headers
  const rPatch = await fetch(`${base}/student/subscriptions/${subId}/checkout`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({
      customer_note: 'A.n. Mahasiswa A via GoPay',
      payment_method: 'QRIS',
      menu_preferences: ['menu-katsu-mentai', 'menu-teriyaki-bowl'],
    }),
  });
  assert.equal(rPatch.status, 200);
  const patchedCheckout = (await rPatch.json()).checkout;
  assert.equal(patchedCheckout.customer_note, 'A.n. Mahasiswa A via GoPay');
  assert.deepEqual(patchedCheckout.menu_preferences, ['menu-katsu-mentai', 'menu-teriyaki-bowl']);
  assert.deepEqual(patchedCheckout.menu_preference_labels, [
    'Chicken Katsu Saus Mentai',
    'Rice Bowl Ayam Teriyaki Mix Sayur',
  ]);

  // Clearing room_detail blocks proof upload until address is filled again
  await database.query('UPDATE users SET room_detail = NULL WHERE id = $1', [studentA.id]);
  const rProofNoAddr = await fetch(`${base}/student/subscriptions/${subId}/proof`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg', Cookie: cA },
    body: JPEG_BYTES,
  });
  assert.equal(rProofNoAddr.status, 400);
  assert.equal((await rProofNoAddr.json()).error.code, 'ADDRESS_REQUIRED');
  await database.query("UPDATE users SET room_detail = 'C1-101' WHERE id = $1", [studentA.id]);

  const rUpload = await fetch(`${base}/student/subscriptions/${subId}/proof`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg', Cookie: cA },
    body: JPEG_BYTES,
  });
  assert.equal(rUpload.status, 200);
  assert.equal((await rUpload.json()).payment.payment_status, 'SUBMITTED');

  const proofUrl = base + '/admin/subscriptions/' + subId + '/proof';
  assert.equal((await fetch(proofUrl)).status, 401);
  const duplicate = await fetch(base + '/student/subscriptions/' + subId + '/proof', {
    method: 'PUT', headers: { 'Content-Type': 'image/jpeg', Cookie: cA }, body: JPEG_BYTES,
  });
  assert.equal(duplicate.status, 200);
  const key = ['payment:' + subId];
  const alerts = async () => (await database.query(
    'SELECT * FROM outbox_messages WHERE chat_key = $1 ORDER BY created_at', key,
  )).rows;
  assert.equal((await alerts()).length, 1);
  const sent = [];
  let online = false;
  const worker = createOutboxWorker({ db: database, ae: {
    getStatus: async () => ({ status: 'WORKING', me_phone: '628111111111' }),
    sendWaMessage: async (msg) => {
      if (!online) throw new Error('offline');
      sent.push(msg);
      return { wamid: 'proof-test' };
    },
  } });
  await worker.runOnce();
  assert.equal((await alerts())[0].attempts, 1);
  assert.equal((await alerts())[0].status, 'PENDING');
  await database.query('UPDATE outbox_messages SET next_retry_at = NOW() WHERE chat_key = $1', key);
  const setRecipient = (phone) => fetch(base + '/admin/config', {
    method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cAdmin },
    body: JSON.stringify({ payment_notification_phone: phone }),
  });
  assert.equal((await setRecipient('0812-3456-7890')).status, 200);
  online = true;
  await worker.runOnce();
  assert.equal((await alerts())[0].status, 'SENT');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chatId, '6281234567890@c.us');
  const checkoutResponse = await fetch(base + '/student/subscriptions/' + subId + '/checkout', { headers: { Cookie: cA } });
  assert.equal(checkoutResponse.status, 200);
  assert.doesNotMatch(await checkoutResponse.text(), /6281234567890|payment_notification_phone/);
  assert.equal((await setRecipient('')).status, 200);
  assert.equal(sent[0].sendSeen, false);
  assert.ok(sent[0].text.includes('https://namirims.raftfeed.dev/admin#proof=' + subId));
  assert.doesNotMatch(sent[0].text, /api.v1|data:image|C1-101/);
  assert.equal((await alerts())[0].record_as_bot_turn, false);

  const rProof = await fetch(`${base}/student/subscriptions/${subId}/proof`, { headers: { Cookie: cA } });
  assert.equal(rProof.status, 200);
  assert.equal(rProof.headers.get('content-type'), 'image/jpeg');
  assert.equal(rProof.headers.get('x-content-type-options'), 'nosniff');
  assert.match(rProof.headers.get('cache-control') || '', /no-store/);
  assert.deepEqual(Buffer.from(await rProof.arrayBuffer()), JPEG_BYTES);

  // Cannot change start_date after SUBMITTED
  const rChangeDate = await fetch(`${base}/student/subscriptions/${subId}/checkout`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({ start_date: today }),
  });
  assert.equal(rChangeDate.status, 409);

  // Admin list includes payment metadata without leaking proof_bytes; admin can stream proof; student cannot access admin proof
  assert.equal((await fetch(`${base}/admin/subscriptions/${subId}/proof`, { headers: { Cookie: cA } })).status, 403);
  const rAdminList = await fetch(`${base}/admin/subscriptions`, { headers: { Cookie: cAdmin } });
  assert.equal(rAdminList.status, 200);
  const adminSub = (await rAdminList.json()).subscriptions.find((s) => s.id === subId);
  assert.equal(adminSub.has_proof, true);
  assert.equal(adminSub.payment_status, 'SUBMITTED');
  assert.equal(adminSub.amount_idr, 80000);
  assert.deepEqual(adminSub.menu_preferences, ['menu-katsu-mentai', 'menu-teriyaki-bowl']);
  assert.deepEqual(adminSub.menu_preference_labels, [
    'Chicken Katsu Saus Mentai',
    'Rice Bowl Ayam Teriyaki Mix Sayur',
  ]);
  assert.equal('proof_bytes' in adminSub, false);

  const rAdminProof = await fetch(`${base}/admin/subscriptions/${subId}/proof`, { headers: { Cookie: cAdmin } });
  assert.equal(rAdminProof.status, 200);
  assert.equal(rAdminProof.headers.get('content-type'), 'image/jpeg');

  // Admin reject with allow_reupload keeps PENDING_PAYMENT so student can re-upload WebP
  const rRejReup = await fetch(`${base}/admin/subscriptions/${subId}/reject`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cAdmin },
    body: JSON.stringify({ reason: 'Nominal terpotong', allow_reupload: true }),
  });
  assert.equal(rRejReup.status, 200);
  const rAfterRej = await (await fetch(`${base}/student/subscriptions/${subId}/checkout`, { headers: { Cookie: cA } })).json();
  assert.equal(rAfterRej.checkout.status, 'PENDING_PAYMENT');
  assert.equal(rAfterRej.checkout.payment_status, 'REJECTED');
  assert.equal(rAfterRej.checkout.reject_reason, 'Nominal terpotong');

  await database.query(`
    INSERT INTO app_config (key, value) VALUES ('payment_info', '{"whatsapp_phone":"628222222222"}')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `);
  const rReup = await fetch(`${base}/student/subscriptions/${subId}/proof`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/webp', Cookie: cA },
    body: WEBP_BYTES,
  });
  assert.equal(rReup.status, 200);
  assert.equal((await rReup.json()).payment.payment_status, 'SUBMITTED');

  assert.equal((await alerts())[1].wa_chat_id, '628222222222@c.us');

  // Enforce max 3 pending orders per student
  const r2 = await fetch(`${base}/student/subscriptions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({ package_id: pkg2.id }),
  });
  const r3 = await fetch(`${base}/student/subscriptions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({ package_id: pkg3.id }),
  });
  assert.equal(r2.status, 201);
  assert.equal(r3.status, 201);
  const r4 = await fetch(`${base}/student/subscriptions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cA },
    body: JSON.stringify({ package_id: pkg4.id }),
  });
  assert.equal(r4.status, 409);

  // Student cancels one pending order cleanly
  const sub2Id = (await r2.json()).subscription.id;
  assert.equal((await fetch(`${base}/student/subscriptions/${sub2Id}`, { method: 'DELETE', headers: { Cookie: cA } })).status, 200);

  // Admin approves subId -> VERIFIED, deliveries scheduled, further proof uploads rejected 409
  const rApp = await fetch(`${base}/admin/subscriptions/${subId}/approve`, {
    method: 'POST', headers: { Cookie: cAdmin },
  });
  assert.equal(rApp.status, 200);
  await worker.runOnce();
  assert.equal((await alerts()).length, 2);
  assert.equal((await alerts())[1].last_error, 'PROOF_SUPERSEDED');
  assert.equal(sent.length, 1);
  const { rows: [payRow] } = await database.query(
    'SELECT payment_status, verified_by FROM subscription_payments WHERE subscription_id = $1',
    [subId],
  );
  assert.equal(payRow.payment_status, 'VERIFIED');
  assert.equal(payRow.verified_by, admin.id);
  const { rows: deliveries } = await database.query(
    'SELECT COUNT(*)::int AS n FROM catering_deliveries WHERE subscription_id = $1',
    [subId],
  );
  assert.equal(deliveries[0].n, 5);
  assert.equal((await fetch(`${base}/student/subscriptions/${subId}/proof`, {
    method: 'PUT', headers: { 'Content-Type': 'image/jpeg', Cookie: cA }, body: JPEG_BYTES,
  })).status, 409);
});
