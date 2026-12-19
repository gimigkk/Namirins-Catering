import { Router } from 'express';
import { CLUSTERS, SESSIONS, enqueueSnapshotRevision } from '../services/analytics-snapshots.js';
import { enqueueManualForecast, evaluateForecast, currentCycle, operationalHistoryDays, isDate, shiftDate } from '../services/analytics-forecast.js';
import { todayWib } from '../services/wib.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function failure(status, code, message) { return Object.assign(new Error(message),{status,code,details:{}}); }
function bad(message) { return failure(400,'INVALID_ANALYTICS_INPUT',message); }
const DAY = 86400000;
function dateRange(from,to) {
  const count = Math.round((Date.parse(to)-Date.parse(from))/DAY)+1;
  return Array.from({length:Math.max(0,count)},(_,i)=>shiftDate(from,i));
}
const dateString = date => date instanceof Date ? date.toISOString().slice(0,10) : date;
const DATES = `cycle_start::text AS cycle_start,cycle_end::text AS cycle_end,origin::text AS origin,training_start::text AS training_start,training_end::text AS training_end`;
function counts(rows) {
  const scheduled_count = rows.reduce((n,row)=>n+Number(row.scheduled_count),0);
  const skipped_count = rows.reduce((n,row)=>n+Number(row.skipped_count),0);
  return {scheduled_count,skipped_count,skip_rate:scheduled_count?skipped_count/scheduled_count:null};
}
export function buildSkipSummary(rows, dates, dorm, session) {
  const byDate = new Map();
  for (const row of rows) {
    const iso = toIsoDate(row.forecast_date ?? row.date);
    if (!iso) continue;
    if (row.model_name) models.add(row.model_name);
    if (!byDate.has(iso)) {
      byDate.set(iso, {
        iso,
        morning: 0,
        afternoon: 0,
        ciLow: null,
        ciHigh: null,
        ciLowComplete: true,
        ciHighComplete: true,
        models: new Set(),
      });
    }
    const day = byDate.get(iso);
    if (row.model_name) day.models.add(row.model_name);
    const portions = Number(row.predicted_portions) || 0;
    if (row.session === 'morning') day.morning += portions;
    else if (row.session === 'afternoon') day.afternoon += portions;
    if (row.ci_lower == null) day.ciLowComplete = false;
    else day.ciLow = (day.ciLow ?? 0) + Number(row.ci_lower);
    if (row.ci_upper == null) day.ciHighComplete = false;
    else day.ciHigh = (day.ciHigh ?? 0) + Number(row.ci_upper);
  }

  const ordered = [...byDate.values()].sort((a, b) => a.iso.localeCompare(b.iso));
  const forecastRows = ordered.map((day) => {
    const parts = parseIsoDate(day.iso);
    return {
      date: `${parts.day} ${MONTH_NAMES[parts.month - 1]}`,
      day: DAY_NAMES[parts.weekday],
      forecast_date: day.iso,
      morning: day.morning,
      afternoon: day.afternoon,
      total: day.morning + day.afternoon,
      ci_low: day.ciLowComplete ? day.ciLow : null,
      ci_high: day.ciHighComplete ? day.ciHigh : null,
      model_name: day.models.size ? [...day.models].join(', ') : null,
    };
  });

  return {
    rows: forecastRows,
    date_range: ordered.length
      ? formatDateRange(ordered[0].iso, ordered[ordered.length - 1].iso)
      : null,
    model_name: models.size ? [...models].join(', ') : null,
    synthetic: true,
    is_synthetic: true,
  };
}

function buildSkips(rows) {
  const byDorm = new Map();
  let minDate = null;
  let maxDate = null;
  let synthetic = true;
  for (const row of rows) {
    const dorm = row.dorm_cluster ?? row.dorm ?? 'ALL';
    if (!byDorm.has(dorm)) {
      byDorm.set(dorm, {
        morning: { scheduled: 0, skipped: 0 },
        afternoon: { scheduled: 0, skipped: 0 },
      });
    }
    const bucket = byDorm.get(dorm);
    if (row.session === 'morning' || row.session === 'afternoon') {
      bucket[row.session].scheduled += Number(row.scheduled_count) || 0;
      bucket[row.session].skipped += Number(row.skipped_count) || 0;
    }
    if (row.is_synthetic === false) synthetic = false;
    const iso = toIsoDate(row.metric_date ?? row.date);
    if (iso) {
      if (!minDate || iso < minDate) minDate = iso;
      if (!maxDate || iso > maxDate) maxDate = iso;
    }
  }

  const skipRows = [...byDorm.entries()].map(([dorm, bucket]) => ({
    dorm,
    morning_skip_pct: skipPercent(bucket.morning.skipped, bucket.morning.scheduled),
    afternoon_skip_pct: skipPercent(bucket.afternoon.skipped, bucket.afternoon.scheduled),
  }));

  return {
    rows: skipRows,
    period: minDate && maxDate ? formatDateRange(minDate, maxDate) : null,
    synthetic,
    is_synthetic: synthetic,
  };
}

export function createAdminAnalyticsRouter({ db, guards }) {
  const router=Router(); router.use(guards.requireAdmin);
  router.get('/analytics/forecast',async(req,res)=>{
    const {edition_id,week='all'}=req.query;
    if ((edition_id!==undefined&&!UUID.test(String(edition_id)))||!['all','1','2'].includes(week)) throw bad('Edisi atau minggu tidak valid.');
    const {rows:[edition]}=await db.query(`SELECT e.*,${DATES},(SELECT COUNT(*)::int FROM ds_forecast_evaluations v WHERE v.edition_id=e.id) AS evaluation_revisions FROM ds_forecast_editions e
      WHERE ($1::uuid IS NULL OR e.id=$1) ORDER BY published_at DESC,id DESC LIMIT 1`,[edition_id??null]);
    if(!edition){if(edition_id)throw failure(404,'EDITION_NOT_FOUND','Edisi tidak ditemukan.');return res.json({edition:null,state:'empty',predictions:[],rows:[]});}
    const start=week==='2'?shiftDate(edition.cycle_start,7):edition.cycle_start;
    const end=week==='1'&&shiftDate(start,6)<edition.cycle_end?shiftDate(start,6):edition.cycle_end;
    const {rows:predictions}=await db.query(`SELECT forecast_date::text AS forecast_date,session,dorm_cluster,predicted_portions,ci_lower,ci_upper FROM ds_demand_forecasts WHERE edition_id=$1 AND forecast_date BETWEEN $2 AND $3 ORDER BY forecast_date,session,dorm_cluster`,[edition.id,start,end]);
    const rows=dateRange(start,end).map(forecast_date=>{
      const row={forecast_date};for(const session of SESSIONS){const points=predictions.filter(p=>p.forecast_date===forecast_date&&p.session===session);row[session]=points.length?points.reduce((n,p)=>n+p.predicted_portions,0):null;}return row;
    });
    res.json({edition:{...edition,coverage:{expected_slots:edition.expected_slots,published_slots:edition.published_slots},evaluation_status:edition.evaluation_revisions?'ready':'pending'},state:edition.cycle_end<todayWib()?'stale':'ready',predictions,rows});
  });
  router.get('/analytics/forecast/editions',async(_req,res)=>{
    const {rows}=await db.query(`SELECT e.*,${DATES},EXISTS(SELECT 1 FROM ds_forecast_evaluations v WHERE v.edition_id=e.id) AS evaluated FROM ds_forecast_editions e ORDER BY published_at DESC,id DESC LIMIT 6`);res.json({editions:rows});
  });
  router.get('/analytics/forecast/jobs/latest',async(_req,res)=>{
    const {rows:[job]}=await db.query(`SELECT j.*,cycle_start::text AS cycle_start,cycle_end::text AS cycle_end,origin::text AS origin FROM ds_forecast_jobs j WHERE trigger!='seed' ORDER BY created_at DESC,id DESC LIMIT 1`);const now=new Date(),cycle=currentCycle(now);const next=cycle?(now<cycle.scheduledAt?cycle.scheduledAt:new Date(`${shiftDate(cycle.start,14)}T02:00:00+07:00`)):new Date('2026-12-21T02:00:00+07:00');res.json({job:job??null,next_automatic_at:next.toISOString(),operational_history_days:await operationalHistoryDays(db)});
  });
  router.post('/analytics/forecast/jobs',async(req,res)=>{
    const key=req.body?.request_key;
    if (req.body?.confirmed!==true||typeof key!=='string'||!UUID.test(key)) throw bad('Konfirmasi dan request key diperlukan.');
    const job=await enqueueManualForecast(db,key);res.status(202).json({job});
  });
  router.get('/analytics/forecast/editions/:editionId/evaluation',async(req,res)=>{
    const id=req.params.editionId;if(!UUID.test(id))throw bad('ID edisi tidak valid.');
    const {rows:[edition]}=await db.query('SELECT id FROM ds_forecast_editions WHERE id=$1',[id]);if(!edition)throw failure(404,'EDITION_NOT_FOUND','Edisi tidak ditemukan.');
    const {rows:[evaluation]}=await db.query('SELECT revision_no,frozen_at,metrics,revision_reason FROM ds_forecast_evaluations WHERE edition_id=$1 ORDER BY revision_no DESC LIMIT 1',[id]);
    if(evaluation)return res.json({status:'ready',evaluation});
    const {rows:[coverage]}=await db.query(`SELECT count(*)::int AS expected_count,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM ds_actual_snapshots a WHERE a.service_date=p.forecast_date AND a.session=p.session AND a.dorm_cluster=p.dorm_cluster))::int AS available_count FROM ds_demand_forecasts p WHERE edition_id=$1`,[id]);res.json({status:'pending',...coverage});
  });
  router.post('/analytics/forecast/editions/:editionId/evaluation/revisions',async(req,res)=>{
    const id=req.params.editionId,reason=req.body?.reason;
    if(!UUID.test(id)||typeof reason!=='string'||!reason.trim()||reason.length>500)throw bad('ID edisi dan alasan revisi diperlukan.');
    const metrics=await evaluateForecast(db,id,{reason:reason.trim(),actor:req.user.id});if(metrics.status!=='ready')throw failure(409,'EVALUATION_PENDING','Data aktual belum lengkap.');res.status(201).json({metrics});
  });
  router.get('/analytics/skips',async(req,res)=>{
    const {source:requested,dorm_cluster:dorm='all',session='all',days,from,to}=req.query;
    if((requested!==undefined&&!['operational','synthetic'].includes(requested))||!['all',...CLUSTERS].includes(dorm)||!['all',...SESSIONS].includes(session))throw bad('Filter analytics tidak valid.');
    if((days!==undefined&&!['7','14','30'].includes(days))||((from!==undefined||to!==undefined)&&(!isDate(from)||!isDate(to)||from>to||days!==undefined)))throw bad('Rentang tanggal tidak valid.');
    if(from&&Date.parse(to)-Date.parse(from)>DAY*3660)throw bad('Rentang terlalu panjang.');
    const {rows:[available]}=await db.query("SELECT EXISTS(SELECT 1 FROM ds_actual_snapshots) AS operational");const source=requested??(available.operational?'operational':'synthetic');
    const {rows:[bounds]}=await db.query(`SELECT MIN(metric_date)::text AS first,MAX(metric_date)::text AS last,MAX(refreshed_at) AS last_refreshed_at FROM ds_skip_metrics WHERE source=$1 AND (source='synthetic' OR snapshot_version IS NOT NULL)`,[source]);
    let rangeEnd=to,rangeStart=from;
    if(!rangeEnd){
      if(source==='operational'){
        const today=todayWib();const {rows:[complete]}=await db.query("SELECT count(*)::int AS n FROM ds_skip_metrics WHERE source='operational' AND snapshot_version IS NOT NULL AND metric_date=$1",[today]);rangeEnd=complete.n===6?today:shiftDate(today,-1);rangeStart=shiftDate(rangeEnd,-(Number(days??7)-1));
        // Exclude dates before the first operational recording, without hiding the requested range.
      }else{rangeEnd=bounds.last;rangeStart=days&&rangeEnd?shiftDate(rangeEnd,-(Number(days)-1)):bounds.first;}
    }
    const requested_period={from:rangeStart??null,to:rangeEnd??null};
    let effectiveStart=rangeStart;
    if(source==='operational'&&!from){const {rows:[record]}=await db.query("SELECT value#>>'{}' AS start FROM app_config WHERE key='ds_operational_start_date'");if(record?.start&&effectiveStart<record.start)effectiveStart=record.start;}
    const effective_period={from:effectiveStart&&rangeEnd&&effectiveStart<=rangeEnd?effectiveStart:null,to:effectiveStart&&rangeEnd&&effectiveStart<=rangeEnd?rangeEnd:null};
    const dates=effective_period.from?dateRange(effective_period.from,effective_period.to):[];
    const {rows}=dates.length?await db.query(`SELECT metric_date::text AS metric_date,session,dorm_cluster,scheduled_count,skipped_count FROM ds_skip_metrics WHERE source=$1 AND (source='synthetic' OR snapshot_version IS NOT NULL) AND metric_date BETWEEN $2 AND $3`,[source,effective_period.from,effective_period.to]):{rows:[]};
    const summary=buildSkipSummary(rows,dates,dorm,session);
    let refresh=null;
    if(source==='operational'){const {rows:[job]}=await db.query(`SELECT service_date::text AS service_date,session,status,attempts,next_attempt_at,error_code FROM ds_analytics_refresh_jobs WHERE status IN ('RETRY_WAIT','QUEUED','RUNNING') ORDER BY next_attempt_at LIMIT 1`);refresh=job??null;}
    const state=refresh?.status==='RETRY_WAIT'?'stale':summary.coverage.complete_days===0?(source==='operational'?'pending':'empty'):summary.coverage.missing_dates.length?'pending':'ready';
    res.json({source,state,requested_period,effective_period,filters:{dorm_cluster:dorm,session},last_refreshed_at:bounds.last_refreshed_at,refresh,...summary});
  });
  router.post('/analytics/skips/snapshots/:date/:session/revisions',async(req,res)=>{
    const {date,session}=req.params,{expected_version,reason}=req.body??{};
    if(!isDate(date)||!SESSIONS.includes(session)||!Number.isInteger(expected_version)||expected_version<1||typeof reason!=='string'||!reason.trim()||reason.length>500)throw bad('Revisi snapshot tidak valid.');
    const job=await enqueueSnapshotRevision(db,{date,session,expectedVersion:expected_version,reason:reason.trim(),actor:req.user.id});res.status(202).json({job});
  });
  return router;
}
