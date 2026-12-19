import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { buildSkipSummary, createAdminAnalyticsRouter } from '../src/routes/admin-analytics.js';
import { createAdminStreamRouter } from '../src/routes/admin-stream.js';
import { createSseHub } from '../src/services/sse.js';

const allowAdmin = (_req, _res, next) => next();

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function fakeEmitter() {
  const listeners = new Map();
  return {
    on(event, handler) {
      const handlers = listeners.get(event) ?? [];
      handlers.push(handler);
      listeners.set(event, handlers);
    },
    emit(event) {
      for (const handler of [...(listeners.get(event) ?? [])]) handler();
    },
  };
}

function fakeRequest() {
  return fakeEmitter();
}

function fakeResponse() {
  return Object.assign(fakeEmitter(), {
    headers: {},
    chunks: [],
    writableEnded: false,
    destroyed: false,
    flushed: false,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    flushHeaders() {
      this.flushed = true;
    },
    write(chunk) {
      if (this.writableEnded || this.destroyed) return false;
      this.chunks.push(chunk);
      return true;
    },
    end() {
      if (this.writableEnded) return;
      this.writableEnded = true;
      this.emit('close');
    },
  });
}

async function readUntil(reader, expected) {
  let text = '';
  while (!text.includes(expected)) {
    const { value, done } = await reader.read();
    if (done) break;
    text += Buffer.from(value).toString('utf8');
  }
  return text;
}

test('forecast route selects one edition and preserves missing session values', async (t) => {
  const queries=[];
  const id='00000000-0000-4000-8000-000000000001';
  const db={query:async(sql,params)=>{queries.push({sql,params});return {rows:sql.includes('FROM ds_forecast_editions')?[{id,cycle_start:'2026-12-21',cycle_end:'2027-01-03',expected_slots:84,published_slots:81,evaluation_revisions:0}]:[{forecast_date:'2026-12-21',session:'afternoon',predicted_portions:17}]};}};
  const app=express();app.use('/api/v1/admin',createAdminAnalyticsRouter({db,guards:{requireAdmin:allowAdmin}}));const url=await listen(t,app);
  const response=await fetch(`${url}/api/v1/admin/analytics/forecast?week=1`);assert.equal(response.status,200);const data=await response.json();
  assert.equal(data.edition.id,id);assert.equal(data.rows.length,7);assert.deepEqual(data.rows[0],{forecast_date:'2026-12-21',morning:null,afternoon:17});
  assert.deepEqual(queries[1].params,[id,'2026-12-21','2026-12-27']);
  assert.equal((await fetch(`${url}/api/v1/admin/analytics/forecast?week=3`)).status,400);
});

test('skip summary uses weighted counts and excludes incomplete dates and zero denominators', () => {
  const rows=[];
  for(const [day,scheduled,skipped] of [['2026-12-21',2,1],['2026-12-22',98,9],['2026-12-23',100,100]])for(const session of ['morning','afternoon'])for(const dorm_cluster of ['Asrama IPB','Asrama Cifor','Kost']){
    if(day==='2026-12-23'&&session==='afternoon')continue;
    rows.push({metric_date:day,session,dorm_cluster,scheduled_count:session==='morning'&&dorm_cluster==='Kost'?scheduled:0,skipped_count:session==='morning'&&dorm_cluster==='Kost'?skipped:0});
  }
  const result=buildSkipSummary(rows,['2026-12-21','2026-12-22','2026-12-23'],'Kost','morning');
  assert.deepEqual(result.totals,{scheduled_count:100,skipped_count:10,skip_rate:0.1});assert.equal(result.coverage.complete_days,2);assert.equal(result.trend[2].skip_rate,null);assert.equal(result.recommendation_eligible,false);
  assert.equal(buildSkipSummary(rows,['2026-12-21'],'all','afternoon').totals.skip_rate,null);
});

test('analytics routes reject requests before the admin guard calls next', async (t) => {
  let queried = false;
  const db = { query: async () => { queried = true; return { rows: [] }; } };
  const guards = {
    requireAdmin: (_req, res) => res.status(401).json({
      error: { code: 'UNAUTHENTICATED', message: 'Login diperlukan.', details: {} },
    }),
  };
  const app = express();
  app.use('/api/v1/admin', createAdminAnalyticsRouter({ db, guards }));
  const url = await listen(t, app);

  for (const path of ['/forecast', '/skips']) {
    const response = await fetch(`${url}/api/v1/admin/analytics${path}`);
    assert.equal(response.status, 401);
  }
  assert.equal(queried, false);
});

test('SSE hub sets headers, publishes to all clients, sends keepalive, and cleans up', (t) => {
  const intervals = [];
  t.mock.method(globalThis, 'setInterval', (handler, delay) => {
    intervals.push({ handler, delay });
    return { unref() {} };
  });
  t.mock.method(globalThis, 'clearInterval', () => {});

  const hub = createSseHub();
  const req1 = fakeRequest();
  const res1 = fakeResponse();
  hub.handler(req1, res1);

  assert.equal(res1.headers['Content-Type'], 'text/event-stream');
  assert.match(res1.headers['Cache-Control'], /no-cache/);
  assert.equal(res1.headers.Connection, 'keep-alive');
  assert.equal(res1.headers['X-Accel-Buffering'], 'no');
  assert.equal(res1.flushed, true);
  assert.equal(res1.chunks[0], ': connected\n\n');
  assert.equal(hub.clientCount(), 1);

  const req2 = fakeRequest();
  const res2 = fakeResponse();
  hub.handler(req2, res2);
  assert.equal(hub.clientCount(), 2);
  assert.equal(intervals.length, 2);
  for (const interval of intervals) {
    assert.equal(interval.delay, 25000);
    interval.handler();
  }
  assert.equal(res1.chunks.at(-1), ': keepalive\n\n');
  assert.equal(res2.chunks.at(-1), ': keepalive\n\n');

  hub.publish('hitl.updated', { id: 'draft-1', ts: '2026-12-19T09:22:00+07:00' });
  const frame = 'event: hitl.updated\ndata: {"id":"draft-1","ts":"2026-12-19T09:22:00+07:00"}\n\n';
  assert.equal(res1.chunks.at(-1), frame);
  assert.equal(res2.chunks.at(-1), frame);

  req1.emit('close');
  assert.equal(hub.clientCount(), 1);
  const res1Count = res1.chunks.length;
  hub.publish('manifest.updated', { id: 'manifest-1' });
  assert.equal(res1.chunks.length, res1Count);
  assert.equal(res2.chunks.at(-1), 'event: manifest.updated\ndata: {"id":"manifest-1"}\n\n');

  res2.destroyed = true;
  hub.publish('wa.status', { id: 'wa-1' });
  assert.equal(hub.clientCount(), 0);

  const req3 = fakeRequest();
  const res3 = fakeResponse();
  hub.handler(req3, res3);
  assert.equal(hub.clientCount(), 1);
  hub.close();
  assert.equal(hub.clientCount(), 0);
  assert.equal(res3.writableEnded, true);
  const res3Count = res3.chunks.length;
  hub.publish('wa.status', { id: 'wa-2' });
  assert.equal(res3.chunks.length, res3Count);
});

test('admin stream route requires admin guard and sends SSE events until client closes', async (t) => {
  const hub = createSseHub();
  const guards = {
    requireAdmin(req, res, next) {
      if (req.headers['x-test-admin'] !== 'yes') {
        res.status(401).json({
          error: { code: 'UNAUTHENTICATED', message: 'Login diperlukan.', details: {} },
        });
        return;
      }
      next();
    },
  };
  const app = express();
  app.use('/api/v1/admin', createAdminStreamRouter({ guards, sse: hub }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    hub.close();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  });
  const url = `http://127.0.0.1:${server.address().port}`;

  const denied = await fetch(`${url}/api/v1/admin/stream`);
  assert.equal(denied.status, 401);
  assert.equal(hub.clientCount(), 0);

  const response = await fetch(`${url}/api/v1/admin/stream`, {
    headers: { 'x-test-admin': 'yes' },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/event-stream');
  const reader = response.body.getReader();

  assert.equal(await readUntil(reader, ': connected\n\n'), ': connected\n\n');
  assert.equal(hub.clientCount(), 1);

  hub.publish('wa.status', { id: 'wa-1', ts: '2026-12-19T09:22:00+07:00' });
  const received = await readUntil(reader, 'event: wa.status\n');
  assert.equal(received, 'event: wa.status\ndata: {"id":"wa-1","ts":"2026-12-19T09:22:00+07:00"}\n\n');

  await reader.cancel();
  const deadline = Date.now() + 2000;
  while (hub.clientCount() !== 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(hub.clientCount(), 0);
});
