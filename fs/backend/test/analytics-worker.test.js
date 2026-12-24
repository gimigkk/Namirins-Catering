// The forecast child process and the loops around it. `start` replaces python with a small script, never the real model.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { runDs } from '../src/services/analytics-forecast.js';
import { startAnalyticsWorkers } from '../src/services/analytics-workers.js';
import { within } from '../test-support/harness.js';

let last;
const script = (source) => ({ start: (bin, args, options) => {
  last = { bin, args, options, child: spawn(process.execPath, ['-e', source], { ...options, env: { ...options.env, SystemRoot: process.env.SystemRoot } }) };
  return last.child;
} });

test('the model gets its input on stdin, its answer is parsed, and no secret reaches it', async () => {
  const echo = "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>console.log(JSON.stringify({got:JSON.parse(s),env:Object.keys(process.env)})))";
  const result = await runDs('issue', { job_id: 'ä-1' }, script(echo));
  assert.deepEqual(result.got, { job_id: 'ä-1' });
  assert.deepEqual(last.args, ['-m', 'ds.forecasting.runner', 'issue']);
  assert.deepEqual(Object.keys(last.options.env).sort(), ['HOME', 'MPLCONFIGDIR', 'PATH'], 'DATABASE_URL and keys must not be inherited');
  assert.ok(!result.env.some((name) => /DATABASE|SECRET|KEY/.test(name)));
});

test('every way the model can fail becomes one known error', async () => {
  for (const [source, expected] of [
    ['process.exit(3)', 'DS_EXECUTION_FAILED'],
    ["process.kill(process.pid,'SIGKILL')", 'DS_EXECUTION_FAILED'],
    ["console.log('{not json')", 'DS_INVALID_OUTPUT'],
    ['', 'DS_INVALID_OUTPUT'],
    ["process.stdout.write('x'.repeat(2*1024*1024+1),()=>setInterval(()=>{},1000))", 'DS_OUTPUT_LIMIT'],
  ]) await assert.rejects(within(runDs('issue', {}, script(source)), `runDs never settled for ${source}`), { message: expected }, source);
  const missing = { start: (_bin, args, options) => spawn('no-such-python-binary', args, options) };
  await assert.rejects(runDs('issue', {}, missing), { message: 'DS_UNAVAILABLE' });
});

test('a model that hangs is killed after two minutes, or at once on shutdown', async (t) => {
  const hang = 'process.stdin.resume();setInterval(()=>{},1000)';
  const shutdown = new globalThis.AbortController();
  const stopped = runDs('issue', {}, { ...script(hang), signal: shutdown.signal });
  const { child } = last;
  const gone = new Promise((resolve) => { child.once('close', resolve); });
  shutdown.abort();
  await assert.rejects(within(stopped, 'the aborted run never settled'), { message: 'DS_UNAVAILABLE' });
  await within(gone, 'the model process outlived the server');

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), killed: [], kill(signal) { this.killed.push(signal); } });
  const timed = runDs('issue', {}, { start: () => fake });
  timed.catch(() => {});
  t.mock.timers.tick(119_999);
  assert.deepEqual(fake.killed, []);
  t.mock.timers.tick(1);
  await assert.rejects(timed, { message: 'DS_TIMEOUT' });
  assert.deepEqual(fake.killed, ['SIGKILL']);
});

test('the analytics loops survive a database outage, retry every 15 seconds and stop for good', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let attempts = 0;
  const logged = [];
  let wake = null;
  const failing = () => { attempts += 1; return Promise.reject(new Error('down')); };
  const workers = startAnalyticsWorkers({ query: failing, connect: failing }, { error: (message) => { logged.push(message); wake?.(); } });
  const bothFailed = async (count) => { while (logged.length < count) await within(new Promise((resolve) => { wake = resolve; }), 'a loop stopped retrying'); await new Promise(globalThis.setImmediate); };
  await bothFailed(2);
  t.mock.timers.tick(14_999);
  const before = attempts;
  t.mock.timers.tick(1);
  await bothFailed(4);
  assert.ok(attempts > before, 'nothing was retried');
  assert.deepEqual([...new Set(logged)], ['Analytics worker cycle failed.'], 'the log must not carry database details');
  await workers.stop();
  const stoppedAt = attempts;
  t.mock.timers.tick(60_000);
  await new Promise(globalThis.setImmediate);
  assert.equal(attempts, stoppedAt, 'a stopped worker kept querying');
});
