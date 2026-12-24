// Judging a forecast after its two weeks: only on complete data, once, and only revisable with a reason.
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { evaluateDueForecasts, evaluateForecast, runNextForecast, shiftDate, currentCycle } from '../src/services/analytics-forecast.js';
import { CLUSTERS, SESSIONS } from '../src/services/analytics-snapshots.js';
import { assertErrorEnvelope, createDatabase, makeAdmin, startApp } from '../test-support/harness.js';

const { db } = await createDatabase({ after });
const { call } = await startApp({ after }, { db });
const admin = await makeAdmin(db);
const [START, END] = ['2026-11-09', '2026-11-22']; // long past on any day this runs
const slots = Array.from({ length: 14 }, (_, i) => shiftDate(START, i)).flatMap((day) => SESSIONS.flatMap((session) => CLUSTERS.map((dorm) => [day, session, dorm])));
const reasonPath = (id) => `/api/v1/admin/analytics/forecast/editions/${id}/evaluation`;
let edition;

const actual = (day, session, dorm, version = 1, delivered = 9) => db.query(`WITH snapshot AS (
    INSERT INTO ds_actual_snapshots (service_date, session, dorm_cluster, snapshot_version, delivered_count, skipped_count, scheduled_count, unassigned_count, finalized_at)
    VALUES ($1, $2, $3, $4, $5::int, 1, $5::int + 1, 0, NOW()))
  INSERT INTO ds_skip_metrics (source, metric_date, session, dorm_cluster, scheduled_count, skipped_count, skip_rate, snapshot_version)
  VALUES ('operational', $1, $2, $3, $5::int + 1, 1, 1.0 / ($5::int + 1), $4)
  ON CONFLICT (source, metric_date, session, dorm_cluster) DO UPDATE SET scheduled_count = EXCLUDED.scheduled_count, skip_rate = EXCLUDED.skip_rate, snapshot_version = EXCLUDED.snapshot_version`, [day, session, dorm, version, delivered]);
const sent = [];
const worker = async (command, payload) => { sent.push([command, payload]); return { status: 'ready', total: { actual_count: payload.actuals.length, mae: sent.length } }; };

before(async () => {
  const { rows: [job] } = await db.query(`INSERT INTO ds_forecast_jobs (request_key, cycle_start, cycle_end, origin, trigger, source, status)
    VALUES ('automatic:past', $1, $2, $1, 'automatic', 'synthetic', 'SUCCEEDED') RETURNING id`, [START, END]);
  ({ rows: [edition] } = await db.query(`INSERT INTO ds_forecast_editions (job_id, cycle_start, cycle_end, origin, published_at, source, model_name, model_version, expected_slots, published_slots)
    VALUES ($1, $2, $3, $2, NOW(), 'synthetic', 'LightGBM', 'v', 84, 84) RETURNING id`, [job.id, START, END]));
  for (const slot of slots) await db.query('INSERT INTO ds_demand_forecasts (edition_id, forecast_date, session, dorm_cluster, predicted_portions) VALUES ($1, $2, $3, $4, 10)', [edition.id, ...slot]);
});

test('a forecast is judged once, only when every meal of its two weeks is known, and revised only with a reason', async () => {
  const [missing, ...known] = slots;
  const last = known.filter(([day]) => day === END);
  for (const slot of known.filter(([day]) => day !== END)) await actual(...slot);
  assert.deepEqual(await evaluateForecast(db, edition.id, { worker }), { status: 'pending' }, 'the last day is not finalised yet');
  for (const slot of last) await actual(...slot);
  assert.deepEqual(await evaluateForecast(db, edition.id, { worker }), { status: 'pending', available_count: 83, expected_count: 84 });
  assert.deepEqual((await call('GET', reasonPath(edition.id), { as: admin })).json, { status: 'pending', available_count: 83, expected_count: 84 });
  await assert.rejects(evaluateForecast(db, edition.id, { worker, reason: 'x' }), { status: 409, code: 'ANALYTICS_CONFLICT' });
  assert.equal(sent.length, 0, 'the model was asked to judge incomplete data');

  await actual(...missing);
  for (const broken of [{ status: 'pending' }, { status: 'ready' }, { status: 'ready', total: { actual_count: 83 } }]) {
    await assert.rejects(evaluateForecast(db, edition.id, { worker: async () => broken }), { message: 'DS_INVALID_EVALUATION' });
  }
  await evaluateDueForecasts(db, worker);
  await evaluateDueForecasts(db, worker);
  assert.equal(sent.length, 1, 'a judged forecast is judged again on every cycle');
  const [command, payload] = sent[0];
  assert.deepEqual([command, payload.cycle_start, payload.predictions.length, payload.actuals.length], ['evaluate', START, 84, 84]);
  assert.deepEqual(new Set(payload.actuals.map(({ portions }) => portions)), new Set([9]), 'skipped meals are not cooked and must not count');
  assert.equal((await evaluateForecast(db, edition.id, { worker })).total.mae, 1, 'a stored verdict must be returned unchanged');
  assert.equal(sent.length, 1);

  await actual(...missing, 2, 20);
  const revised = await evaluateForecast(db, edition.id, { worker, reason: 'salah hitung', actor: admin.id });
  assert.equal(revised.total.mae, 2);
  const { rows } = await db.query('SELECT revision_no, revision_reason, metrics->\'total\'->>\'mae\' AS mae, snapshot_refs FROM ds_forecast_evaluations ORDER BY revision_no');
  assert.deepEqual(rows.map((row) => [row.revision_no, row.revision_reason, row.mae]), [[1, null, '1'], [2, 'salah hitung', '2']], 'the first verdict must stay on record');
  const versionOf = (row) => row.snapshot_refs.find((ref) => ref.service_date === missing[0] && ref.session === missing[1] && ref.dorm_cluster === missing[2]).snapshot_version;
  assert.deepEqual(rows.map(versionOf), [1, 2]);
  const shown = await call('GET', reasonPath(edition.id), { as: admin });
  assert.deepEqual([shown.json.status, shown.json.evaluation.revision_no], ['ready', 2]);

  const racing = await Promise.allSettled(Array.from({ length: 5 }, () => evaluateForecast(db, edition.id, { worker, reason: 'bersamaan' })));
  for (const { reason } of racing.filter(({ status }) => status === 'rejected')) assert.equal(reason.code, 'ANALYTICS_CONFLICT');
  const numbers = (await db.query('SELECT revision_no FROM ds_forecast_evaluations ORDER BY revision_no')).rows.map((row) => row.revision_no);
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1), 'revisions must be numbered without gaps or duplicates');
  assert.equal(numbers.length, 2 + racing.filter(({ status }) => status === 'fulfilled').length);
});

test('a forecast for the running cycle is never judged early', async () => {
  const cycle = currentCycle();
  const { rows: [job] } = await db.query("INSERT INTO ds_forecast_jobs (request_key, cycle_start, cycle_end, origin, trigger, status) VALUES ('k', $1, $2, $1, 'manual', 'SUCCEEDED') RETURNING id", [cycle.start, cycle.end]);
  const { rows: [current] } = await db.query(`INSERT INTO ds_forecast_editions (job_id, cycle_start, cycle_end, origin, published_at, source, model_name, model_version, expected_slots, published_slots)
    VALUES ($1, $2, $3, $2, NOW(), 'synthetic', 'm', 'v', 84, 84) RETURNING id`, [job.id, cycle.start, cycle.end]);
  assert.deepEqual(await evaluateForecast(db, current.id, { worker }), { status: 'pending' });
  assertErrorEnvelope(await call('POST', `${reasonPath(current.id)}/revisions`, { as: admin, body: { reason: 'x' } }), 409, 'EVALUATION_PENDING');
});

test('the analytics pages filter by edition, week, dorm, session and period, and reject anything else', async () => {
  const get = async (path) => { const response = await call('GET', `/api/v1/admin/analytics/${path}`, { as: admin }); assert.equal(response.status, 200, `${path}: ${response.text}`); return response.json; };
  const whole = await get(`forecast?edition_id=${edition.id}`);
  assert.deepEqual([whole.state, whole.rows.length, whole.predictions.length, whole.edition.evaluation_status], ['stale', 14, 84, 'ready']);
  for (const [week, from] of [[1, START], [2, shiftDate(START, 7)]]) {
    const part = await get(`forecast?edition_id=${edition.id}&week=${week}`);
    assert.deepEqual([part.rows.length, part.rows[0].forecast_date, part.rows[0].morning], [7, from, 30]);
  }
  assert.equal((await get('forecast/editions')).editions.length, 2);
  const period = `skips?source=operational&from=${START}&to=${END}`;
  const all = await get(period);
  assert.deepEqual([all.state, all.coverage.complete_days, all.totals.skipped_count], ['ready', 14, 84]);
  const part = await get(`${period}&dorm_cluster=Kost&session=morning`);
  assert.deepEqual([part.totals.skipped_count, part.breakdown.length], [14, 1]);
  const gap = await get(`skips?source=operational&from=${shiftDate(START, -2)}&to=${END}`);
  assert.deepEqual([gap.state, gap.coverage.missing_dates], ['pending', [shiftDate(START, -2), shiftDate(START, -1)]], 'missing days must be shown, not counted as zero');
  assert.equal((await get('skips?source=synthetic&days=7')).state, 'empty');
  assert.equal((await get('skips?days=14')).source, 'operational');

  const unknown = '00000000-0000-4000-8000-000000000000';
  for (const [path, status] of [
    ['forecast?edition_id=x', 400], ['forecast?week=3', 400], [`forecast?edition_id=${unknown}`, 404], ['forecast/editions/x/evaluation', 400], [`forecast/editions/${unknown}/evaluation`, 404],
    ['skips?source=real', 400], ['skips?dorm_cluster=x', 400], ['skips?session=night', 400], ['skips?days=8', 400], [`skips?from=${START}`, 400], [`skips?from=${END}&to=${START}`, 400],
    [`skips?from=${START}&to=${END}&days=7`, 400], ['skips?from=2010-01-01&to=2026-01-01', 400],
  ]) assertErrorEnvelope(await call('GET', `/api/v1/admin/analytics/${path}`, { as: admin }), status);
  for (const body of [{}, { reason: ' ' }, { reason: 'x'.repeat(501) }, { reason: 5 }]) assertErrorEnvelope(await call('POST', `${reasonPath(edition.id)}/revisions`, { as: admin, body }), 400);
  assertErrorEnvelope(await call('POST', `${reasonPath(unknown)}/revisions`, { as: admin, body: { reason: 'x' } }), 404, 'EDITION_NOT_FOUND');
});

test('a forecast whose server died is taken over after its lease, and the dead run cannot publish any more', async () => {
  await db.query('DELETE FROM ds_forecast_jobs WHERE status <> \'SUCCEEDED\'');
  const cycle = currentCycle();
  const { rows: [job] } = await db.query("INSERT INTO ds_forecast_jobs (request_key, cycle_start, cycle_end, origin, trigger, status, attempts, lease_until) VALUES ('dead', $1, $2, $1, 'manual', 'RUNNING', 1, NOW() + INTERVAL '1 minute') RETURNING id", [cycle.start, cycle.end]);
  const failing = async () => { throw new Error('DS_UNAVAILABLE'); };
  assert.equal(await runNextForecast(db, { worker: failing }), false, 'a run that may still be alive was taken over');
  await db.query("UPDATE ds_forecast_jobs SET lease_until = NOW() - INTERVAL '1 second' WHERE id = $1", [job.id]);
  // While this run works, another server reclaims the job: the slower one must not overwrite the result.
  const overtaken = async () => { await db.query('UPDATE ds_forecast_jobs SET attempts = attempts + 1 WHERE id = $1', [job.id]); throw new Error('DS_UNAVAILABLE'); };
  assert.equal(await runNextForecast(db, { worker: overtaken }), true);
  assert.deepEqual((await db.query('SELECT status, attempts, error_code FROM ds_forecast_jobs WHERE id = $1', [job.id])).rows[0], { status: 'RUNNING', attempts: 3, error_code: null });
  await db.query("UPDATE ds_forecast_jobs SET lease_until = NOW() - INTERVAL '1 second' WHERE id = $1", [job.id]);
  let release;
  const slow = runNextForecast(db, { worker: () => new Promise((_, reject) => { release = () => reject(new Error('DS_TIMEOUT')); }) });
  while (!release) await new Promise(globalThis.setImmediate);
  assert.equal(await runNextForecast(db, { worker: failing }), false, 'two models ran at the same time');
  release();
  await slow;
  assert.deepEqual((await db.query('SELECT status, error_code FROM ds_forecast_jobs WHERE id = $1', [job.id])).rows[0], { status: 'RETRY_WAIT', error_code: 'DS_TIMEOUT' });
});
