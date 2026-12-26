import express from 'express';
import { createAdminHitlRouter } from '../src/routes/admin-hitl.js';
import { createInternalRouter } from '../src/routes/internal.js';
import { listAuditLogs } from '../src/services/audit.js';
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
import { ensureSchema } from '../src/db/ensure-schema.js';
import { seed } from '../src/db/seed.js';
import { inTransaction, finalizeSession } from '../src/services/deliveries.js';
import { reconcileAnalytics, enqueueFinalization, refreshNextSnapshot, enqueueSnapshotRevision } from '../src/services/analytics-snapshots.js';
import { operationalHistoryDays, scheduleForecast, runNextForecast, enqueueManualForecast } from '../src/services/analytics-forecast.js';
import { listenSafely } from '../test-support/serve.js';

const tables = ['ai_decision_logs', 'app_config', 'catering_deliveries', 'chat_messages', 'ds_actual_snapshots', 'ds_analytics_refresh_jobs', 'ds_demand_forecasts', 'ds_forecast_editions', 'ds_forecast_evaluations', 'ds_forecast_jobs', 'ds_skip_metrics', 'hitl_drafts', 'menu_items', 'menu_schedule', 'outbox_messages', 'packages', 'phone_otps', 'subscription_payments', 'subscriptions', 'users'];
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

  await t.test('migrates exactly the 20 tables and rejects replay without destroying data', async () => {
    await migrate(database);
    const { rows } = await database.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
    assert.deepEqual(rows.map((row) => row.tablename), tables);
    assert.match((await database.query('SHOW server_version')).rows[0].server_version, /^16\./);
    assert.equal((await database.query('SHOW timezone')).rows[0].TimeZone, 'Asia/Jakarta');
    await assert.rejects(migrate(database), /already up to date/);
  });

  await t.test('seeds hashed admin, normalized phone, packages, and passive bot defaults', async () => {
    await seed(database, input);
    const { rows: [admin] } = await database.query("SELECT * FROM users WHERE role = 'ADMIN'");
    assert.equal(admin.phone, '620000000000');
    assert.equal(admin.email, null);
    assert.equal(await bcrypt.compare(input.admin.password, admin.password_hash), true);
    const { rows: [pack] } = await database.query('SELECT * FROM packages');
    assert.equal(pack.meals_included, 10);
    assert.deepEqual(pack.delivery_days, [1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(pack.sessions_allowed, ['morning', 'afternoon']);
    const config = Object.fromEntries((await database.query('SELECT key, value FROM app_config')).rows.map(({ key, value }) => [key, value]));
    assert.deepEqual(config.bot_schedule, []);
    assert.equal(config.bot_mode_override, 'PASSIVE');
    assert.deepEqual(config.skip_cutoffs, {
      morning_time: '21:00',
      morning_day_offset: -1,
      afternoon_time: '12:00',
      afternoon_day_offset: 0,
    });
    assert.equal(config.wa_status.status, 'STOPPED');
    assert.equal(config.sop_faq, undefined);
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
    await run('seed-analytics');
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
      await assert.rejects(migrate(database), /Unexpected schema state/);
    } finally {
      await database.query('ALTER TABLE unexpected_table RENAME TO ds_skip_metrics');
    }
  });

  await t.test('does not report successful migration when an integrity index is missing', async () => {
    await database.query('DROP INDEX uq_deliveries_active_slot');
    try {
      await assert.rejects(migrate(database), /missing integrity indexes/);
    } finally {
      await database.query("CREATE UNIQUE INDEX uq_deliveries_active_slot ON catering_deliveries(customer_id, delivery_date, session) WHERE status IN ('SCHEDULED','SKIPPED','DELIVERED')");
    }
  });

  await t.test('finalized snapshot is atomic, source separated and revisions are immutable', async () => {
    const {rows:[admin]}=await database.query("SELECT id FROM users WHERE role='ADMIN'");
    await inTransaction(database,async client=>{await finalizeSession(client,{date:'2026-12-11',session:'morning'});await enqueueFinalization(client,'2026-12-11','morning');});
    assert.equal(await refreshNextSnapshot(database),true);
    let rows=(await database.query("SELECT * FROM ds_actual_snapshots WHERE service_date='2026-12-11' AND session='morning' ORDER BY dorm_cluster")).rows;
    assert.equal(rows.length,3);assert.equal(rows.find(r=>r.dorm_cluster==='Kost').delivered_count,1);assert.equal(rows.find(r=>r.dorm_cluster==='Kost').skipped_count,0);
    await enqueueFinalization(database,'2026-12-11','morning');assert.equal(await refreshNextSnapshot(database),false);
    await enqueueFinalization(database,'2026-12-11','afternoon');assert.equal(await refreshNextSnapshot(database),true);
    assert.equal((await database.query("SELECT count(*)::int n FROM ds_skip_metrics WHERE source='operational' AND metric_date='2026-12-11'")).rows[0].n,6);
    await database.query("UPDATE catering_deliveries SET status='SKIPPED' WHERE delivery_date='2026-12-11' AND session='morning' AND status='DELIVERED'");
    await enqueueSnapshotRevision(database,{date:'2026-12-11',session:'morning',expectedVersion:1,reason:'fixture correction',actor:admin.id});
    assert.equal(await refreshNextSnapshot(database),true);
    rows=(await database.query("SELECT * FROM ds_actual_snapshots WHERE service_date='2026-12-11' AND session='morning' AND dorm_cluster='Kost' ORDER BY snapshot_version")).rows;
    assert.equal(rows[0].delivered_count,1);assert.equal(rows[1].skipped_count,1);
    assert.equal((await database.query("SELECT count(*)::int n FROM ds_skip_metrics WHERE source='synthetic'")).rows[0].n,504);
  });

  await t.test('forecast jobs publish real-shaped editions once, filter cutoff and retain only six', async()=>{
    const worker=async(_command,payload)=>{
      const predictions=[];
      for(let time=Date.parse(payload.origin);time<=Date.parse(payload.cycle_end);time+=86400000)for(const session of ['morning','afternoon'])for(const dorm_cluster of ['Asrama IPB','Asrama Cifor','Kost'])predictions.push({forecast_date:new Date(time).toISOString().slice(0,10),session,dorm_cluster,predicted_portions:5});
      return {job_id:payload.job_id,issue_date:payload.origin,source:payload.source,model_name:'LightGBM',model_version:'a'.repeat(64),training_start:'2026-09-14',training_end:'2026-12-06',comparison:{winner:'LightGBM'},predictions};
    };
    // The DS seed is stamped with the real NOW(); keep it older than the mocked clock on any calendar day.
    await database.query("UPDATE ds_forecast_editions SET published_at='2026-12-20' WHERE source_reason='historical_seed'");
    const monday=new Date('2026-12-21T09:00:00+07:00');await scheduleForecast(database,monday);await scheduleForecast(database,monday);
    assert.equal(await runNextForecast(database,{worker,clock:()=>monday}),true);
    const first=(await database.query("SELECT * FROM ds_forecast_editions WHERE source_reason='cold_start' ORDER BY published_at DESC LIMIT 1")).rows[0];assert.equal(first.published_slots,81);
    assert.equal(await runNextForecast(database,{worker,clock:()=>monday}),false);
    const wednesday=new Date('2026-12-23T09:00:00+07:00');
    for(let i=0;i<6;i++){const key=randomUUID();const job=await enqueueManualForecast(database,key,wednesday);assert.equal((await enqueueManualForecast(database,key,wednesday)).id,job.id);assert.equal(await runNextForecast(database,{worker,clock:()=>new Date(wednesday.getTime()+i*1000)}),true);}
    assert.equal((await database.query('SELECT count(*)::int n FROM ds_forecast_editions')).rows[0].n,6);
    assert.equal((await database.query('SELECT count(*)::int n FROM ds_forecast_editions WHERE published_slots=69')).rows[0].n,6);
    assert.equal((await database.query('SELECT count(*)::int n FROM ds_actual_snapshots')).rows[0].n,9);
  });

  await t.test('missing operational history retries then publishes explicitly labeled synthetic fallback', async()=>{
    await database.query("UPDATE app_config SET value=to_jsonb('2026-09-01'::text) WHERE key='ds_operational_start_date'");
    const monday=new Date('2027-01-04T02:00:00+07:00');await scheduleForecast(database,monday);
    const worker=async(_command,payload)=>{const predictions=[];for(let time=Date.parse(payload.origin);time<=Date.parse(payload.cycle_end);time+=86400000)for(const session of ['morning','afternoon'])for(const dorm_cluster of ['Asrama IPB','Asrama Cifor','Kost'])predictions.push({forecast_date:new Date(time).toISOString().slice(0,10),session,dorm_cluster,predicted_portions:5});return {job_id:payload.job_id,issue_date:payload.origin,source:payload.source,model_name:'LightGBM',model_version:'b'.repeat(64),training_start:'2026-09-14',training_end:'2026-12-06',comparison:{winner:'LightGBM'},predictions};};
    await runNextForecast(database,{worker,clock:()=>monday});
    const {rows:[retry]}=await database.query("SELECT * FROM ds_forecast_jobs WHERE request_key='automatic:2027-01-04'");assert.equal(retry.status,'RETRY_WAIT');assert.equal(retry.error_code,'OPERATIONAL_HISTORY_INCOMPLETE');
    await database.query('UPDATE ds_forecast_jobs SET next_attempt_at=NOW() WHERE id=$1',[retry.id]);
    await runNextForecast(database,{worker,clock:()=>new Date('2027-01-04T09:00:00+07:00')});
    const {rows:[edition]}=await database.query('SELECT * FROM ds_forecast_editions WHERE job_id=$1',[retry.id]);assert.equal(edition.source,'synthetic');assert.equal(edition.source_reason,'operational_history_incomplete');assert.equal(edition.published_slots,81);
  });

  await t.test('incomplete refresh retries without inventing zero and succeeds after finalization', async()=>{
    const {rows:[sub]}=await database.query('SELECT id,customer_id FROM subscriptions LIMIT 1');
    await database.query("INSERT INTO catering_deliveries(subscription_id,customer_id,delivery_date,session,status) VALUES($1,$2,'2026-12-12','morning','SCHEDULED')",[sub.id,sub.customer_id]);
    await enqueueFinalization(database,'2026-12-12','morning');await refreshNextSnapshot(database);
    const {rows:[job]}=await database.query("SELECT id,status,error_code FROM ds_analytics_refresh_jobs WHERE service_date='2026-12-12' AND session='morning'");assert.equal(job.status,'RETRY_WAIT');assert.equal(job.error_code,'SESSION_INCOMPLETE');
    assert.equal((await database.query("SELECT count(*)::int n FROM ds_actual_snapshots WHERE service_date='2026-12-12'")).rows[0].n,0);
    await inTransaction(database,client=>finalizeSession(client,{date:'2026-12-12',session:'morning'}));await database.query('UPDATE ds_analytics_refresh_jobs SET next_attempt_at=NOW() WHERE id=$1',[job.id]);await refreshNextSnapshot(database);
    assert.equal((await database.query("SELECT count(*)::int n FROM ds_actual_snapshots WHERE service_date='2026-12-12'")).rows[0].n,3);
  });

  await t.test('reconciliation distinguishes missing sessions, routine closures and confirmed zeros', async () => {
    const monday = new Date('2026-12-21T00:01:00+07:00');
    await database.query(`UPDATE packages SET delivery_days=ARRAY[1,2,3,4,5,6]::SMALLINT[]`);
    await database.query(`UPDATE app_config SET value=to_jsonb('2026-12-17'::text)
      WHERE key='ds_operational_start_date'`);
    await reconcileAnalytics(database, monday);
    assert.equal(await refreshNextSnapshot(database), false);
    assert.equal(await operationalHistoryDays(database, '2026-12-21'), 0);

    // Sunday was observed at rollover and no package serves it.
    const sunday = await reconcileAnalytics(database, new Date('2026-12-20T10:00:00+07:00'));
    await reconcileAnalytics(database, monday, sunday);
    await reconcileAnalytics(database, monday, sunday);
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await refreshNextSnapshot(database), false);
    assert.equal(await operationalHistoryDays(database, '2026-12-21'), 1);

    // Old unconfirmed zero jobs must not extend the history until explicitly revised.
    await database.query(`UPDATE ds_analytics_refresh_jobs SET request_key='unverified:' || session
      WHERE service_date='2026-12-20'`);
    assert.equal(await operationalHistoryDays(database, '2026-12-21'), 0);
    const { rows: [admin] } = await database.query("SELECT id FROM users WHERE role='ADMIN'");
    await enqueueSnapshotRevision(database, { date: '2026-12-20', session: 'morning', expectedVersion: 1, reason: 'confirmed special closure', actor: admin.id });
    await enqueueSnapshotRevision(database, { date: '2026-12-20', session: 'afternoon', expectedVersion: 1, reason: 'confirmed special closure', actor: admin.id });
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await operationalHistoryDays(database, '2026-12-21'), 1);

    await database.query(`UPDATE packages SET delivery_days=ARRAY[7], sessions_allowed=ARRAY['morning']`);
    const partial = await reconcileAnalytics(database, new Date('2026-12-27T10:00:00+07:00'));
    assert.deepEqual(partial.closed, ['afternoon']);
    await reconcileAnalytics(database, new Date('2026-12-28T00:01:00+07:00'), partial);
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await refreshNextSnapshot(database), false);
    assert.equal(await operationalHistoryDays(database, '2026-12-28'), 0);
    const { rows } = await database.query(`SELECT DISTINCT session FROM ds_actual_snapshots
      WHERE service_date='2026-12-27'`);
    assert.deepEqual(rows, [{ session: 'afternoon' }]);

    // Non-canonical package sessions (e.g. unmigrated lunch/dinner) must fail closed, never inventing closures.
    await database.query(`UPDATE packages SET delivery_days=ARRAY[1,2,3,4,5,6], sessions_allowed=ARRAY['lunch','dinner']`);
    const invalidPkg = await reconcileAnalytics(database, new Date('2026-12-29T10:00:00+07:00'));
    assert.deepEqual(invalidPkg.closed, []);
    await database.query(`UPDATE packages SET delivery_days=ARRAY[1,2,3,4,5,6], sessions_allowed=ARRAY['morning','afternoon']`);
  });

  await t.test('downtime recovery creates snapshots only for delivered sessions without duplicating on retry', async () => {
    const { rows: [sub] } = await database.query('SELECT id, customer_id FROM subscriptions LIMIT 1');
    await database.query(`INSERT INTO catering_deliveries(subscription_id, customer_id, delivery_date, session, status)
      VALUES($1, $2, '2026-12-14', 'morning', 'SCHEDULED')`, [sub.id, sub.customer_id]);
    await database.query(`UPDATE app_config SET value=to_jsonb('2026-12-14'::text) WHERE key='ds_operational_start_date'`);
    // Dec 14 morning has a delivery; Dec 15-17 have no deliveries and no closure proof (3 gap days).
    await reconcileAnalytics(database, new Date('2026-12-18T00:05:00+07:00'));
    await reconcileAnalytics(database, new Date('2026-12-18T00:10:00+07:00'));
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await refreshNextSnapshot(database), false);
    assert.equal((await database.query(`SELECT count(*)::int n FROM ds_actual_snapshots
      WHERE service_date = '2026-12-14' AND session = 'morning'`)).rows[0].n, 3);
    assert.equal((await database.query(`SELECT count(*)::int n FROM ds_actual_snapshots
      WHERE service_date BETWEEN '2026-12-15' AND '2026-12-17'`)).rows[0].n, 0);
    assert.equal(await operationalHistoryDays(database, '2026-12-18'), 0);
  });

  await t.test('83 complete days wait when one session is unconfirmed and publish operational forecast once day 84 is confirmed holiday', async () => {
    const origin = '2027-04-12';
    const monday = new Date('2027-04-12T02:00:00+07:00');
    await database.query(`UPDATE app_config SET value=to_jsonb('2027-01-18'::text) WHERE key='ds_operational_start_date'`);
    await database.query(`
      INSERT INTO ds_analytics_refresh_jobs(request_key, service_date, session, snapshot_version, finalized_at)
      SELECT 'admin:' || day::date || ':' || slot || ':1', day::date, slot, 1, NOW()
      FROM generate_series('2027-01-18'::date, '2027-04-10'::date, '1 day') day
      CROSS JOIN unnest(ARRAY['morning','afternoon']) slot
      ON CONFLICT DO NOTHING`);
    while (await refreshNextSnapshot(database)) { /* drain 83 days */ }
    // 83 complete days through Saturday; on day 84 (2027-04-11 Sunday), only morning is confirmed while afternoon is still unconfirmed.
    assert.equal(await operationalHistoryDays(database, '2027-04-11'), 83);
    await enqueueFinalization(database, '2027-04-11', 'morning', new Date('2027-04-11T10:00:00+07:00'));
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await operationalHistoryDays(database, origin), 0);

    const worker = async (_command, payload) => {
      const predictions = [];
      for (let time = Date.parse(payload.origin); time <= Date.parse(payload.cycle_end); time += 86400000) {
        for (const session of ['morning', 'afternoon']) {
          for (const dorm_cluster of ['Asrama IPB', 'Asrama Cifor', 'Kost']) {
            predictions.push({ forecast_date: new Date(time).toISOString().slice(0, 10), session, dorm_cluster, predicted_portions: 6 });
          }
        }
      }
      return {
        job_id: payload.job_id, issue_date: payload.origin, source: payload.source,
        model_name: 'LightGBM', model_version: 'c'.repeat(64),
        training_start: '2027-01-18', training_end: '2027-04-11',
        comparison: { winner: 'LightGBM' }, predictions,
      };
    };

    await scheduleForecast(database, monday);
    assert.equal(await runNextForecast(database, { worker, clock: () => monday }), true);
    const { rows: [waiting] } = await database.query(`SELECT id, status, error_code FROM ds_forecast_jobs WHERE request_key='automatic:2027-04-12'`);
    assert.equal(waiting.status, 'RETRY_WAIT');
    assert.equal(waiting.error_code, 'OPERATIONAL_HISTORY_INCOMPLETE');
    assert.equal((await database.query(`SELECT count(*)::int n FROM ds_forecast_editions WHERE job_id=$1`, [waiting.id])).rows[0].n, 0);

    // Confirm day 84 (Sunday 2027-04-11) routine holiday via rollover; morning is already snapshotted so only afternoon is added.
    const observedSunday = await reconcileAnalytics(database, new Date('2027-04-11T10:00:00+07:00'));
    await reconcileAnalytics(database, new Date('2027-04-12T00:05:00+07:00'), observedSunday);
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await refreshNextSnapshot(database), false);
    assert.equal(await operationalHistoryDays(database, origin), 84);

    await database.query('UPDATE ds_forecast_jobs SET next_attempt_at=NOW() WHERE id=$1', [waiting.id]);
    assert.equal(await runNextForecast(database, { worker, clock: () => new Date('2027-04-12T02:30:00+07:00') }), true);
    const { rows: [doneJob] } = await database.query('SELECT status, source FROM ds_forecast_jobs WHERE id=$1', [waiting.id]);
    assert.equal(doneJob.status, 'SUCCEEDED');
    assert.equal(doneJob.source, 'operational');
    const { rows: [edition] } = await database.query('SELECT source, expected_slots, published_slots FROM ds_forecast_editions WHERE job_id=$1', [waiting.id]);
    assert.deepEqual(edition, { source: 'operational', expected_slots: 84, published_slots: 81 });
  });

  await t.test('operational history needs all six confirmed slots through yesterday', async () => {
    const origin = '2026-11-01';
    await database.query(`
      INSERT INTO ds_analytics_refresh_jobs(request_key, service_date, session, snapshot_version, finalized_at)
      SELECT 'admin:' || day::date || ':' || slot || ':1', day::date, slot, 1, NOW()
      FROM generate_series($1::date - 84, $1::date - 1, '1 day') day
      CROSS JOIN unnest(ARRAY['morning','afternoon']) slot
      WHERE day::date <> $1::date - 84 OR slot = 'morning'`, [origin]);
    for (let i = 0; i < 167; i++) assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await operationalHistoryDays(database, origin), 83);
    await enqueueFinalization(database, '2026-08-09', 'afternoon');
    assert.equal(await refreshNextSnapshot(database), true);
    assert.equal(await operationalHistoryDays(database, origin), 84);
  });

  await t.test('upgrades the original twelve-table database and preserves historical synthetic seed',async()=>{
    const oldName=`fs01_upgrade_${randomUUID().replaceAll('-','')}`;await control.query(`CREATE DATABASE "${oldName}"`);const oldUrl=new URL(process.env.DATABASE_URL);oldUrl.pathname=`/${oldName}`;const old=createPool(oldUrl.toString());
    try{
      await old.query(await readFile(new URL('../migrations/001_init.sql',import.meta.url),'utf8'));
      await old.query("INSERT INTO ds_demand_forecasts(forecast_date,session,dorm_cluster,predicted_portions,model_name) VALUES('2026-12-07','morning','Kost',6,'LightGBM')");
      await old.query("INSERT INTO ds_skip_metrics(metric_date,dorm_cluster,session,scheduled_count,skipped_count,skip_rate,is_synthetic) VALUES('2026-12-06','Kost','morning',0,0,0,true)");
      await migrate(old);assert.equal((await old.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n,20);
      assert.equal((await old.query('SELECT predicted_portions FROM ds_demand_forecasts')).rows[0].predicted_portions,6);
      assert.equal((await old.query('SELECT source FROM ds_forecast_editions')).rows[0].source,'synthetic');assert.equal((await old.query('SELECT skip_rate FROM ds_skip_metrics')).rows[0].skip_rate,null);
    }finally{await old.end();await control.query(`DROP DATABASE "${oldName}"`);}
  });

  await t.test('ensureSchema upgrades the 12- and 17-table schemas, skips 004 and rejects partial schemas', async () => {
    const withTempDb = async (fn) => {
      const tempName = `fs01_ensure_${randomUUID().replaceAll('-', '')}`;
      await control.query(`CREATE DATABASE "${tempName}"`);
      const tempUrl = new URL(process.env.DATABASE_URL);
      tempUrl.pathname = `/${tempName}`;
      const tempPool = createPool(tempUrl.toString());
      try {
        return await fn(tempPool);
      } finally {
        await tempPool.end();
        await control.query(`DROP DATABASE "${tempName}"`);
      }
    };

    // 1. Empty 0 -> 20, then 20 -> skipped
    await withTempDb(async (tempPool) => {
      assert.equal(await ensureSchema(tempPool), 'migrated');
      assert.equal((await tempPool.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n, 20);
      assert.equal(await ensureSchema(tempPool), 'skipped');
    });

    // 2. Existing 12 tables -> upgraded to 17, then skipped on repeat
    await withTempDb(async (tempPool) => {
      await tempPool.query(await readFile(new URL('../migrations/001_init.sql', import.meta.url), 'utf8'));
      await tempPool.query("INSERT INTO ds_demand_forecasts(forecast_date,session,dorm_cluster,predicted_portions,model_name) VALUES('2026-12-07','morning','Kost',8,'LightGBM')");
      assert.equal(await ensureSchema(tempPool), 'upgraded');
      assert.equal((await tempPool.query('SELECT predicted_portions FROM ds_demand_forecasts')).rows[0].predicted_portions, 8);
      assert.equal(await ensureSchema(tempPool), 'skipped');
    });

    // 3. Existing 17-table version 002 keeps user identities and outstanding OTPs.
    await withTempDb(async (tempPool) => {
      for (const file of ['001_init.sql', '002_analytics.sql']) {
        await tempPool.query(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
      }
      const { rows: [user] } = await tempPool.query(`
        INSERT INTO users (role, phone, password_hash, full_name)
        VALUES ('STUDENT', '628000000001', 'test-hash', 'Synthetic Student') RETURNING *`);
      const { rows: [otp] } = await tempPool.query(`
        INSERT INTO phone_otps (phone, purpose, code_hash, expires_at)
        VALUES ($1, 'RESET_PASSWORD', 'test-hash', NOW() + INTERVAL '5 minutes') RETURNING *`, [user.phone]);
      const outcomes = await Promise.all([ensureSchema(tempPool), ensureSchema(tempPool)]);
      assert.deepEqual(outcomes.sort(), ['skipped', 'upgraded']);
      assert.deepEqual((await tempPool.query('SELECT * FROM users')).rows, [{ ...user, google_sub: null }]);
      assert.deepEqual((await tempPool.query('SELECT * FROM phone_otps')).rows,
        [{ ...otp, link_hash: null, link_wamid: null }]);
      await assert.rejects(migrate(tempPool), /already up to date/);
      await assert.rejects(tempPool.query("UPDATE users SET google_sub = 'unverified'"), { code: '23514' });
      await assert.rejects(tempPool.query('UPDATE phone_otps SET code_hash = NULL'), { code: '23514' });
      await tempPool.query('ALTER TABLE phone_otps DROP CONSTRAINT phone_otps_link_hash_key');
      await assert.rejects(ensureSchema(tempPool), /Incomplete authentication schema/);
      await assert.rejects(migrate(tempPool), /Incomplete authentication schema/);
    });

    await withTempDb(async (pool) => {
      for (const file of ['001_init.sql', '002_analytics.sql', '003_google.sql']) {
        await pool.query(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
      }
      await pool.query(`INSERT INTO hitl_drafts (chat_key, wa_chat_id, status, last_turn_id, ai_action)
        VALUES ('old', 'old@lid', 'DRAFT_PENDING', 4, 'ESCALATE_OWNER')`);
      assert.equal(await ensureSchema(pool), 'upgraded');
      assert.equal(await ensureSchema(pool), 'skipped');
      const { rows } = await pool.query('SELECT version, owner_takeover, approved_actions FROM hitl_drafts');
      assert.deepEqual(rows, [{ version: 2, owner_takeover: true, approved_actions: [] }]);
      await pool.query('DROP INDEX uq_owner_takeover');
      await assert.rejects(ensureSchema(pool), /Incomplete HITL/);
    });

    // 4. Existing 17-table version 004 upgrades cleanly to 007 and rejects incomplete payment schema.
    await withTempDb(async (pool) => {
      for (const file of ['001_init.sql', '002_analytics.sql', '003_google.sql', '004_hitl_actions.sql']) {
        await pool.query(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
      }
      assert.equal(await ensureSchema(pool), 'upgraded');
      assert.equal((await pool.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'")).rows[0].n, 20);
      assert.equal(
        (await pool.query("SELECT character_maximum_length::int AS len FROM information_schema.columns WHERE table_name='users' AND column_name='room_detail'")).rows[0].len,
        255,
      );
      assert.equal(
        (await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='subscription_payments' AND column_name='menu_preferences'")).rows[0].n,
        1,
      );
      assert.equal(await ensureSchema(pool), 'skipped');
      await pool.query('DROP INDEX idx_sub_payments_status');
      await assert.rejects(ensureSchema(pool), /Incomplete checkout payment/);
    });

    // 5. Partial / unknown schema -> fail closed
    await withTempDb(async (tempPool) => {
      await tempPool.query('CREATE TABLE stray_partial (id INT PRIMARY KEY)');
      await assert.rejects(() => ensureSchema(tempPool), /Unexpected schema state/);
    });
  });

  await t.test('multi-action HITL from a single suggestion through atomic review and audit', async (t) => {
    const key = '628000000998';
    const chat = { chat_key: key, wa_chat_id: key + '@c.us' };
    const one = async (sql, params) => (await database.query(sql, params)).rows[0];
    const admin = await one("SELECT id FROM users WHERE role = 'ADMIN' LIMIT 1");
    const student = await one(`INSERT INTO users (role, phone, password_hash, full_name)
      VALUES ('STUDENT', $1, 'test', 'Test Review') RETURNING id`, [key]);
    const pack = await one("SELECT id FROM packages WHERE is_active LIMIT 1");
    const sub = await one(`INSERT INTO subscriptions(customer_id, package_id, status, total_meals, start_date)
      VALUES ($1, $2, 'ACTIVE', 3, '2099-01-05') RETURNING id`, [student.id, pack.id]);
    await database.query(`INSERT INTO catering_deliveries(subscription_id, customer_id, delivery_date, session, status)
      VALUES ($1,$2,'2099-01-05','morning','SCHEDULED'), ($1,$2,'2099-01-05','afternoon','SCHEDULED'),
             ($1,$2,'2099-01-06','morning','SCHEDULED')`, [sub.id, student.id]);
    const events = [];
    const app = express();
    app.use(express.json());
    app.use('/internal', createInternalRouter({ db: database, config: { internalApiKey: 'test' } }));
    app.use('/review', createAdminHitlRouter({
      db: database, guards: { requireAdmin(req, res, next) { req.user = admin; next(); } },
      sse: { publish: type => events.push(type) },
    }));
    const server = await listenSafely(app);
    t.after(() => new Promise(resolve => server.close(resolve)));
    const post = async (path, body) => fetch('http://127.0.0.1:' + server.address().port + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Internal-Api-Key': 'test' },
      body: JSON.stringify(body),
    });
    const ingest = async decision => {
      const turn = await (await post('/internal/chat/turns', { ...chat, wamid: randomUUID(), sender_role: 'user',
        body: 'Test', sent_at: new Date().toISOString() })).json();
      if (turn.owner_takeover) {
        const response = await fetch('http://127.0.0.1:' + server.address().port + '/review');
        const review = (await response.json()).drafts.find(d => d.chat_key === key && d.status === 'DRAFT_PENDING');
        assert.equal(review.chat_held, true);
        assert.ok(review.delivery_options.some(slot => slot.date === '2099-01-05' &&
          slot.session === 'morning' && slot.status === 'SKIPPED'));
        assert.ok(review.delivery_options.some(slot => slot.status === 'SCHEDULED'));
        assert.ok(review.delivery_options.every(slot => slot.status !== 'CANCELLED'));
        assert.equal(Number(review.last_turn_id), turn.turn_id);
        assert.equal(review.messages.length, decision.action === 'CANCEL_SKIP' ? 1 : 2);
        return { draft_id: review.id, draft_version: review.version };
      }
      const result = await post('/internal/hitl/ingest', { ...chat, decision, last_turn_id: turn.turn_id,
        mode: 'PASSIVE', model_name: 'test', latency_ms: 1 });
      assert.equal(result.status, 200);
      return result.json();
    };
    const approve = (draft, actions) => post('/review/' + draft.draft_id + '/approve', {
      expected_version: draft.draft_version, override_payload: { actions },
    });
    const meals = async () => (await one(`SELECT COUNT(*)::int AS n FROM catering_deliveries
      WHERE customer_id = $1 AND status = 'SCHEDULED'`, [student.id])).n;
    const receipts = () => database.query('SELECT body FROM outbox_messages WHERE chat_key = $1', [key]);
    const morning = { date: '2099-01-05', session: 'morning' };
    const skip = { action: 'APPLY_SKIP', target_slots: [morning] };
    const diet = { action: 'UPDATE_DIETARY', allergens: ['telur'], dietary_notes: 'Tanpa bawang', note: 'private',
      expected_dietary: { allergens: [], dietary_notes: '' } };
    const draft = await ingest({ ...skip, dietary_notes: 'Saya alergi telur', allergens: ['telur'] });
    const stale = await approve(draft, [skip, { ...diet, expected_dietary: { allergens: ['ikan'], dietary_notes: '' } }]);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, 'DIETARY_CHANGED');
    for (const batch of [[], [skip, skip], [diet, { action: 'QUERY_ONLY' }], [{ ...skip, package_id: pack.id }],
      [skip, { action: 'CANCEL_SKIP', target_slots: [{ ...morning, session: 'both' }] }]]) {
      assert.equal((await approve(draft, batch)).status, 400);
    }
    assert.equal((await approve(draft, [{ ...skip, target_slots: [{ ...morning, date: '2000-01-01' }] }])).status, 409);
    assert.equal((await approve(draft, [skip, diet, { action: 'RENEW_PACKAGE', package_id: randomUUID() }])).status, 404);
    assert.deepEqual(events, []);
    assert.deepEqual((await one('SELECT allergens FROM users WHERE id=$1', [student.id])).allergens, []);
    assert.equal((await one('SELECT COUNT(*)::int AS n FROM catering_deliveries WHERE customer_id=$1', [student.id])).n, 3);
    assert.equal((await one('SELECT consumed_by_draft_id FROM chat_messages WHERE chat_key=$1', [key])).consumed_by_draft_id, null);
    assert.equal((await receipts()).rowCount, 0);
    const race = await Promise.all([approve(draft, [diet, skip]), approve(draft, [diet, skip])]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 409]);
    const saved = (await race.find(r => r.ok).json()).draft;
    assert.deepEqual(saved.approved_actions, [skip, diet]);
    assert.equal(saved.ai_action, skip.action);
    assert.equal(saved.dietary_notes, 'Saya alergi telur');
    assert.equal((await one('SELECT dietary_notes FROM users WHERE id=$1', [student.id])).dietary_notes, 'Tanpa bawang');
    assert.deepEqual(events, ['hitl.updated', 'manifest.updated']);
    assert.equal(await meals(), 3);
    assert.deepEqual((await one('SELECT allergens FROM users WHERE id=$1', [student.id])).allergens, ['telur']);
    const outbox = await receipts();
    assert.equal(outbox.rowCount, 1);
    assert.match(outbox.rows[0].body, /skip.*pantangan/);
    assert.doesNotMatch(outbox.rows[0].body, /private|telur/);
    assert.match((await listAuditLogs(database)).find(log => log.id === 'hitl:' + saved.id).detail, /APPLY_SKIP, UPDATE_DIETARY/);

    const urgent = await ingest({ action: 'ESCALATE_OWNER' });
    const followup = { ...skip, target_slots: [{ date: '2099-01-06', session: 'morning' }] };
    const latest = await ingest(followup);
    assert.equal(urgent.draft_id, latest.draft_id);
    const resolution = { action: 'ESCALATE_OWNER', urgent_resolution: 'COMPENSATE_QUOTA',
      compensation_quota: 2, target_slots: [{ ...morning, session: 'afternoon' }] };
    assert.equal((await approve(urgent, [resolution])).status, 409);
    for (const batch of [[followup], [followup, resolution], [{ ...resolution, target_slots: [] }],
      [{ ...resolution, compensation_quota: 0 }], [{ ...resolution, compensation_quota: 11 }]]) {
      assert.equal((await approve(latest, batch)).status, 400);
    }
    const response = await approve(latest, [resolution, followup]);
    assert.equal(response.status, 200);
    const resolved = (await response.json()).draft;
    assert.equal(resolved.owner_takeover, true);
    assert.deepEqual(resolved.approved_actions, [resolution, followup]);
    assert.equal(await meals(), 4);
    assert.equal((await receipts()).rowCount, 1);
    const held = await ingest({ action: 'CANCEL_SKIP', target_slots: [morning] });
    assert.equal((await approve(held, [{ action: 'CANCEL_SKIP', target_slots: [morning] },
      { action: 'RENEW_PACKAGE', package_id: pack.id }])).status, 200);
    assert.equal((await receipts()).rowCount, 1);
    assert.ok(await meals() > 4);
  });

  await t.test('health checks the real database and reports its later failure', async () => {
    const server = await listenSafely(createApp(database));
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
