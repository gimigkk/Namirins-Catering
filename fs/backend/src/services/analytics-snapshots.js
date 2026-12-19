import { inTransaction, expirePastScheduled } from './deliveries.js';
import { todayWib, isBeforeCutoff } from './wib.js';

export const CLUSTERS = ['Asrama IPB', 'Asrama Cifor', 'Kost'];
export const SESSIONS = ['morning', 'afternoon'];
const START_KEY = 'ds_operational_start_date';

export async function recordAnalyticsStart(client, date) {
  await client.query(`INSERT INTO app_config(key,value) VALUES($1,to_jsonb($2::text))
    ON CONFLICT(key) DO NOTHING`, [START_KEY, date]);
}

export async function enqueueFinalization(client, date, session) {
  // Early/future administrative actions are not evidence of a completed service session.
  // The midnight reconciliation records past sessions after normal finalization.
  if (isBeforeCutoff(session, date)) return;
  await recordAnalyticsStart(client, date);
  await client.query(`INSERT INTO ds_analytics_refresh_jobs(request_key,service_date,session,snapshot_version,finalized_at)
    VALUES($1,$2,$3,1,NOW()) ON CONFLICT DO NOTHING`, [`${date}:${session}:1`, date, session]);
}

export async function reconcileAnalytics(db, now = new Date()) {
  const today = todayWib(now);
  const {rows:[start]}=await db.query('SELECT value FROM app_config WHERE key=$1',[START_KEY]);
  if(!start){
    const {rows:[first]}=await db.query(`SELECT MIN(delivery_date)::text AS date FROM catering_deliveries
      WHERE delivery_date BETWEEN $1::date-1 AND $1 AND status IN ('SCHEDULED','DELIVERED','SKIPPED')`,[today]);
    // A backend that has never handled a real service must stay in simulation mode.
    if(!first.date)return;
    await recordAnalyticsStart(db,first.date);
  }
  await expirePastScheduled(db, today);
  await db.query(`INSERT INTO ds_analytics_refresh_jobs(request_key,service_date,session,snapshot_version,finalized_at)
    SELECT d::date::text||':'||s||':1',d::date,s,1,NOW()
    FROM app_config c CROSS JOIN LATERAL generate_series((c.value#>>'{}')::date, $2::date - 1, '1 day') d
    CROSS JOIN unnest($3::text[]) s WHERE c.key=$1 ON CONFLICT DO NOTHING`, [START_KEY, today, SESSIONS]);
}

function conflict(message) { return Object.assign(new Error(message), { status: 409, code: 'ANALYTICS_CONFLICT' }); }

export async function enqueueSnapshotRevision(db, { date, session, expectedVersion, reason, actor }) {
  return inTransaction(db, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('ds-snapshot:'||$1||':'||$2))", [date, session]);
    const { rows: [current] } = await client.query(`SELECT MAX(snapshot_version)::int AS version, MAX(finalized_at) AS finalized_at
      FROM ds_actual_snapshots WHERE service_date=$1 AND session=$2`, [date, session]);
    if (current.version !== expectedVersion || current.version === null) throw conflict('Versi snapshot sudah berubah atau belum tersedia.');
    const version = expectedVersion + 1;
    const { rows } = await client.query(`INSERT INTO ds_analytics_refresh_jobs(request_key,service_date,session,snapshot_version,finalized_at,revision_reason,revision_actor)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id,status`,
      [`${date}:${session}:${version}`, date, session, version, current.finalized_at, reason, actor]);
    if (!rows.length) throw conflict('Revisi snapshot sedang diproses.');
    return rows[0];
  });
}

async function publishSnapshot(client, job) {
  const { rows } = await client.query(`SELECT
      CASE WHEN u.dorm_cluster = ANY($3::text[]) THEN u.dorm_cluster ELSE 'Kost' END AS dorm_cluster,
      count(*) FILTER (WHERE d.status='DELIVERED')::int AS delivered_count,
      count(*) FILTER (WHERE d.status='SKIPPED')::int AS skipped_count,
      count(*) FILTER (WHERE d.status='SCHEDULED')::int AS pending_count,
      count(*) FILTER (WHERE d.status IN ('DELIVERED','SKIPPED') AND NOT (u.dorm_cluster = ANY($3::text[])))::int AS unassigned_count
    FROM catering_deliveries d JOIN users u ON u.id=d.customer_id
    WHERE d.delivery_date=$1 AND d.session=$2 GROUP BY 1`, [job.service_date, job.session, CLUSTERS]);
  if (rows.some(row => row.pending_count > 0)) throw new Error('SESSION_INCOMPLETE');
  const byCluster = new Map(rows.map(row => [row.dorm_cluster, row]));
  for (const dorm of CLUSTERS) {
    const row = byCluster.get(dorm) ?? { delivered_count: 0, skipped_count: 0, unassigned_count: 0 };
    const scheduled = row.delivered_count + row.skipped_count;
    await client.query(`INSERT INTO ds_actual_snapshots(service_date,session,dorm_cluster,snapshot_version,delivered_count,skipped_count,scheduled_count,unassigned_count,finalized_at,revision_reason,revision_actor)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [job.service_date, job.session, dorm, job.snapshot_version,
      row.delivered_count, row.skipped_count, scheduled, row.unassigned_count, job.finalized_at, job.revision_reason, job.revision_actor]);
    await client.query(`INSERT INTO ds_skip_metrics(source,metric_date,session,dorm_cluster,scheduled_count,skipped_count,skip_rate,snapshot_version)
      VALUES('operational',$1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(source,metric_date,session,dorm_cluster) DO UPDATE SET scheduled_count=EXCLUDED.scheduled_count,
      skipped_count=EXCLUDED.skipped_count,skip_rate=EXCLUDED.skip_rate,snapshot_version=EXCLUDED.snapshot_version,refreshed_at=NOW()
      WHERE ds_skip_metrics.snapshot_version IS NULL OR ds_skip_metrics.snapshot_version < EXCLUDED.snapshot_version`,
      [job.service_date, job.session, dorm, scheduled, row.skipped_count, scheduled ? row.skipped_count / scheduled : null, job.snapshot_version]);
  }
}

export async function refreshNextSnapshot(db) {
  return inTransaction(db, async client => {
    const { rows: [job] } = await client.query(`SELECT j.*,j.service_date::text AS service_date FROM ds_analytics_refresh_jobs j
      WHERE status IN ('QUEUED','RETRY_WAIT') AND next_attempt_at<=NOW()
      ORDER BY next_attempt_at,j.service_date,session,snapshot_version LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!job) return false;
    await client.query('SAVEPOINT snapshot_work');
    try {
      await publishSnapshot(client, job);
      await client.query(`UPDATE ds_analytics_refresh_jobs SET status='SUCCEEDED',attempts=attempts+1,finished_at=NOW(),error_code=NULL WHERE id=$1`, [job.id]);
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT snapshot_work');
      await client.query(`UPDATE ds_analytics_refresh_jobs SET status='RETRY_WAIT',attempts=attempts+1,next_attempt_at=NOW()+INTERVAL '30 minutes',error_code=$2 WHERE id=$1`, [job.id, error.message === 'SESSION_INCOMPLETE' ? 'SESSION_INCOMPLETE' : 'SNAPSHOT_FAILED']);
    }
    return true;
  });
}
