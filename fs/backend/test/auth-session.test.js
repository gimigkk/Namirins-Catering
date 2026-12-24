// Who counts as signed in. Tokens are signed here with real keys, so the verification itself is under test.
import assert from 'node:assert/strict';
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import test, { after, mock } from 'node:test';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { assertErrorEnvelope, createDatabase, makeAdmin, makeUser, startApp } from '../test-support/harness.js';

const CLIENT_ID = '123-test.apps.googleusercontent.com';
const { db } = await createDatabase({ after });
const { call, config } = await startApp({ after }, { db, config: { nodeEnv: 'production', googleClientId: CLIENT_ID, waBusinessPhone: '628000000000' } });
const { cookieName: name, jwtSecret: secret } = config;
const me = (cookie) => call('GET', '/api/v1/auth/me', { headers: { Cookie: cookie } });

test('only an unexpired HS256 token from this server for an active account is a session', async () => {
  const [user, inactive] = [await makeUser(db), await makeUser(db, { is_active: false })];
  const sign = (payload, options = {}, key = secret) => jwt.sign(payload, key, { algorithm: 'HS256', expiresIn: 60, subject: user.id, ...options });
  const valid = sign({});
  assert.equal((await me(`${name}=${valid}`)).status, 200);
  const [head, body, signature] = valid.split('.');
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = { sub: user.id, exp: Math.floor(Date.now() / 1000) + 60 };
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  for (const [label, token] of [
    ['expired', sign({}, { expiresIn: -1 })],
    ['signed with another secret', sign({}, {}, 'another-secret-of-at-least-32-characters')],
    ['HS512', sign({}, { algorithm: 'HS512' })],
    ['RS256', sign({}, { algorithm: 'RS256' }, privateKey)],
    ['alg none without signature', `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`],
    ['alg none with the old signature', `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.${signature}`],
    ['payload replaced', `${head}.${encode({ ...claims, role: 'ADMIN' })}.${signature}`],
    ['signature removed', `${head}.${body}.`],
    ['signature cut', valid.slice(0, -2)],
    ['no subject', jwt.sign({}, secret, { expiresIn: 60 })],
    ['subject of an unknown account', sign({}, { subject: '00000000-0000-4000-8000-000000000000' })],
    ['subject of a deactivated account', sign({}, { subject: inactive.id })],
    ['empty', ''], ['text', 'x'],
  ]) assertErrorEnvelope(await me(`${name}=${token}`), 401, 'UNAUTHORIZED', label);
  assertErrorEnvelope(await call('GET', '/api/v1/auth/me', { headers: { Authorization: `Bearer ${valid}` } }), 401, 'UNAUTHORIZED');
});

test('a promoted, demoted or deactivated account loses its old rights at once', async () => {
  const user = await makeAdmin(db);
  const cookie = `${name}=${jwt.sign({}, secret, { subject: user.id, expiresIn: 60 })}`;
  const list = () => call('GET', '/api/v1/admin/customers', { headers: { Cookie: cookie } });
  assert.equal((await list()).status, 200);
  await db.query("UPDATE users SET role = 'STUDENT' WHERE id = $1", [user.id]);
  assertErrorEnvelope(await list(), 403, 'ADMIN_REQUIRED');
  await db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [user.id]);
  assertErrorEnvelope(await list(), 401, 'UNAUTHORIZED');
});

/** Attributes of one Set-Cookie header, lower-cased. */
const setCookies = (response) => Object.fromEntries(response.headers.getSetCookie().map((line) => {
  const [pair, ...attributes] = line.split('; ');
  return [pair.slice(0, pair.indexOf('=')), { value: pair.slice(pair.indexOf('=') + 1), attributes: attributes.map((item) => item.toLowerCase()) }];
}));

test('Google sign-in accepts only a fresh token that Google signed for this site and this browser', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const foreign = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  mock.method(OAuth2Client.prototype, 'getFederatedSignonCertsAsync', async () => ({ certs: { 'key-1': publicKey.export({ type: 'spki', format: 'pem' }) }, format: 'PEM' }));
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const idToken = (claims, { key = privateKey, kid = 'key-1', alg = 'RS256' } = {}) => {
    const text = `${encode({ alg, kid, typ: 'JWT' })}.${encode({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'google-1', name: 'Siti', iat: now - 5, exp: now + 600, ...claims })}`;
    return `${text}.${createSign('RSA-SHA256').update(text).sign(key, 'base64url')}`;
  };
  async function browser() {
    const response = await call('GET', '/api/v1/auth/google/config');
    const { value } = setCookies(response)[`${name}_nonce`];
    return { nonce: response.json.nonce, Cookie: `${name}_nonce=${value}` };
  }
  const signIn = (credential, cookie, headers = {}) => call('POST', '/api/v1/auth/google', { body: { credential }, headers: { Cookie: cookie, ...headers } });

  const first = await browser();
  assert.match(first.nonce, /^[0-9a-f]{64}$/);
  assert.equal(first.nonce, createHash('sha256').update(first.Cookie.split('=')[1]).digest('hex'), 'the page only ever sees the hash of the browser secret');
  const accepted = await signIn(idToken({ nonce: first.nonce }), first.Cookie);
  assert.equal(accepted.status, 200, accepted.text);
  assert.match(accepted.json.wa_url, /^https:\/\/wa\.me\/628000000000\?text=NAMIRIMS-LINK%20[\w-]{32}$/);
  const cookies = setCookies(accepted);
  assert.equal(cookies[name], undefined, 'an unknown Google account must not be signed in before the WhatsApp check');
  for (const attribute of ['httponly', 'secure', 'samesite=lax', 'path=/', 'max-age=900']) assert.ok(cookies[`${name}_link`].attributes.includes(attribute), attribute);

  // The pairing cookie proves a Google login, not an account.
  assertErrorEnvelope(await me(`${name}=${cookies[`${name}_link`].value}`), 401, 'UNAUTHORIZED');
  // And a session cookie is no pairing cookie.
  const user = await makeUser(db);
  assertErrorEnvelope(await call('GET', '/api/v1/auth/google/status', { headers: { Cookie: `${name}_link=${jwt.sign({}, secret, { subject: user.id })}` } }), 401, 'GOOGLE_LINK_EXPIRED');

  const other = await browser();
  const good = { nonce: other.nonce };
  for (const [label, credential, code = 'INVALID_GOOGLE_TOKEN'] of [
    ['another site', idToken({ ...good, aud: 'other.apps.googleusercontent.com' })],
    ['another issuer', idToken({ ...good, iss: 'https://evil.example' })],
    ['expired', idToken({ ...good, iat: now - 7200, exp: now - 3600 })],
    ['signed by another key', idToken(good, { key: foreign })],
    ['unknown key id', idToken(good, { kid: 'key-2' })],
    ['alg none', `${encode({ alg: 'none', kid: 'key-1' })}.${encode({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'google-1', exp: now + 600, iat: now, ...good })}.`],
    ['nonce of another browser', idToken({ nonce: first.nonce }), 'GOOGLE_LINK_EXPIRED'],
    ['no nonce', idToken({}), 'GOOGLE_LINK_EXPIRED'],
    ['not a token', 'x'],
    ['oversized', 'x'.repeat(8193), 'GOOGLE_LINK_EXPIRED'],
  ]) {
    const response = await signIn(credential, other.Cookie, { 'X-Forwarded-For': `10.0.0.${label.length}` });
    assertErrorEnvelope(response, 401, code);
    assert.equal(setCookies(response)[name], undefined, `${label} created a session`);
  }
  assertErrorEnvelope(await signIn(idToken(good), other.Cookie, { 'Sec-Fetch-Site': 'cross-site' }), 403, 'INVALID_ORIGIN');

  // A returning student signs in by Google subject alone. The email in the token is never used.
  await db.query("UPDATE users SET google_sub = 'google-9', email = 'lama@example.com' WHERE id = $1", [user.id]);
  const back = await browser();
  const returning = await signIn(idToken({ nonce: back.nonce, sub: 'google-9', email: 'baru@example.com' }), back.Cookie);
  assert.equal(returning.json.user.id, user.id);
  assert.ok(!('password_hash' in returning.json.user) && !('google_sub' in returning.json.user));
  const byEmail = await browser();
  const stranger = await signIn(idToken({ nonce: byEmail.nonce, sub: 'google-10', email: 'lama@example.com' }), byEmail.Cookie);
  assert.equal(stranger.json.user, undefined, 'a matching email must never open an existing account');
  await db.query('UPDATE users SET is_active = FALSE WHERE id = $1', [user.id]);
  const closed = await browser();
  assertErrorEnvelope(await signIn(idToken({ nonce: closed.nonce, sub: 'google-9' }), closed.Cookie), 409, 'GOOGLE_LINK_CONFLICT');
});

test('checking a session never parses the secret again, which was the largest cost of every signed-in request', async (t) => {
  const user = await makeUser(db);
  const seen = [];
  const { verify } = jwt;
  t.mock.method(jwt, 'verify', (token, key, options) => { seen.push(key); return verify(token, key, options); });
  const cookie = `${name}=${jwt.sign({}, secret, { subject: user.id, expiresIn: 60 })}`;
  assert.deepEqual([(await me(cookie)).status, (await me(cookie)).status], [200, 200]);
  assert.equal(seen.length, 2);
  assert.equal(seen[0]?.type, 'secret', 'jsonwebtoken got plain text and tries to read it as a public key first');
  assert.equal(seen[0], seen[1], 'the key is built again for every request');
});
