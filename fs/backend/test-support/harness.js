// Shared fixtures for the PostgreSQL-backed suites. Lives outside test/ so `node --test` never runs it as a suite.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { testConfig } from '../src/config.js';
import { migrate } from '../src/db/migrate.js';
import { createPool } from '../src/db/pool.js';

export const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

/** Create a migrated, disposable database and drop it when the test ends. */
export async function createDatabase(t, { migrated = true } = {}) {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable PostgreSQL 16 instance with CREATEDB permission.');
  const name = `nt_test_${randomUUID().replaceAll('-', '')}`;
  const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await control.connect();
  await control.query(`CREATE DATABASE "${name}"`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${name}`;
  const db = createPool(url.toString());
  t.after(async () => {
    await db.end().catch(() => {});
    await control.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await control.end();
  });
  if (migrated) await migrate(db);
  return { db, url: url.toString(), name, control };
}

/** Serve an Express app on an ephemeral port. */
export async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  t.after(async () => {
    app.locals?.sse?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/** The real application, wired exactly as in production, on a disposable database. */
export async function startApp(t, { db, config = {} }) {
  const merged = { ...testConfig, ...config };
  const app = createApp(db, merged);
  const { server, base } = await listen(t, app);
  const cookieFor = (user) => `${merged.cookieName}=${jwt.sign({}, merged.jwtSecret, {
    subject: user.id, algorithm: 'HS256', expiresIn: 3600,
  })}`;

  /** `as` is a user row (session cookie); `key: true` sends the internal key. */
  async function call(method, path, { as, key, body, headers = {}, raw } = {}) {
    const init = { method, headers: { ...headers }, redirect: 'manual' };
    if (as) init.headers.Cookie = cookieFor(as);
    if (key) init.headers['X-Internal-Api-Key'] = merged.internalApiKey;
    if (raw !== undefined) init.body = raw;
    else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['Content-Type'] ??= 'application/json';
    }
    const response = await fetch(base + path, init);
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* binary or HTML body */ }
    return { status: response.status, headers: response.headers, text, json };
  }
  return { app, server, base, config: merged, cookieFor, call };
}

/** Contract 4: every 4xx/5xx carries { error: { code, message, details } } and never leaks internals. */
export function assertErrorEnvelope(response, status, code) {
  assert.equal(response.status, status, `expected ${status}, got ${response.status}: ${response.text.slice(0, 300)}`);
  assert.equal(typeof response.json?.error?.code, 'string', `missing error envelope: ${response.text.slice(0, 300)}`);
  assert.equal(typeof response.json.error.message, 'string');
  if (code) assert.equal(response.json.error.code, code);
  assert.doesNotMatch(response.text, /at \w+ \(|node_modules|SELECT |INSERT |pg_|ECONNREFUSED/, 'internal details leaked');
}

let sequence = randomInt(1000, 9000) * 100000;
export const nextPhone = () => `6281${String(sequence += 1).padStart(9, '0')}`;

export async function makeUser(db, overrides = {}) {
  const user = {
    role: 'STUDENT', phone: nextPhone(), full_name: 'Synthetic Student', password_hash: 'not-a-login-hash',
    dorm_cluster: 'Asrama IPB', room_detail: 'C1-101', phone_verified: true, ...overrides,
  };
  const keys = Object.keys(user);
  const { rows: [row] } = await db.query(
    `INSERT INTO users (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    Object.values(user),
  );
  return row;
}

export const makeAdmin = (db, overrides = {}) => makeUser(db, { role: 'ADMIN', full_name: 'Synthetic Admin', ...overrides });

export async function makePackage(db, overrides = {}) {
  const pack = {
    code: `T_${randomUUID().slice(0, 8).toUpperCase()}`, name: 'Synthetic Package', tier: 'hemat', meals_included: 6,
    sessions_allowed: ['morning', 'afternoon'], delivery_days: [1, 2, 3, 4, 5, 6], price_idr: 120000, ...overrides,
  };
  const keys = Object.keys(pack);
  const { rows: [row] } = await db.query(
    `INSERT INTO packages (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`,
    Object.values(pack),
  );
  return row;
}

export async function makeSubscription(db, { customer, pack, status = 'PENDING_PAYMENT', start_date, total_meals }) {
  const { rows: [row] } = await db.query(
    `INSERT INTO subscriptions (customer_id, package_id, status, total_meals, start_date)
     VALUES ($1, $2, $3, $4, COALESCE($5::date, (NOW() AT TIME ZONE 'Asia/Jakarta')::date))
     RETURNING *, start_date::text AS start_date`,
    [customer.id, pack.id, status, total_meals ?? pack.meals_included, start_date ?? null],
  );
  return row;
}

export async function makeDelivery(db, { sub, date, session = 'morning', status = 'SCHEDULED' }) {
  const { rows: [row] } = await db.query(
    `INSERT INTO catering_deliveries (subscription_id, customer_id, delivery_date, session, status)
     VALUES ($1, $2, $3, $4, $5) RETURNING *, delivery_date::text AS delivery_date`,
    [sub.id, sub.customer_id, date, session, status],
  );
  return row;
}

/** Deliveries of a customer or subscription in meal order (morning before afternoon). */
export async function deliveriesOf(db, { customer, sub }) {
  const { rows } = await db.query(
    `SELECT id, subscription_id, delivery_date::text AS delivery_date, session, status, source
       FROM catering_deliveries WHERE ${sub ? 'subscription_id' : 'customer_id'} = $1
      ORDER BY delivery_date, (session = 'afternoon'), id`,
    [(sub ?? customer).id],
  );
  return rows;
}

export const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Small seeded PRNG (mulberry32): print the seed on failure to reproduce a run exactly. */
export function seededRandom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (max) => Math.floor(next() * max), pick: (items) => items[Math.floor(next() * items.length)] };
}

/** Stand-in for ae-api over real HTTP. `reply(path, body)` may return a payload, `{ httpStatus }` or a promise that never settles. */
export async function startAe(t, reply = () => ({ wamid: randomUUID(), dry_run: false })) {
  const app = express();
  const requests = [];
  const waiting = [];
  app.use(express.json());
  app.use(async (req, res) => {
    const entry = { method: req.method, path: req.path, body: req.body, key: req.get('X-Internal-Api-Key') };
    requests.push(entry);
    waiting.splice(0).forEach((resolve) => resolve());
    const { httpStatus = 200, ...payload } = await reply(req.path, req.body, requests.length) ?? {};
    res.status(httpStatus).json(payload);
  });
  const { base } = await listen(t, app);
  /** Resolves with the first `count` requests once they have arrived. */
  async function received(count) {
    const deadline = globalThis.AbortSignal.timeout(5000);
    while (requests.length < count) {
      await new Promise((resolve, reject) => {
        waiting.push(resolve);
        deadline.addEventListener('abort', () => reject(new Error(`ae-api received ${requests.length} of ${count} expected requests in 5s`)), { once: true });
      });
    }
    return requests.slice(0, count);
  }
  const lastCode = () => requests.findLast(({ body }) => /\b\d{6}\b/.test(body?.text ?? ''))?.body.text.match(/\b\d{6}\b/)[0];
  return { url: base, requests, received, lastCode };
}

/** Fail with a readable message instead of hanging. Works while setTimeout is mocked. */
export function within(promise, message, ms = 10_000) {
  const deadline = globalThis.AbortSignal.timeout(ms);
  return Promise.race([promise, new Promise((_, reject) => {
    deadline.addEventListener('abort', () => reject(new Error(`${message} (waited ${ms} ms)`)), { once: true });
  })]);
}
