import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inTransaction } from './deliveries.js';
import { todayWib, isBeforeCutoff, isCalendarDate } from './wib.js';
import { CLUSTERS, SESSIONS, verifiedMetrics } from './analytics-snapshots.js';

const ANCHOR = '2026-12-21';
const DAY_MS = 86400000;
const WEEK_MS = DAY_MS * 14;
const RETRY_MS = 30 * 60000;
const TIMEOUT = 120000;
export function shiftDate(date, offset) { return new Date(Date.parse(date + 'T00:00:00Z') + offset * DAY_MS).toISOString().slice(0, 10); }
export function currentCycle(now = new Date()) {
  const today = todayWib(now);
  const index = Math.floor((Date.parse(today + 'T00:00:00Z') - Date.parse(ANCHOR + 'T00:00:00Z')) / WEEK_MS);
  if (index < 0) return null;
  const start = shiftDate(ANCHOR, index * 14);
  return { start, end: shiftDate(start, 13), scheduledAt: new Date(`${start}T02:00:00+07:00`) };
}
function conflict(message) { return Object.assign(new Error(message), { status: 409, code: 'ANALYTICS_CONFLICT' }); }

export async function scheduleForecast(db, now = new Date()) {
  const cycle = currentCycle(now);
  if (!cycle || now < cycle.scheduledAt) return;
  await db.query(`UPDATE ds_forecast_jobs SET status='FAILED',error_code='CYCLE_EXPIRED',finished_at=NOW()
    WHERE cycle_end<$1 AND status IN ('QUEUED','RETRY_WAIT','RUNNING')`, [todayWib(now)]);
  await db.query(`INSERT INTO ds_forecast_jobs(request_key,cycle_start,cycle_end,origin,trigger,status)
    VALUES($1,$2,$3,$2,'automatic','QUEUED') ON CONFLICT(request_key) DO NOTHING`, [`automatic:${cycle.start}`, cycle.start, cycle.end]);
}

export async function enqueueManualForecast(db, requestKey, now = new Date()) {
  const cycle = currentCycle(now), origin = todayWib(now);
  return inTransaction(db, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('ds-forecast-enqueue'))");
    const { rows: [existing] } = await client.query('SELECT id,status FROM ds_forecast_jobs WHERE request_key=$1', [`manual:${requestKey}`]);
    if (existing) return existing;
    if (!cycle || (cycle.end === origin && !isBeforeCutoff('afternoon', origin, now))) throw conflict('Tidak ada slot forecast yang masih valid.');
    const { rows: [active] } = await client.query(`SELECT id FROM ds_forecast_jobs WHERE cycle_end >= $1 AND status IN ('QUEUED','RUNNING','RETRY_WAIT') LIMIT 1`, [origin]);
    if (active) throw Object.assign(conflict('Job forecast sedang aktif.'), { details: { job_id: active.id } });
    const { rows: [job] } = await client.query(`INSERT INTO ds_forecast_jobs(request_key,cycle_start,cycle_end,origin,trigger,status)
      VALUES($1,$2,$3,$4,'manual','QUEUED') RETURNING id,status`, [`manual:${requestKey}`, cycle.start, cycle.end, origin]);
    return job;
  });
}

export function runDs(command, payload, { signal, start = spawn } = {}) {
  const dockerPython = '/opt/ds-venv/bin/python';
  const inImage = existsSync(dockerPython);
  const root = fileURLToPath(new URL(inImage ? '../../' : '../../../../', import.meta.url));
  const localVenvPython = fileURLToPath(new URL('../../../../.venv/bin/python', import.meta.url));
  const pythonBin = inImage ? dockerPython : (existsSync(localVenvPython) ? localVenvPython : 'python3');
  return new Promise((resolve, reject) => {
    const child = start(pythonBin, ['-m', 'ds.forecasting.runner', command], {
      cwd: root, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: '/tmp', MPLCONFIGDIR: '/tmp' }, stdio: ['pipe', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL',
    });
    let output = '', settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (error) reject(error); else resolve(result);
    };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('DS_TIMEOUT')); }, TIMEOUT);
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk;
      if (Buffer.byteLength(output) > 2 * 1024 * 1024) { child.kill('SIGKILL'); finish(new Error('DS_OUTPUT_LIMIT')); }
    });
    child.stderr.resume();
    child.stdin.on('error', () => finish(new Error('DS_INPUT_FAILED')));
    child.on('error', () => finish(new Error('DS_UNAVAILABLE')));
    child.on('close', code => {
      if (code !== 0) return finish(new Error('DS_EXECUTION_FAILED'));
      try { finish(null, JSON.parse(output)); } catch { finish(new Error('DS_INVALID_OUTPUT')); }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

async function historyFor(db, origin) {
  const { rows } = await db.query(`SELECT metric_date::text AS service_date,session,dorm_cluster,
    scheduled_count-skipped_count AS portions FROM ${verifiedMetrics} WHERE source='operational' AND snapshot_version IS NOT NULL AND metric_date<$1
    AND NOT EXISTS (SELECT 1 FROM ds_analytics_refresh_jobs j WHERE j.service_date=verified.metric_date AND j.session=verified.session AND j.snapshot_version>verified.snapshot_version AND j.status<>'SUCCEEDED') ORDER BY metric_date`, [origin]);
  const counts = new Map();
  for (const row of rows) counts.set(row.service_date, (counts.get(row.service_date) ?? 0) + 1);
  let start = origin;
  while (counts.get(shiftDate(start,-1)) === 6) start = shiftDate(start,-1);
  return rows.filter(row => row.service_date >= start);
}

export async function operationalHistoryDays(db, origin = todayWib()) {
  return (await historyFor(db, origin)).length / 6;
}

function deadline(job) {
  const start = job.trigger === 'automatic' ? new Date(`${job.cycle_start}T02:00:00+07:00`) : new Date(job.created_at);
  return new Date(start.getTime() + 6 * 3600000);
}

async function sourceFor(db, job, now) {
  const history = await historyFor(db, job.origin);
  if (history.length >= 504) return { source: 'operational', history, reason: null };
  const { rows: [record] } = await db.query("SELECT value#>>'{}' AS start FROM app_config WHERE key='ds_operational_start_date'");
  const { rows: [previous] } = await db.query("SELECT 1 FROM ds_forecast_editions WHERE source='operational' LIMIT 1");
  // A successful operational job remains evidence even after its edition is pruned.
  const { rows: [operationalJob] } = await db.query("SELECT 1 FROM ds_forecast_jobs WHERE status='SUCCEEDED' AND source='operational' LIMIT 1");
  const cold = !previous && !operationalJob && (!record || shiftDate(record.start,84) > job.origin);
  if (cold) return { source: 'synthetic', history: [], reason: 'cold_start' };
  if (now < deadline(job)) throw new Error('OPERATIONAL_HISTORY_INCOMPLETE');
  return { source: 'synthetic', history: [], reason: 'operational_history_incomplete' };
}

export function validateForecast(job, payload, source) {
  if (!payload || payload.job_id !== job.id || payload.issue_date !== job.origin || payload.source !== source
      || !['LightGBM','Seasonal Naive lag 7'].includes(payload.model_name) || !/^[a-f0-9]{64}$/.test(payload.model_version)
      || !isCalendarDate(payload.training_start) || !isCalendarDate(payload.training_end) || payload.training_start > payload.training_end
      || payload.training_end >= job.origin || payload.comparison?.winner !== payload.model_name || !Array.isArray(payload.predictions)) throw new Error('DS_INVALID_OUTPUT');
  const expected = new Set();
  for (let day = job.origin; day <= job.cycle_end; day = shiftDate(day,1)) {
    for (const session of SESSIONS) for (const dorm of CLUSTERS) expected.add(`${day}|${session}|${dorm}`);
  }
  for (const row of payload.predictions) {
    if (!expected.delete(`${row.forecast_date}|${row.session}|${row.dorm_cluster}`) || !Number.isInteger(row.predicted_portions) || row.predicted_portions < 0) throw new Error('DS_INVALID_OUTPUT');
  }
  if (expected.size) throw new Error('DS_INVALID_OUTPUT');
}

export function validPublicationRows(predictions, publishedAt) {
  return predictions.filter(row => isBeforeCutoff(row.session,row.forecast_date,publishedAt));
}

async function publishForecast(db, job, payload, reason, clock) {
  return inTransaction(db, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('ds-forecast-publication'))");
    const { rows: [current] } = await client.query('SELECT status,attempts FROM ds_forecast_jobs WHERE id=$1 FOR UPDATE',[job.id]);
    if (current.status !== 'RUNNING' || current.attempts !== job.attempts) throw new Error('DS_JOB_LOST');
    const publishedAt = clock();
    const predictions = validPublicationRows(payload.predictions,publishedAt);
    if (!predictions.length) throw new Error('CYCLE_EXPIRED');
    const { rows: [edition] } = await client.query(`INSERT INTO ds_forecast_editions(job_id,cycle_start,cycle_end,origin,published_at,source,source_reason,model_name,model_version,training_start,training_end,comparison,expected_slots,published_slots)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,84,$13) RETURNING id`,[job.id,job.cycle_start,job.cycle_end,job.origin,publishedAt,payload.source,reason,payload.model_name,payload.model_version,payload.training_start,payload.training_end,JSON.stringify(payload.comparison),predictions.length]);
    for (const row of predictions) await client.query(`INSERT INTO ds_demand_forecasts(edition_id,forecast_date,session,dorm_cluster,predicted_portions) VALUES($1,$2,$3,$4,$5)`,[edition.id,row.forecast_date,row.session,row.dorm_cluster,row.predicted_portions]);
    await client.query(`UPDATE ds_forecast_jobs SET status='SUCCEEDED',finished_at=NOW(),lease_until=NULL,error_code=NULL,source=$2 WHERE id=$1`,[job.id,payload.source]);
    await client.query(`DELETE FROM ds_forecast_editions WHERE id IN (SELECT id FROM ds_forecast_editions ORDER BY published_at DESC,id DESC OFFSET 6)`);
    return edition.id;
  });
}

export async function runNextForecast(db, { worker = runDs, clock = () => new Date(), signal } = {}) {
  // Hold a session-scoped advisory lock across child execution, including on parallel FS instances.
  const lock = await db.connect();
  let acquired = false;
  try {
    const { rows: [result] } = await lock.query("SELECT pg_try_advisory_lock(hashtext('ds-forecast-worker')) AS acquired");
    acquired = result.acquired;
    if (!acquired) return false;
    const { rows: [job] } = await db.query(`UPDATE ds_forecast_jobs SET status='RUNNING',attempts=attempts+1,started_at=NOW(),lease_until=NOW()+INTERVAL '3 minutes'
      WHERE id=(SELECT id FROM ds_forecast_jobs WHERE (status IN ('QUEUED','RETRY_WAIT') AND next_attempt_at<=NOW()) OR (status='RUNNING' AND lease_until<=NOW())
      ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *,cycle_start::text AS cycle_start,cycle_end::text AS cycle_end,origin::text AS origin`);
    if (!job) return false;
    try {
      const now = clock();
      if (job.cycle_end < todayWib(now)) throw new Error('CYCLE_EXPIRED');
      const data = await sourceFor(db,job,now);
      const payload = await worker('issue',{job_id:job.id,trigger:job.trigger,cycle_start:job.cycle_start,cycle_end:job.cycle_end,origin:job.origin,source:data.source,history:data.history});
      validateForecast(job,payload,data.source);
      await publishForecast(db,job,payload,data.reason,clock);
    } catch (error) {
      if (signal?.aborted) {
        // Stopped by a deploy, not by the model: the next process runs it, whatever its deadline.
        await db.query(`UPDATE ds_forecast_jobs SET status='QUEUED',error_code=NULL,lease_until=NULL,next_attempt_at=NOW() WHERE id=$1 AND status='RUNNING' AND attempts=$2`,[job.id,job.attempts]);
        return true;
      }
      const code = ['OPERATIONAL_HISTORY_INCOMPLETE','CYCLE_EXPIRED','DS_TIMEOUT','DS_UNAVAILABLE','DS_INVALID_OUTPUT','DS_EXECUTION_FAILED'].includes(error.message) ? error.message : 'FORECAST_FAILED';
      const now = clock();
      const retry = code !== 'CYCLE_EXPIRED' && now < deadline(job);
      const next = new Date(Math.min(now.getTime()+RETRY_MS,deadline(job).getTime()));
      await db.query(`UPDATE ds_forecast_jobs SET status=$2::varchar,error_code=$3,lease_until=NULL,next_attempt_at=$4,finished_at=CASE WHEN $2::varchar='FAILED' THEN NOW() ELSE NULL END WHERE id=$1 AND status='RUNNING' AND attempts=$5`,[job.id,retry?'RETRY_WAIT':'FAILED',code,next,job.attempts]);
    }
    return true;
  } finally {
    if (acquired) await lock.query("SELECT pg_advisory_unlock(hashtext('ds-forecast-worker'))").catch(()=>{});
    lock.release();
  }
}

export async function evaluateForecast(db, editionId, { worker = runDs, reason = null, actor = null } = {}) {
  const { rows: [edition] } = await db.query(`SELECT *,cycle_start::text AS cycle_start,cycle_end::text AS cycle_end FROM ds_forecast_editions WHERE id=$1`,[editionId]);
  if (!edition) throw Object.assign(new Error('Edisi tidak ditemukan.'),{status:404,code:'EDITION_NOT_FOUND'});
  if (edition.cycle_end >= todayWib()) return {status:'pending'};
  const { rows: [lastDay] } = await db.query(`SELECT count(*)::int AS n FROM ${verifiedMetrics} WHERE source='operational' AND metric_date=$1`,[edition.cycle_end]);
  if(lastDay.n!==6)return {status:'pending'};
  const { rows: [prior] } = await db.query('SELECT revision_no,metrics FROM ds_forecast_evaluations WHERE edition_id=$1 ORDER BY revision_no DESC LIMIT 1',[editionId]);
  if (prior && !reason) return prior.metrics;
  if (!prior && reason) throw conflict('Evaluasi pertama belum tersedia.');
  const { rows } = await db.query(`SELECT p.forecast_date::text AS forecast_date,p.session,p.dorm_cluster,p.predicted_portions,
    a.scheduled_count-a.skipped_count AS portions,a.snapshot_version FROM ds_demand_forecasts p
    LEFT JOIN (SELECT * FROM ${verifiedMetrics} WHERE source='operational') a
      ON a.metric_date=p.forecast_date AND a.session=p.session AND a.dorm_cluster=p.dorm_cluster
    WHERE p.edition_id=$1 ORDER BY p.forecast_date,p.session,p.dorm_cluster`,[editionId]);
  if (rows.some(row=>row.portions===null)) return {status:'pending',available_count:rows.filter(row=>row.portions!==null).length,expected_count:rows.length};
  const predictions=rows.map(({forecast_date,session,dorm_cluster,predicted_portions})=>({forecast_date,session,dorm_cluster,predicted_portions}));
  const actuals=rows.map(({forecast_date,session,dorm_cluster,portions})=>({service_date:forecast_date,session,dorm_cluster,portions}));
  const refs=rows.map(({forecast_date,session,dorm_cluster,snapshot_version})=>({service_date:forecast_date,session,dorm_cluster,snapshot_version}));
  const metrics=await worker('evaluate',{cycle_start:edition.cycle_start,predictions,actuals});
  if (metrics.status !== 'ready' || metrics.total?.actual_count !== rows.length) throw new Error('DS_INVALID_EVALUATION');
  const stored=await db.query(`INSERT INTO ds_forecast_evaluations(edition_id,revision_no,snapshot_refs,metrics,revision_reason,revision_actor)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(edition_id,revision_no) DO NOTHING RETURNING revision_no`,[editionId,(prior?.revision_no??0)+1,JSON.stringify(refs),JSON.stringify(metrics),reason,actor]);
  if(!stored.rowCount&&reason)throw conflict('Versi evaluasi sudah berubah.');
  return metrics;
}

export async function evaluateDueForecasts(db, worker = runDs) {
  const { rows } = await db.query(`SELECT e.id FROM ds_forecast_editions e WHERE e.cycle_end<$1 AND NOT EXISTS
    (SELECT 1 FROM ds_forecast_evaluations v WHERE v.edition_id=e.id) ORDER BY published_at`,[todayWib()]);
  for (const row of rows) await evaluateForecast(db,row.id,{worker});
}
