// Upgrades of a database that already holds customers. Every released version must reach the current one without losing a row.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test, { after, beforeEach } from 'node:test';
import { ensureSchema } from '../src/db/ensure-schema.js';
import { migrate } from '../src/db/migrate.js';
import { createDatabase, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser } from '../test-support/harness.js';

const directory = new URL('../migrations/', import.meta.url);
const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
const { db } = await createDatabase({ after }, { migrated: false });
beforeEach(() => db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'));

async function install(version) {
  for (const file of files.slice(0, version)) await db.query(await readFile(new URL(file, directory), 'utf8'));
}
/** Everything that defines behaviour, independent of the order in which columns were added. */
async function schema() {
  const { rows } = await db.query(`
    SELECT 'column ' || table_name || '.' || column_name || ' ' || data_type || ' ' || COALESCE(character_maximum_length::text, '') || ' ' || is_nullable || ' ' || COALESCE(column_default, '') AS item
      FROM information_schema.columns WHERE table_schema = 'public'
    UNION ALL SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
    UNION ALL SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace
    ORDER BY 1`);
  return rows.map(({ item }) => item);
}
async function customers() {
  const user = await makeUser(db, { room_detail: 'C1-101', dietary_notes: 'tanpa udang', allergens: ['udang'] });
  const sub = await makeSubscription(db, { customer: user, pack: await makePackage(db), status: 'ACTIVE' });
  await makeDelivery(db, { sub, date: '2026-12-01', status: 'CANCELLED' });
  await makeDelivery(db, { sub, date: '2026-12-01' });
  await db.query("INSERT INTO chat_messages (chat_key, wa_chat_id, wamid, sender_role, body, sent_at) VALUES ('6281', 'x', 'w1', 'user', 'halo', NOW())");
  await db.query("INSERT INTO hitl_drafts (chat_key, wa_chat_id, status, last_turn_id, ai_action) VALUES ('6281', 'x', 'DRAFT_PENDING', 1, 'APPLY_SKIP')");
}
const contents = async () => (await db.query(`SELECT
  (SELECT jsonb_agg(jsonb_build_array(id, phone, room_detail, dietary_notes, allergens, password_hash)) FROM users) AS users,
  (SELECT jsonb_agg(jsonb_build_array(id, customer_id, status, total_meals)) FROM subscriptions) AS subs,
  (SELECT jsonb_agg(jsonb_build_array(id, delivery_date, session, status) ORDER BY id) FROM catering_deliveries) AS meals,
  (SELECT jsonb_agg(jsonb_build_array(id, wamid, body)) FROM chat_messages) AS chat,
  (SELECT jsonb_agg(jsonb_build_array(id, version, status, last_turn_id)) FROM hitl_drafts) AS drafts`)).rows[0];

test('every earlier version upgrades to exactly the schema of a fresh install and keeps its customers', async () => {
  assert.equal(await migrate(db), 'migrated');
  const fresh = await schema();
  for (let version = 1; version < files.length; version += 1) {
    await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await install(version);
    await customers();
    const before = await contents();
    assert.equal(await ensureSchema(db), 'upgraded', `from ${files[version - 1]}`);
    assert.deepEqual(await schema(), fresh, `the upgrade from ${files[version - 1]} ends in a different schema`);
    assert.deepEqual(await contents(), before, `the upgrade from ${files[version - 1]} changed customer data`);
    assert.equal(await ensureSchema(db), 'skipped');
  }
});

test('an upgrade that fails halfway leaves the old version fully intact and can be repeated', async () => {
  await install(1);
  await customers();
  // Migration 005 creates an index with this name, so 002 to 004 have already run when it fails.
  await db.query('CREATE INDEX idx_sub_payments_status ON users (phone)');
  const [before, data] = [await schema(), await contents()];
  await assert.rejects(ensureSchema(db), /idx_sub_payments_status/);
  assert.deepEqual(await schema(), before, 'a failed deploy left a half-upgraded database');
  assert.deepEqual(await contents(), data);
  await db.query('DROP INDEX idx_sub_payments_status');
  assert.equal(await ensureSchema(db), 'upgraded');
});

test('two containers starting at the same moment migrate once', async () => {
  const outcomes = await Promise.all([ensureSchema(db), ensureSchema(db), ensureSchema(db)]);
  assert.deepEqual(outcomes.sort(), ['migrated', 'skipped', 'skipped']);
});

test('the database itself refuses rows that would break money, quota or identity', async () => {
  await migrate(db);
  const [user, admin, pack] = [await makeUser(db), await makeAdmin(db), await makePackage(db)];
  const sub = await makeSubscription(db, { customer: user, pack, status: 'ACTIVE' });
  await makeDelivery(db, { sub, date: '2026-12-01' });
  await db.query("INSERT INTO subscription_payments (subscription_id, customer_id, reference_code, amount_idr) VALUES ($1, $2, 'NMR-1', 1000)", [sub.id, user.id]);
  const insertUser = (columns, values) => [`INSERT INTO users (role, phone, full_name, password_hash${columns}) VALUES ('STUDENT', '628000000001', 'x', 'h'${values})`, []];
  const meal = (status, date = '2026-12-01') => ['INSERT INTO catering_deliveries (subscription_id, customer_id, delivery_date, session, status) VALUES ($1, $2, $3, \'morning\', $4)', [sub.id, user.id, date, status]];
  const [UNIQUE, CHECK, FOREIGN, NOT_NULL] = ['23505', '23514', '23503', '23502'];
  for (const [what, [sql, params], code] of [
    ['a second account on one phone', ['INSERT INTO users (role, phone, full_name, password_hash) VALUES (\'STUDENT\', $1, \'x\', \'h\')', [user.phone]], UNIQUE],
    ['a phone with symbols', ["INSERT INTO users (role, phone, full_name, password_hash) VALUES ('STUDENT', '+62800000000', 'x', 'h')", []], CHECK],
    ['an unknown role', ["INSERT INTO users (role, phone, full_name, password_hash) VALUES ('OWNER', '628000000001', 'x', 'h')", []], CHECK],
    ['an account nobody can enter', ["INSERT INTO users (role, phone, full_name) VALUES ('STUDENT', '628000000001', 'x')", []], CHECK],
    ['a Google login on an unverified phone', insertUser(', google_sub', ", 'g'"), CHECK],
    ['a Google login for an admin', ["UPDATE users SET google_sub = 'g', phone_verified = TRUE WHERE id = $1", [admin.id]], CHECK],
    ['a scheduled meal in a taken slot', meal('SCHEDULED'), UNIQUE],
    ['a skipped meal in a taken slot', meal('SKIPPED'), UNIQUE],
    ['a delivered meal in a taken slot', meal('DELIVERED'), UNIQUE],
    ['an unknown meal status', meal('LOST', '2026-12-02'), CHECK],
    ['a meal without an order', ["INSERT INTO catering_deliveries (subscription_id, customer_id, delivery_date, session) VALUES (gen_random_uuid(), $1, '2026-12-03', 'morning')", [user.id]], FOREIGN],
    ['an order for zero meals', ["INSERT INTO subscriptions (customer_id, package_id, status, total_meals, start_date) VALUES ($1, $2, 'ACTIVE', 0, '2026-12-01')", [user.id, pack.id]], CHECK],
    ['an unknown order status', ["UPDATE subscriptions SET status = 'PAID' WHERE id = $1", [sub.id]], CHECK],
    ['a negative price', ['UPDATE packages SET price_idr = -1 WHERE id = $1', [pack.id]], CHECK],
    ['a package without meals', ['UPDATE packages SET meals_included = 0 WHERE id = $1', [pack.id]], CHECK],
    ['a second payment for one order', ["INSERT INTO subscription_payments (subscription_id, customer_id, reference_code, amount_idr) VALUES ($1, $2, 'NMR-2', 1000)", [sub.id, user.id]], UNIQUE],
    ['a proof without its type and size', ["UPDATE subscription_payments SET proof_bytes = '\\x00' WHERE subscription_id = $1", [sub.id]], CHECK],
    ['an unknown payment status', ["UPDATE subscription_payments SET payment_status = 'PAID' WHERE subscription_id = $1", [sub.id]], CHECK],
    ['deleting a customer with orders', ['DELETE FROM users WHERE id = $1', [user.id]], FOREIGN],
    ['deleting an order with meals', ['DELETE FROM subscriptions WHERE id = $1', [sub.id]], FOREIGN],
    ['a chat message without text', ["INSERT INTO chat_messages (chat_key, wa_chat_id, sender_role, sent_at) VALUES ('6281', 'x', 'user', NOW())", []], NOT_NULL],
    ['a chat message from an unknown role', ["INSERT INTO chat_messages (chat_key, wa_chat_id, sender_role, body, sent_at) VALUES ('6281', 'x', 'system', 'x', NOW())", []], CHECK],
  ]) {
    await assert.rejects(db.query(sql, params), (error) => { assert.equal(error.code, code, `${what}: ${error.message}`); return true; }, `the database accepted ${what}`);
  }
  await db.query(...meal('CANCELLED')); // cancelled rows never block a slot
  const { rows } = await db.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name ~ 'quota|remaining'");
  assert.deepEqual(rows, [], 'the remaining quota must stay derived from scheduled meals');
});
