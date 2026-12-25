import { Router } from 'express';
import { CLUSTERS, SESSIONS, verifiedMetrics, enqueueSnapshotRevision } from '../services/analytics-snapshots.js';
import { enqueueManualForecast, evaluateForecast, currentCycle, operationalHistoryDays, shiftDate } from '../services/analytics-forecast.js';
import { isCalendarDate, todayWib } from '../services/wib.js';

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
    const day = dateString(row.metric_date);
    if (!byDate.has(day)) byDate.set(day,[]);
    byDate.get(day).push(row);
  }
  const complete = dates.filter(day=>new Set((byDate.get(day)??[]).filter(r=>CLUSTERS.includes(r.dorm_cluster)&&SESSIONS.includes(r.session)).map(r=>`${r.session}|${r.dorm_cluster}`)).size===6);
  const completeSet = new Set(complete);
  const selected = day => (byDate.get(day)??[]).filter(r=>(dorm==='all'||r.dorm_cluster===dorm)&&(session==='all'||r.session===session));
  const eligible = complete.flatMap(selected);
  const trend = dates.map(metric_date=>({metric_date,complete:completeSet.has(metric_date),...(completeSet.has(metric_date)?counts(selected(metric_date)):{scheduled_count:null,skipped_count:null,skip_rate:null})}));
  const breakdown = [];
  for (const cluster of CLUSTERS.filter(c=>dorm==='all'||c===dorm)) for (const meal of SESSIONS.filter(s=>session==='all'||s===session)) {
    breakdown.push({dorm_cluster:cluster,session:meal,...counts(eligible.filter(r=>r.dorm_cluster===cluster&&r.session===meal))});
  }
  return {coverage:{complete_days:complete.length,expected_days:dates.length,missing_dates:dates.filter(d=>!completeSet.has(d))},totals:counts(eligible),trend,breakdown,
    recommendation_eligible:complete.length>=7&&breakdown.filter(r=>r.scheduled_count>0).length>=2};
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
    const {rows:[coverage]}=await db.query(`SELECT count(*)::int AS expected_count,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM ${verifiedMetrics} WHERE source='operational' AND verified.metric_date=p.forecast_date AND verified.session=p.session AND verified.dorm_cluster=p.dorm_cluster))::int AS available_count FROM ds_demand_forecasts p WHERE edition_id=$1`,[id]);res.json({status:'pending',...coverage});
  });
  router.post('/analytics/forecast/editions/:editionId/evaluation/revisions',async(req,res)=>{
    const id=req.params.editionId,reason=req.body?.reason;
    if(!UUID.test(id)||typeof reason!=='string'||!reason.trim()||reason.length>500)throw bad('ID edisi dan alasan revisi diperlukan.');
    const metrics=await evaluateForecast(db,id,{reason:reason.trim(),actor:req.user.id});if(metrics.status!=='ready')throw failure(409,'EVALUATION_PENDING','Data aktual belum lengkap.');res.status(201).json({metrics});
  });
  router.get('/analytics/skips',async(req,res)=>{
    const {source:requested,dorm_cluster:dorm='all',session='all',days,from,to}=req.query;
    if((requested!==undefined&&!['operational','synthetic'].includes(requested))||!['all',...CLUSTERS].includes(dorm)||!['all',...SESSIONS].includes(session))throw bad('Filter analytics tidak valid.');
    if((days!==undefined&&!['7','14','30'].includes(days))||((from!==undefined||to!==undefined)&&(!isCalendarDate(from)||!isCalendarDate(to)||from>to||days!==undefined)))throw bad('Rentang tanggal tidak valid.');
    if(from&&Date.parse(to)-Date.parse(from)>DAY*3660)throw bad('Rentang terlalu panjang.');
    const {rows:[available]}=await db.query(`SELECT EXISTS(SELECT 1 FROM ${verifiedMetrics} WHERE source='operational') AS operational`);const source=requested??(available.operational?'operational':'synthetic');
    const {rows:[bounds]}=await db.query(`SELECT MIN(metric_date)::text AS first,MAX(metric_date)::text AS last,MAX(refreshed_at) AS last_refreshed_at FROM ${verifiedMetrics} WHERE source=$1 AND (source='synthetic' OR snapshot_version IS NOT NULL)`,[source]);
    let rangeEnd=to,rangeStart=from;
    if(!rangeEnd){
      if(source==='operational'){
        const today=todayWib();const {rows:[complete]}=await db.query(`SELECT count(*)::int AS n FROM ${verifiedMetrics} WHERE source='operational' AND snapshot_version IS NOT NULL AND metric_date=$1`,[today]);rangeEnd=complete.n===6?today:shiftDate(today,-1);rangeStart=shiftDate(rangeEnd,-(Number(days??7)-1));
        // Exclude dates before the first operational recording, without hiding the requested range.
      }else{rangeEnd=bounds.last;rangeStart=days&&rangeEnd?shiftDate(rangeEnd,-(Number(days)-1)):bounds.first;}
    }
    const requested_period={from:rangeStart??null,to:rangeEnd??null};
    let effectiveStart=rangeStart;
    if(source==='operational'&&!from){const {rows:[record]}=await db.query("SELECT value#>>'{}' AS start FROM app_config WHERE key='ds_operational_start_date'");if(record?.start&&effectiveStart<record.start)effectiveStart=record.start;}
    const effective_period={from:effectiveStart&&rangeEnd&&effectiveStart<=rangeEnd?effectiveStart:null,to:effectiveStart&&rangeEnd&&effectiveStart<=rangeEnd?rangeEnd:null};
    const dates=effective_period.from?dateRange(effective_period.from,effective_period.to):[];
    const {rows}=dates.length?await db.query(`SELECT metric_date::text AS metric_date,session,dorm_cluster,scheduled_count,skipped_count FROM ${verifiedMetrics} WHERE source=$1 AND (source='synthetic' OR snapshot_version IS NOT NULL) AND metric_date BETWEEN $2 AND $3`,[source,effective_period.from,effective_period.to]):{rows:[]};
    const summary=buildSkipSummary(rows,dates,dorm,session);
    let refresh=null;
    if(source==='operational'){const {rows:[job]}=await db.query(`SELECT service_date::text AS service_date,session,status,attempts,next_attempt_at,error_code FROM ds_analytics_refresh_jobs WHERE status IN ('RETRY_WAIT','QUEUED','RUNNING') ORDER BY next_attempt_at LIMIT 1`);refresh=job??null;}
    const state=refresh?.status==='RETRY_WAIT'?'stale':summary.coverage.complete_days===0?(source==='operational'?'pending':'empty'):summary.coverage.missing_dates.length?'pending':'ready';
    res.json({source,state,requested_period,effective_period,filters:{dorm_cluster:dorm,session},last_refreshed_at:bounds.last_refreshed_at,refresh,...summary});
  });
  router.post('/analytics/skips/snapshots/:date/:session/revisions',async(req,res)=>{
    const {date,session}=req.params,{expected_version,reason}=req.body??{};
    if(!isCalendarDate(date)||!SESSIONS.includes(session)||!Number.isInteger(expected_version)||expected_version<1||typeof reason!=='string'||!reason.trim()||reason.length>500)throw bad('Revisi snapshot tidak valid.');
    const job=await enqueueSnapshotRevision(db,{date,session,expectedVersion:expected_version,reason:reason.trim(),actor:req.user.id});res.status(202).json({job});
  });
  return router;
}
