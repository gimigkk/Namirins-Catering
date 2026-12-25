// One-time codes, registration, reset and login on the real application and PostgreSQL.
import assert from 'node:assert/strict';
import test from 'node:test';
import bcrypt from 'bcrypt';
import { createIpLimiter } from '../src/services/otp.js';
import { normalizePhone } from '../src/services/phone.js';
import { assertErrorEnvelope, createDatabase, makeUser, nextPhone, startAe, startApp, within } from '../test-support/harness.js';

const auth = '/api/v1/auth';
const password = 'correct horse battery';

async function setup(t, { reply, config } = {}) {
  const { db } = await createDatabase(t);
  const ae = await startAe(t, reply);
  // Production trusts one proxy hop, so every call can act as a different visitor.
  const app = await startApp(t, { db, config: { nodeEnv: 'production', aeApiUrl: ae.url, ...config } });
  let visitor = 0;
  const post = (path, body, ip = `198.51.100.${visitor += 1}`) => app.call('POST', auth + path, { body, headers: { 'X-Forwarded-For': ip } });
  const ask = (phone, purpose = 'REGISTER') => post('/otp/request', { phone, purpose });
  return {
    ...app, db, ae, post, ask,
    async code(phone, purpose) {
      assert.equal((await ask(phone, purpose)).status, 200);
      return ae.lastCode();
    },
    register: (phone, otp_code, extra) => post('/register', { phone, otp_code, password, full_name: 'Budi', ...extra }),
    age: (phone, seconds) => db.query("UPDATE phone_otps SET created_at = NOW() - $2 * INTERVAL '1 second' WHERE phone = $1", [phone, seconds]),
    account: async (phone) => (await db.query('SELECT * FROM users WHERE phone = $1', [phone])).rows[0],
  };
}

const wrong = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0').replace(/^000000$/, '000001');

test('a password reset answers at once for known and unknown numbers, whatever WhatsApp does', async (t) => {
  let finish;
  const stalled = new Promise((resolve) => { finish = resolve; });
  const { db, ae, ask, post } = await setup(t, { reply: () => stalled, config: { aeTimeoutMs: 60_000 } });
  const known = await makeUser(db);
  // With timers frozen the five second send timeout can never fire, so only a response that ignores the send arrives.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const slow = ask(known.phone, 'RESET_PASSWORD');
    await ae.received(1);
    const response = await within(slow, 'The reset for a registered number waits for WhatsApp, which reveals that the account exists');
    const unknown = await ask(nextPhone(), 'RESET_PASSWORD');
    assert.deepEqual([response.status, response.text], [unknown.status, unknown.text]);
    assert.equal(response.status, 200);
    assert.equal(ae.requests.length, 1, 'only the registered number may receive a code');
  } finally {
    finish({ wamid: 'late' });
    t.mock.timers.reset();
  }
  const reset = { phone: known.phone, otp_code: ae.lastCode(), password };
  assert.equal((await post('/reset-password', reset)).status, 200, 'the code sent in the background must work');
  assert.equal((await post('/login', { phone: known.phone, password })).status, 200);
  assertErrorEnvelope(await post('/reset-password', reset), 400, 'INVALID_OTP');
});

test('a reset never reveals the account through failures or cooldowns', async (t) => {
  const { db, ae, ask } = await setup(t, { reply: () => ({ httpStatus: 503 }) });
  const known = await makeUser(db);
  const unknown = nextPhone();
  for (const round of ['first request', 'repeat inside the cooldown']) {
    const [a, b] = [await ask(known.phone, 'RESET_PASSWORD'), await ask(unknown, 'RESET_PASSWORD')];
    assert.deepEqual([a.status, a.text], [b.status, b.text], round);
  }
  await ae.received(1);
  const { rows } = await db.query('SELECT phone FROM phone_otps ORDER BY id');
  assert.deepEqual(rows.map(({ phone }) => phone), [known.phone, unknown], 'both numbers must leave the same trace');
});

test('login does the same password work whether or not the account exists', async (t) => {
  const { db, post } = await setup(t);
  const hash = await bcrypt.hash(password, 10);
  const active = await makeUser(db, { password_hash: hash });
  const disabled = await makeUser(db, { password_hash: hash, is_active: false });
  const googleOnly = await makeUser(db, { password_hash: null, google_sub: 'google-only' });
  const compare = t.mock.method(bcrypt, 'compare');
  for (const [who, phone, secret, status] of [
    ['unknown number', nextPhone(), password, 401], ['Google-only account', googleOnly.phone, password, 401],
    ['disabled account', disabled.phone, password, 401], ['wrong password', active.phone, 'nope', 401],
    ['right password', active.phone, password, 200],
  ]) {
    compare.mock.resetCalls();
    const response = await post('/login', { phone, password: secret });
    assert.equal(response.status, status, who);
    if (status === 401) assertErrorEnvelope(response, 401, 'INVALID_CREDENTIALS');
    assert.equal(compare.mock.callCount(), 1, `${who}: skipping bcrypt makes the answer measurably faster`);
    assert.equal(bcrypt.getRounds(compare.mock.calls[0].arguments[1]), 10, `${who}: cost must match real accounts`);
  }
});

test('phone numbers are normalised the same way however the customer types them', async (t) => {
  const { ask, db } = await setup(t);
  for (const [input, expected] of [
    ['081234567890', '6281234567890'], ['+62 812-3456-7890', '6281234567890'], ['62(812)34567890', '6281234567890'],
    [' 0812 3456 7890 ', '6281234567890'], ['0812.3456.7890', '6281234567890'], ['', ''], ['abc', ''],
    ['٠٨١٢٣٤٥٦٧٨٩٠', ''], ['\u{1D7D8}\u{1D7E0}', ''], [undefined, ''], [null, ''], [6281234567890, ''],
  ]) assert.equal(normalizePhone(input), expected, `input ${JSON.stringify(input)}`);

  for (const [phone, stored] of [
    ['0812345678', '62812345678'], ['6281234567', '6281234567'], ['628123456789012', '628123456789012'],
  ]) {
    assert.equal((await ask(phone)).status, 200, `${phone} should be accepted`);
    assert.equal((await db.query('SELECT 1 FROM phone_otps WHERE phone = $1', [stored])).rowCount, 1, `${phone} -> ${stored}`);
  }
  for (const phone of ['628123456', '6281234567890123', '', 'abc', '٠٨١٢٣٤٥٦٧٨٩٠', '+1 202 555 0100', null, 81234567890]) {
    assertErrorEnvelope(await ask(phone), 400, 'INVALID_INPUT');
  }
  assertErrorEnvelope(await ask(nextPhone(), 'GOOGLE_LINK'), 400, 'INVALID_INPUT');
});

test('one number can request one code per minute, from any address and for any purpose', async (t) => {
  const { ask, age, ae } = await setup(t);
  const phone = nextPhone();
  assert.equal((await ask(phone)).status, 200);
  await age(phone, 55);
  assertErrorEnvelope(await ask(phone), 429, 'RATE_LIMITED');
  assertErrorEnvelope(await ask(phone, 'RESET_PASSWORD'), 429, 'RATE_LIMITED');
  await age(phone, 60);
  assert.equal((await ask(phone)).status, 200);
  assert.equal((await ask(nextPhone())).status, 200, 'other numbers are unaffected');
  assert.equal(ae.requests.length, 3);
});

test('two simultaneous requests for one number send a single code', async (t) => {
  const { ask, ae } = await setup(t);
  const phone = nextPhone();
  const statuses = (await Promise.all([ask(phone), ask(phone), ask(phone)])).map(({ status }) => status);
  assert.deepEqual(statuses.toSorted(), [200, 429, 429]);
  assert.equal(ae.requests.length, 1);
});

test('an address gets ten code requests per fifteen minutes, to the millisecond', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const window = 15 * 60_000;
  const { post } = await setup(t);
  const spend = (ip) => post('/otp/request', {}, ip);
  for (let i = 0; i < 10; i += 1) assert.equal((await spend('203.0.113.9')).status, 400, `request ${i + 1} is within the limit`);
  assertErrorEnvelope(await spend('203.0.113.9'), 429, 'RATE_LIMITED');
  assertErrorEnvelope(await spend('10.9.8.7, 203.0.113.9'), 429, 'RATE_LIMITED');
  assert.equal((await spend('203.0.113.9, 203.0.113.10')).status, 400, 'only the address added by our proxy counts');
  t.mock.timers.tick(window - 1);
  assertErrorEnvelope(await spend('203.0.113.9'), 429, 'RATE_LIMITED');
  t.mock.timers.tick(1);
  assert.equal((await spend('203.0.113.9')).status, 400, 'the window reopens after exactly fifteen minutes');
});

test('outside production a forged X-Forwarded-For cannot dodge the address limit', async (t) => {
  const { post } = await setup(t, { config: { nodeEnv: 'test' } });
  for (let i = 0; i < 10; i += 1) assert.equal((await post('/otp/request', {})).status, 400);
  assertErrorEnvelope(await post('/otp/request', {}), 429, 'RATE_LIMITED');
});

test('clearing out idle addresses does not unblock one that is still limited', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const limiter = createIpLimiter({ max: 1, windowMs: 1000 });
  const visit = (ip) => limiter({ ip }, null, () => {});
  visit('idle');
  t.mock.timers.tick(999);
  visit('recent');
  t.mock.timers.tick(1);
  visit('triggers the cleanup');
  visit('idle');
  assert.throws(() => visit('recent'), { status: 429, code: 'RATE_LIMITED' });
});

test('a code registers one account once, even when submitted five times at the same moment', async (t) => {
  const { db, code, register, account } = await setup(t);
  const phone = nextPhone();
  const otp = await code(phone);
  const results = await Promise.all(Array.from({ length: 5 }, () => register(phone, otp, { email: '' })));
  assert.deepEqual(results.map(({ status }) => status).toSorted(), [201, 400, 400, 400, 400]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 1);
  const user = await account(phone);
  assert.deepEqual([user.email, user.role, user.phone_verified, user.dorm_cluster], [null, 'STUDENT', true, 'UNASSIGNED']);
  assertErrorEnvelope(await register(phone, otp), 400, 'INVALID_OTP');
  const { user: shown } = results.find(({ status }) => status === 201).json;
  assert.deepEqual([shown.id, shown.password_hash, shown.google_sub], [user.id, undefined, undefined]);
});

test('expired, foreign, superseded and guessed codes are refused', async (t) => {
  const { db, code, register, post, age, account } = await setup(t);
  const reset = (phone, otp_code) => post('/reset-password', { phone, otp_code, password });
  const phone = nextPhone();

  const first = await code(phone);
  assertErrorEnvelope(await reset(phone, first), 400, 'INVALID_OTP');
  assertErrorEnvelope(await register(nextPhone(), first), 400, 'INVALID_OTP');
  await db.query('UPDATE phone_otps SET expires_at = NOW() WHERE phone = $1', [phone]);
  assertErrorEnvelope(await register(phone, first), 400, 'INVALID_OTP');

  await db.query("UPDATE phone_otps SET expires_at = NOW() + INTERVAL '5 minutes' WHERE phone = $1", [phone]);
  await age(phone, 61);
  const second = await code(phone);
  if (first !== second) assertErrorEnvelope(await register(phone, first), 400, 'INVALID_OTP');
  assert.equal((await register(phone, second)).status, 201);
  assertErrorEnvelope(await register(phone, first), 400, 'INVALID_OTP');
  assert.ok(await account(phone));

  const guessed = nextPhone();
  const real = await code(guessed);
  const tries = await Promise.all(Array.from({ length: 8 }, () => register(guessed, wrong(real))));
  assert.ok(tries.every(({ status }) => status === 400));
  assert.equal((await db.query('SELECT attempts FROM phone_otps WHERE phone = $1', [guessed])).rows[0].attempts, 5, 'parallel guesses must share one budget of five');
  assertErrorEnvelope(await register(guessed, real), 400, 'INVALID_OTP');
  assert.equal(await account(guessed), undefined);
  for (const otp of ['12345', '1234567', 'abcdef', 123456, '１２３４５６', undefined]) {
    assertErrorEnvelope(await register(guessed, otp), 400, 'INVALID_INPUT');
  }
});

test('a rejected registration keeps the code usable, so the customer can correct the form', async (t) => {
  const { db, code, register, account } = await setup(t);
  await makeUser(db, { email: 'taken@example.org' });
  const phone = nextPhone();
  const otp = await code(phone);
  assertErrorEnvelope(await register(phone, otp, { email: 'taken@example.org' }), 409, 'USER_EXISTS');
  assertErrorEnvelope(await register(phone, otp, { full_name: 'Budi\u0000' }), 400, 'INVALID_INPUT');
  assertErrorEnvelope(await register(phone, otp, { room_detail: 'x'.repeat(256) }), 400, 'INVALID_INPUT');
  assertErrorEnvelope(await register(phone, otp, { password: 'é'.repeat(37) }), 400, 'INVALID_INPUT');
  const room_detail = `Jl. Babakan Raya ${'x'.repeat(238)}`;
  assert.equal(room_detail.length, 255);
  const created = await register(phone, otp, { room_detail, email: '  budi@example.org ' });
  assert.equal(created.status, 201, `a 255 character address must be accepted: ${created.text}`);
  const user = await account(phone);
  assert.deepEqual([user.room_detail, user.email], [room_detail, 'budi@example.org']);
});

test('a registration code that could not be delivered is reported as unavailable', async (t) => {
  let answer = { httpStatus: 500 };
  const { ask } = await setup(t, { reply: () => answer });
  assertErrorEnvelope(await ask(nextPhone()), 503, 'AE_UNAVAILABLE');
  answer = { wamid: null, dry_run: true };
  assertErrorEnvelope(await ask(nextPhone()), 503, 'AE_UNAVAILABLE');
});

test('the all-zero development code works only with the bypass and never in production', async (t) => {
  for (const [config, status] of [[{ nodeEnv: 'test', devOtpBypass: true }, 201], [{ nodeEnv: 'production', devOtpBypass: true }, 400]]) {
    const { ask, register, ae } = await setup(t, { config });
    const phone = nextPhone();
    assert.equal((await ask(phone)).status, 200);
    assert.equal(ae.requests.length, status === 201 ? 0 : 1);
    assert.equal((await register(phone, '000000')).status, status, config.nodeEnv);
  }
});
