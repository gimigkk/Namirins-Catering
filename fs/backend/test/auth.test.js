import assert from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import test from 'node:test';
import bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import express from 'express';
import { testConfig } from '../src/config.js';
import { createAuthGuards } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errors.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { normalizePhone } from '../src/services/phone.js';

const phone = '628123456789';
const password = 'test-password';
const registration = { phone, password, full_name: 'Test Student', email: '', otp_code: '000000' };
const request = { phone, purpose: 'REGISTER' };
const reset = { phone, purpose: 'RESET_PASSWORD' };

function fakeDatabase() {
  const db = {
    otps: [],
    user: null,
    async connect() { return db; },
    release() {},
    async query(sql, args = []) {
      const [key, value, hash] = args;
      const rows = (...items) => ({ rows: items });
      const query = sql.trim().replace(/\s+/g, ' ');
      if (/^(BEGIN|COMMIT|ROLLBACK|SELECT pg_advisory)/.test(query)) return rows();
      if (query.startsWith('SELECT 1 FROM phone_otps')) {
        return db.otps.some(o => o.phone === key && Date.now() - o.created_at < 60000) ? rows({}) : rows();
      }
      if (query.startsWith('INSERT INTO phone_otps')) {
        db.otps.push({
          id: db.otps.length + 1, phone: key, purpose: value, code_hash: hash,
          attempts: 0, created_at: Date.now(), expires_at: Date.now() + 300000,
        });
        return rows();
      }
      if (query.startsWith('SELECT id, code_hash')) {
        const otp = db.otps.findLast(o => o.phone === key && o.purpose === value);
        return otp ? rows({ ...otp, expired: otp.expires_at <= Date.now() }) : rows();
      }
      if (query.startsWith('UPDATE phone_otps SET attempts')) {
        db.otps[key - 1].attempts++;
        return rows();
      }
      if (query.startsWith('UPDATE phone_otps SET consumed_at')) {
        db.otps[key - 1].consumed_at = Date.now();
        return rows({ id: key });
      }
      if (query.startsWith('INSERT INTO users')) {
        assert.match(query, /'STUDENT', TRUE/);
        db.user = {
          id: 'student-id', phone: key, password_hash: value, full_name: args[2], email: args[3],
          role: 'STUDENT', phone_verified: true, is_active: true,
        };
        return rows(db.user);
      }
      if (query.startsWith('UPDATE users SET password_hash')) {
        if (db.user?.phone !== key) return rows();
        db.user.password_hash = value;
        return rows({ id: db.user.id });
      }
      if (query.includes('FROM users WHERE')) {
        const field = query.includes('WHERE phone') ? 'phone' : 'id';
        return db.user?.[field] === key ? rows(db.user) : rows();
      }
      throw new Error(query);
    },
  };
  return db;
}

function setup(options = {}) {
  const db = fakeDatabase();
  const config = { ...testConfig, ...options };
  const messages = [];
  const ae = { async sendWaMessage(message) { messages.push(message); } };
  const app = express();
  app.use(cookieParser());
  app.use(createAuthRouter({ db, config, ae }));
  const guards = createAuthGuards({ db, config });
  app.get('/admin', guards.requireAuth, guards.requireAdmin, (_req, res) => res.json({ ok: true }));
  app.use(errorHandler);

  // Dispatch directly through Express, with an already parsed JSON body.
  function call(path, body, cookie = '', ip = '127.0.0.1') {
    return new Promise((resolve, reject) => {
      const req = new IncomingMessage({ remoteAddress: ip });
      req.method = body === undefined ? 'GET' : 'POST';
      req.url = path;
      req.body = body;
      req.headers.cookie = cookie;
      const res = new ServerResponse(req);
      res.end = data => {
        const header = res.getHeader('set-cookie') ?? '';
        resolve({ status: res.statusCode, body: JSON.parse(String(data)), header, cookie: header.split(';')[0] });
      };
      app.handle(req, res, reject);
    });
  }
  return { db, messages, call, ae };
}

test('normalizes local and international Indonesian phone numbers', () => {
  for (const input of ['0812-3456 789', '+62 (812) 3456789', phone]) {
    assert.equal(normalizePhone(input), phone);
  }
});

test('registration sends a hashed, single-use code and returns a verified student session', async () => {
  const { db, messages, call } = setup({ nodeEnv: 'production', devOtpBypass: true });
  assert.equal((await call('/otp/request', { ...request, phone: '0812-3456-789' })).status, 200);
  assert.equal(messages[0].chatId, phone + '@c.us');
  const code = messages[0].text.match(/\b\d{6}\b/)[0];
  assert.notEqual(code, '000000');
  assert.ok(await bcrypt.compare(code, db.otps[0].code_hash));
  assert.equal((await call('/register', registration)).status, 400);
  const data = { ...registration, otp_code: code };
  const result = await call('/register', data);
  assert.equal(result.status, 201);
  assert.match(result.header, /; Secure/);
  assert.equal(result.body.user.email, null);
  assert.equal(result.body.user.role, 'STUDENT');
  assert.equal(result.body.user.phone_verified, true);
  assert.equal(result.body.user.password_hash, undefined);
  assert.ok(await bcrypt.compare(password, db.user.password_hash));
  assert.equal((await call('/me', undefined, result.cookie)).status, 200);
  assert.equal((await call('/register', data)).status, 400);
});

test('bypass still requires an unexpired OTP for the correct purpose', async () => {
  const { db, messages, call } = setup({ devOtpBypass: true });
  assert.equal((await call('/register', registration)).status, 400);
  await call('/otp/request', request);
  assert.equal(messages.length, 0);
  assert.equal((await call('/reset-password', { phone, password, otp_code: '000000' })).status, 400);
  db.otps[0].expires_at = Date.now() - 1;
  assert.equal((await call('/register', registration)).status, 400);
  assert.equal(db.user, null);
});

test('five wrong codes exhaust the OTP even when the next code is correct', async () => {
  const { db, call } = setup({ devOtpBypass: true });
  await call('/otp/request', request);
  for (let i = 1; i <= 5; i++) {
    const result = await call('/register', { ...registration, otp_code: '123456' });
    assert.equal(result.body.error.code, 'INVALID_OTP');
    assert.equal(db.otps[0].attempts, i);
  }
  assert.equal((await call('/register', registration)).status, 400);
  assert.equal(db.user, null);
});

test('phone cooldown spans purposes and IPs, and IP limit spans phones', async () => {
  const { call, db } = setup({ devOtpBypass: true });
  assert.equal((await call('/otp/request', request)).status, 200);
  assert.equal((await call('/otp/request', { ...reset, phone: '08123456789' }, '', '127.0.0.2')).status, 429);
  db.otps[0].created_at -= 61000;
  assert.equal((await call('/otp/request', reset)).status, 200);
  for (let i = 0; i < 8; i++) {
    assert.equal((await call('/otp/request', { ...request, phone: phone + i })).status, 200);
  }
  const extra = { ...request, phone: phone + '9' };
  assert.equal((await call('/otp/request', extra)).status, 429);
  assert.equal((await call('/otp/request', extra, '', '127.0.0.2')).status, 200);
});

test('reset hides unknown accounts and changes an existing password exactly once', async () => {
  const { db, messages, call } = setup();
  const unknown = await call('/otp/request', { ...reset, phone: phone + '1' });
  assert.equal(unknown.status, 200);
  assert.equal(messages.length, 0);
  db.user = { phone, id: 'student-id', is_active: true };
  const known = await call('/otp/request', reset);
  assert.equal(known.status, 200);
  assert.deepEqual(known.body, unknown.body);
  const data = { phone, password, otp_code: messages[0].text.match(/\d{6}/)[0] };
  assert.equal((await call('/reset-password', data)).status, 200);
  assert.ok(await bcrypt.compare(password, db.user.password_hash));
  assert.equal((await call('/reset-password', data)).status, 400);
});

test('login, active session, role checks and logout use the configured cookie', async () => {
  const { db, call } = setup({ cookieName: 'test_session', devOtpBypass: true });
  const login = { phone: '08123456789', password };
  assert.equal((await call('/login', login)).status, 401);
  await call('/otp/request', request);
  assert.equal((await call('/register', registration)).status, 201);
  assert.equal((await call('/login', { phone, password: 'incorrect' })).status, 401);
  const result = await call('/login', login);
  assert.equal(result.status, 200);
  assert.equal(result.body.user.password_hash, undefined);
  assert.match(result.header, /^test_session=/);
  for (const flag of ['HttpOnly', 'SameSite=Lax', 'Max-Age=604800']) assert.ok(result.header.includes(flag));
  assert.doesNotMatch(result.header, /Secure/);
  assert.equal((await call('/me')).status, 401);
  assert.equal((await call('/me', undefined, result.cookie + 'invalid')).status, 401);
  const me = await call('/me', undefined, result.cookie);
  assert.equal(me.status, 200);
  assert.deepEqual(me.body, result.body);
  assert.equal((await call('/admin', undefined, result.cookie)).status, 403);
  db.user.role = 'ADMIN';
  assert.equal((await call('/admin', undefined, result.cookie)).status, 200);
  db.user.is_active = false;
  assert.equal((await call('/me', undefined, result.cookie)).status, 401);
  assert.equal((await call('/login', login)).status, 401);
  const logout = await call('/logout', {}, result.cookie);
  assert.equal(logout.status, 200);
  assert.match(logout.header, /^test_session=;.*Expires=.*1970/);
  assert.equal((await call('/me', undefined, logout.cookie)).status, 401);
});

test('a stalled WhatsApp send fails within five seconds', { timeout: 8000 }, async () => {
  const { call, ae } = setup();
  let started;
  ae.sendWaMessage = () => {
    started = Date.now();
    return new Promise(() => {});
  };
  const response = await call('/otp/request', request);
  assert.ok(Date.now() - started >= 4900);
  assert.equal(response.status, 503);
  assert.equal(response.body.error.code, 'AE_UNAVAILABLE');
});
