import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { testConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';
import express from 'express';

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('Google is optional and disabled without a Web client ID', async t => {
  const origin = await listen(t, createApp({}));
  const res = await fetch(origin + '/api/v1/auth/google/config');
  assert.deepEqual(await res.json(), { client_id: null, nonce: null });
  assert.equal(res.headers.get('set-cookie'), null);
});

test('Google sign-in and WhatsApp pairing with PostgreSQL', async t => {
  const control = createPool(process.env.DATABASE_URL);
  const name = 'link_test_' + randomUUID().replaceAll('-', '');
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = '/' + name;
  await control.query(`CREATE DATABASE "${name}"`);
  const db = createPool(url.toString());
  t.after(async () => {
    await db.end();
    await control.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    await control.end();
  });
  await migrate(db);

  const messages = [];
  const ae = express();
  ae.use(express.json());
  ae.post('/internal/wa/send', (req, res) => {
    assert.equal(req.get('X-Internal-Api-Key'), testConfig.internalApiKey);
    messages.push(req.body);
    res.json({ wamid: randomUUID(), dry_run: req.body.chat_id === '628000000099@c.us' });
  });
  const config = { ...testConfig, nodeEnv: 'production', googleClientId: '123-test.apps.googleusercontent.com',
    waBusinessPhone: '628000000000', aeApiUrl: await listen(t, ae) };
  const origin = await listen(t, createApp(db, config));
  const auth = '/api/v1/auth';
  const google = auth + '/google';
  const webhook = '/internal/auth/google/whatsapp';
  const internal = { 'X-Internal-Api-Key': config.internalApiKey };
  const phone = '628000000001';
  const code = () => messages.at(-1).text.match(/\b\d{6}\b/)[0];
  const payloads = new Map();
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ idToken, audience }) => {
    if (audience !== config.googleClientId || !payloads.has(idToken)) throw new Error('Invalid credential');
    return { getPayload: () => payloads.get(idToken) };
  });

  async function call(path, body, cookie = '', headers = {}, method = body ? 'POST' : 'GET') {
    const response = await fetch(origin + path, {
      method, headers: { cookie, 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, data: await response.json(), cookies: response.headers.getSetCookie() };
  }

  async function start(sub, overrides = {}, headers = {}) {
    const init = await call(google + '/config');
    assert.equal(init.data.client_id, config.googleClientId);
    assert.ok(!init.cookies[0].includes(init.data.nonce));
    const credential = randomUUID();
    payloads.set(credential, { sub, name: 'Student', nonce: init.data.nonce, exp: Date.now() / 1000 + 120,
      email: 'duplicate@example.org', ...overrides });
    const result = await call(google, { credential }, init.cookies[0].split(';')[0],
      { 'X-Forwarded-For': '192.0.2.' + payloads.size, ...headers });
    const link = result.cookies.find(c => c.startsWith('namirims_session_link=') && !c.includes('link=;'));
    if (link) {
      assert.match(link, /HttpOnly; Secure; SameSite=Lax/);
      assert.equal(result.data.user, undefined);
      const url = new URL(result.data.wa_url);
      assert.equal(url.origin + url.pathname, 'https://wa.me/' + config.waBusinessPhone);
      assert.match(url.searchParams.get('text'), /^NAMIRIMS-LINK [\w-]{32}$/);
      result.token = url.searchParams.get('text').split(' ')[1];
      result.cookie = link.split(';')[0];
    }
    return result;
  }

  await t.test('rejects wrong nonce, invalid credentials and cross-origin submission', async () => {
    assert.equal((await start('new', { nonce: 'other' })).status, 401);
    const init = await call(google + '/config');
    const cookie = init.cookies[0].split(';')[0];
    assert.equal((await call(google, { credential: 'invalid' }, cookie)).status, 401);
    assert.equal((await call(google, { credential: 'invalid' }, cookie, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  });

  await t.test('only the originating browser can complete a private pairing, exactly once', async () => {
    const { cookie, token } = await start('new');
    const message = { token, phone, wamid: 'msg1' };
    assert.equal((await call(webhook, message)).status, 401);
    assert.equal((await call(webhook, { ...message, phone: '123@lid' }, '', internal)).status, 400);
    assert.equal((await call(google + '/status', undefined, cookie)).data.phone_hint, null);
    assert.equal((await call(webhook, message, '', internal)).status, 200);
    await call(webhook, { ...message, phone: '628000000099' }, '', internal);
    assert.equal((await call(google + '/status')).status, 401);
    assert.equal((await call(auth + '/me', undefined, cookie.replace('_link=', '='))).status, 401);
    assert.deepEqual((await call(google + '/status', undefined, cookie)).data, { phone_hint: '••••0001', otp_sent: false });
    assert.equal((await call(google + '/otp', {}, cookie)).status, 200);
    assert.equal(messages.length, 1);
    assert.equal(messages[0].chat_id, phone + '@c.us');
    assert.equal((await call(auth + '/otp/request', { phone, purpose: 'REGISTER' })).status, 429);
    const other = await start('other');
    await call(webhook, { ...message, token: other.token }, '', internal);
    assert.equal((await call(google + '/status', undefined, other.cookie)).data.phone_hint, null);
    const verify = () => call(google + '/verify', { otp_code: code() }, cookie);
    assert.equal((await call(google + '/verify', { otp_code: code() }, other.cookie)).status, 400);
    assert.equal((await call(google + '/verify', { otp_code: '000000' }, cookie)).status, 400);
    const results = await Promise.all([verify(), verify()]);
    assert.equal(results.filter(r => r.status === 200).length, 1);
    const { data, cookies } = results.find(r => r.status === 200);
    assert.equal(data.user.phone, phone);
    assert.equal(data.user.role, 'STUDENT');
    assert.equal(data.user.phone_verified, true);
    assert.equal(data.user.google_sub, undefined);
    assert.equal(data.user.password_hash, undefined);
    const session = cookies.find(c => c.startsWith('namirims_session=')).split(';')[0];
    assert.equal((await call(auth + '/me', undefined, session)).data.user.id, data.user.id);
    assert.equal((await call('/api/v1/admin/manifest', undefined, session)).status, 403);
    assert.equal((await call(auth + '/login', { phone, password: 'bad' })).status, 401);
    assert.equal((await start('new')).data.user.id, data.user.id);
    assert.equal(messages.length, 1);
    assert.equal((await verify()).status, 401);
  });

  await t.test('manual fallback preserves student profile, rejects Admin, disabled and conflicting links', async () => {
    for (const [index, role, active, subject] of [
      [2, 'STUDENT', true, null], [3, 'ADMIN', true, null],
      [4, 'STUDENT', false, null], [5, 'STUDENT', true, 'bound'],
    ]) {
      const number = '62800000000' + index;
      const { rows: [old] } = await db.query(
        `INSERT INTO users (role, phone, full_name, password_hash, is_active, google_sub, phone_verified)
         VALUES ($1,$2,'Original','test-hash',$3,$4,TRUE) RETURNING id`, [role, number, active, subject]);
      const { cookie } = await start('manual' + index);
      assert.equal((await call(google + '/otp', { phone: '0' + number.slice(2) }, cookie)).status, 200);
      const result = await call(google + '/verify', { otp_code: code() }, cookie);
      if (index === 2) {
        assert.equal(result.data.user.id, old.id);
        assert.equal(result.data.user.full_name, 'Original');
      } else {
        assert.equal(result.status, 409);
        assert.equal((await db.query('SELECT google_sub FROM users WHERE id=$1', [old.id])).rows[0].google_sub, subject);
      }
    }
  });

  await t.test('failed delivery cannot be verified and resends keep the cooldown', async () => {
    const { cookie } = await start('delivery');
    assert.equal((await call(google + '/otp', { phone: '628000000099' }, cookie)).status, 503);
    assert.equal((await call(google + '/status', undefined, cookie)).data.otp_sent, false);
    assert.equal((await call(google + '/verify', { otp_code: code() }, cookie)).status, 400);
    assert.equal((await call(google + '/otp', {}, cookie)).status, 429);
  });

  await t.test('expired and exhausted codes cannot link an account', async () => {
    for (const expired of [true, false]) {
      const number = expired ? '628000000088' : '628000000089';
      const { cookie } = await start('expiry-' + number);
      const headers = { 'X-Forwarded-For': '192.0.2.88' };
      assert.equal((await call(google + '/otp', { phone: number }, cookie, headers)).status, 200);
      const verify = otp_code => call(google + '/verify', { otp_code }, cookie);
      if (expired) {
        await db.query('UPDATE phone_otps SET expires_at = NOW() WHERE phone = $1', [number]);
      } else {
        for (let i = 0; i < 5; i++) assert.equal((await verify('000000')).status, 400);
      }
      assert.equal((await verify(code())).status, 400);
      assert.equal((await db.query('SELECT id FROM users WHERE phone = $1', [number])).rowCount, 0);
    }
  });

  await t.test('admin can edit a linked student profile but cannot replace the verified number', async () => {
    const { rows: [admin] } = await db.query("SELECT id FROM users WHERE role = 'ADMIN'");
    const { rows: [student] } = await db.query('SELECT id FROM users WHERE phone = $1', [phone]);
    const session = jwt.sign({}, config.jwtSecret, { subject: admin.id, expiresIn: 60 });
    const patch = body => call('/api/v1/admin/customers/' + student.id, body,
      config.cookieName + '=' + session, {}, 'PATCH');
    assert.equal((await patch({ phone: '628000000098' })).status, 409);
    const result = await patch({ full_name: 'New name', phone });
    assert.equal(result.status, 200);
    assert.equal(result.data.customer.phone, phone);
    assert.equal(result.data.customer.google_sub, undefined);
    await db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [student.id]);
    assert.equal((await start('new')).status, 409);
  });

  await t.test('IP limit spans both OTP routes and uses the immediate proxy address only', async () => {
    const headers = { 'X-Forwarded-For': '198.51.100.5, 192.0.2.1' };
    const { cookie, status } = await start('limited', {}, headers);
    assert.equal(status, 200);
    for (let i = 0; i < 10; i++) {
      assert.equal((await call(auth + '/otp/request', { phone, purpose: 'REGISTER' }, '', headers)).status, 429);
    }
    const body = { phone: '628000000077' };
    assert.equal((await call(google + '/otp', body, cookie, { 'X-Forwarded-For': '192.0.2.1' })).status, 429);
    assert.equal((await call(google + '/otp', body, cookie, { 'X-Forwarded-For': '192.0.2.2' })).status, 200);
  });
});
