import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import bcrypt from 'bcrypt';
import pg from 'pg';
import { createApp } from '../src/app.js';
import { createPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { seed } from '../src/db/seed.js';

const tables = ['ai_decision_logs', 'app_config', 'catering_deliveries', 'chat_messages', 'ds_demand_forecasts', 'ds_skip_metrics', 'hitl_drafts', 'outbox_messages', 'packages', 'phone_otps', 'subscriptions', 'users'];
const input = {
  admin: { phone: '00000000000', full_name: 'Synthetic Admin', password: randomBytes(24).toString('hex') },
  packages: [{ code: 'TEST_HEMAT_10', name: 'Synthetic Hemat', tier: 'hemat', meals_included: 10, price_idr: 120000 }],
};

test('PostgreSQL 16 foundation', async (t) => {
  assert.ok(process.env.DATABASE_URL, 'Set DATABASE_URL to a disposable PostgreSQL 16 instance with CREATEDB permission.');
  const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await control.connect();
  const databaseName = `fs01_test_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${databaseName}`;
  let database;
  t.after(async () => {
    if (database) await database.end();
    await control.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
    await control.end();
  });
  await control.query(`CREATE DATABASE "${databaseName}"`);
  database = createPool(url.toString());

  await t.test('migrates exactly the frozen 12 tables and rejects replay without destroying data', async () => {
    await migrate(database);
    const { rows } = await database.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
    assert.deepEqual(rows.map((row) => row.tablename), tables);
    assert.match((await database.query('SHOW server_version')).rows[0].server_version, /^16\./);
    assert.equal((await database.query('SHOW timezone')).rows[0].TimeZone, 'Asia/Jakarta');
    await assert.rejects(migrate(database), /empty public schema/);
  });

  await t.test('seeds hashed admin, normalized phone, packages, and passive bot defaults', async () => {
    await seed(database, input);
    const { rows: [admin] } = await database.query("SELECT * FROM users WHERE role = 'ADMIN'");
    assert.equal(admin.phone, '620000000000');
    assert.equal(admin.email, null);
    assert.equal(await bcrypt.compare(input.admin.password, admin.password_hash), true);
    const { rows: [pack] } = await database.query('SELECT * FROM packages');
    assert.equal(pack.meals_included, 10);
    assert.deepEqual(pack.delivery_days, [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(pack.sessions_allowed, ['morning', 'afternoon']);
    const config = Object.fromEntries((await database.query('SELECT key, value FROM app_config')).rows.map(({ key, value }) => [key, value]));
    assert.deepEqual(config.bot_schedule, []);
    assert.equal(config.bot_mode_override, 'PASSIVE');
    assert.deepEqual(config.today_menu, { morning: '', afternoon: '' });
    assert.equal(config.wa_status.status, 'STOPPED');
    assert.equal(config.sop_faq, '');
  });

  await t.test('CLI rejects migration replay and preserves Unicode split across stdin chunks', async () => {
    const run = async (command, data, expectedExit = 0) => {
      const child = spawn(process.execPath, ['src/db/cli.js', command], {
        cwd: new URL('../', import.meta.url),
        env: { ...process.env, DATABASE_URL: url.toString() },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
      child.stdout.resume();
      const result = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code) => resolve(code));
      });
      if (data) {
        const bytes = Buffer.from(JSON.stringify(data));
        const split = bytes.indexOf(Buffer.from('🥗')) + 1;
        child.stdin.write(bytes.subarray(0, split));
        await delay(500);
        child.stdin.end(bytes.subarray(split));
      } else child.stdin.end();
      assert.equal(await result, expectedExit, stderr);
    };
    await run('migrate', undefined, 1);
    await run('seed', { ...input, packages: [{ ...input.packages[0], code: 'TEST_UNICODE', name: "Owner's 🥗 package" }] });
    const { rows: [pack] } = await database.query("SELECT name FROM packages WHERE code = 'TEST_UNICODE'");
    assert.equal(pack.name, "Owner's 🥗 package");
  });

  await t.test('seed replay preserves existing credentials, package prices and admin settings', async () => {
    const { rows: [before] } = await database.query("SELECT password_hash FROM users WHERE role = 'ADMIN'");
    await database.query("UPDATE app_config SET value = '\"AGENTIC\"'::jsonb WHERE key = 'bot_mode_override'");
    await seed(database, { ...input, admin: { ...input.admin, password: randomBytes(24).toString('hex') }, packages: [{ ...input.packages[0], price_idr: 999 }] });
    assert.equal((await database.query('SELECT COUNT(*)::int AS count FROM users')).rows[0].count, 1);
    assert.equal((await database.query('SELECT password_hash FROM users')).rows[0].password_hash, before.password_hash);
    assert.equal((await database.query('SELECT price_idr FROM packages')).rows[0].price_idr, 120000);
    assert.equal((await database.query("SELECT value FROM app_config WHERE key = 'bot_mode_override'")).rows[0].value, 'AGENTIC');
  });

  await t.test('rejects invalid seed before writes and rejects an existing student as bootstrap admin', async () => {
    await assert.rejects(seed(database, { ...input, packages: [{ ...input.packages[0], meals_included: 0 }] }), /Seed input/);
    await assert.rejects(seed(database, { ...input, admin: { ...input.admin, password: '🙂'.repeat(20) } }), /Seed input/);
    await database.query("UPDATE users SET role = 'STUDENT'");
    await assert.rejects(seed(database, input), /admin/i);
    await database.query("UPDATE users SET role = 'ADMIN'");
  });

  await t.test('partial unique indexes permit cancelled slots but reject active duplicates and two open drafts', async () => {
    const { rows: [admin] } = await database.query('SELECT id FROM users');
    const { rows: [pack] } = await database.query('SELECT id FROM packages');
    const { rows: [sub] } = await database.query("INSERT INTO subscriptions (customer_id, package_id, status, total_meals, start_date) VALUES ($1,$2,'ACTIVE',10,'2026-12-11') RETURNING id", [admin.id, pack.id]);
    const slot = "INSERT INTO catering_deliveries (subscription_id, customer_id, delivery_date, session, status) VALUES ($1,$2,'2026-12-11','morning',$3)";
    await database.query(slot, [sub.id, admin.id, 'CANCELLED']);
    await database.query(slot, [sub.id, admin.id, 'SCHEDULED']);
    await assert.rejects(database.query(slot, [sub.id, admin.id, 'SKIPPED']), { code: '23505' });
    const draft = "INSERT INTO hitl_drafts (chat_key, wa_chat_id, status, last_turn_id, ai_action) VALUES ('synthetic','synthetic@lid',$1,1,'DEGRADED_MANUAL')";
    await database.query(draft, ['DRAFT_PENDING']);
    await assert.rejects(database.query(draft, ['PROCESSING_DEGRADED']), { code: '23505' });
  });

  await t.test('DS seed loads and replays in the migrated database', async () => {
    const sql = await readFile(new URL('../../../ds/seed_analytics.sql', import.meta.url), 'utf8');
    await database.query(sql);
    await database.query(sql);
    assert.equal((await database.query('SELECT COUNT(*)::int AS count FROM ds_demand_forecasts')).rows[0].count, 42);
    assert.equal((await database.query('SELECT COUNT(*)::int AS count FROM ds_skip_metrics')).rows[0].count, 504);
  });

  await t.test('refuses a partial schema rather than reporting successful migration', async () => {
    await database.query('ALTER TABLE ds_skip_metrics RENAME TO unexpected_table');
    try {
      await assert.rejects(migrate(database), /empty public schema/);
    } finally {
      await database.query('ALTER TABLE unexpected_table RENAME TO ds_skip_metrics');
    }
  });

  await t.test('does not report successful migration when an integrity index is missing', async () => {
    await database.query('DROP INDEX uq_deliveries_active_slot');
    try {
      await assert.rejects(migrate(database), /empty public schema/);
    } finally {
      await database.query("CREATE UNIQUE INDEX uq_deliveries_active_slot ON catering_deliveries(customer_id, delivery_date, session) WHERE status IN ('SCHEDULED','SKIPPED','DELIVERED')");
    }
  });

  await t.test('health checks the real database and reports its later failure', async () => {
    const server = createApp(database).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const healthUrl = `http://127.0.0.1:${server.address().port}/api/v1/health`;
      assert.equal((await fetch(healthUrl)).status, 200);
      await database.end();
      assert.equal((await fetch(healthUrl)).status, 503);
      database = undefined;
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
