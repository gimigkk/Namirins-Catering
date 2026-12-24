// Load, fan-out and soak checks against the full local stack, with limits that fail the run.
// Usage: node tests/load/run.mjs [surge|sse|webhooks ...]   LOAD_SECONDS scales the soak phases (default 20; use 120 or more for a release).
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { startStack, completion, waitFor } from '../integration/stack.mjs';

const SECONDS = Number(process.env.LOAD_SECONDS ?? 20);
const MEMORY_LIMIT_MB = { 'fs-api': 1024, 'ae-api': 512, caddy: 128 }; // docker-compose.yml mem_limit
const stack = await startStack({ directDatabase: true });
// Never block this process: it is also every simulated phone.
const output = async (command, args) => (await promisify(execFile)(command, args, { encoding: 'utf8', windowsHide: true })).stdout;
const failures = [];
const report = [];

function limit(name, value, max, unit = '') {
  const ok = value <= max;
  report.push({ check: name, result: `${value}${unit}`, limit: `${max}${unit}`, ok });
  if (!ok) failures.push(`${name}: ${value}${unit} exceeds ${max}${unit}`);
}
/** Resident memory of a service, including the interpreter that a virtualenv launcher starts on Windows. */
async function memoryMb(name) {
  const pid = stack.pid(name);
  if (process.platform === 'win32') {
    const script = `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid} or ParentProcessId=${pid}' | Measure-Object WorkingSetSize -Sum).Sum`;
    return Math.round(Number(await output('powershell.exe', ['-NoProfile', '-Command', script])) / 1048576);
  }
  return Math.round(Number(await output('ps', ['-o', 'rss=', '-p', String(pid)])) / 1024);
}
/** Established TCP connections to fs-api, polled until the closed tabs are gone or 10 s have passed. */
async function openSockets() {
  const port = new URL(stack.fsUrl).port;
  const count = async () => (await output('netstat', ['-an'])).split('\n').filter((line) => /ESTAB/.test(line) && new RegExp(`127\\.0\\.0\\.1[:.]${port}\\s+127`).test(line)).length;
  return waitFor('sockets to close', async () => { const open = await count(); return open <= 15 && { open }; }, { timeout: 10_000, interval: 500 }).then((value) => value.open, () => count());
}
const percentile = (sorted, p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] * 10) / 10;

/** Closed-loop workers: each virtual user waits for its answer before sending the next request. */
async function drive(name, users, iterations, step, { p95, errorRate = 0.001 }) {
  const latencies = [];
  const statuses = {};
  let errors = 0;
  const started = performance.now();
  await Promise.all(Array.from({ length: users }, async (_, user) => {
    for (let i = 0; i < iterations; i += 1) {
      for await (const [expected, send] of step(user, i)) {
        const sentAt = performance.now();
        const status = await send().then((response) => response.status, () => 0);
        latencies.push(performance.now() - sentAt);
        statuses[status] = (statuses[status] ?? 0) + 1;
        if (![expected].flat().includes(status)) errors += 1;
      }
    }
  }));
  const seconds = (performance.now() - started) / 1000;
  latencies.sort((a, b) => a - b);
  console.log(`${name}: ${latencies.length} requests, ${Math.round(latencies.length / seconds)}/s, p50 ${percentile(latencies, 0.5)} ms, p95 ${percentile(latencies, 0.95)} ms, p99 ${percentile(latencies, 0.99)} ms, statuses ${JSON.stringify(statuses)}`);
  limit(`${name} p95`, percentile(latencies, 0.95), p95, ' ms');
  limit(`${name} unexpected answers`, Math.round((errors / latencies.length) * 1e5) / 1e3, errorRate * 100, ' %');
}

const PHASES = {
  /** The minutes before 12:00 WIB: everyone opens the dashboard, skips a meal and some undo it. */
  async surge() {
    const users = [];
    for (let i = 0; i < 40; i += 1) users.push((await stack.student(`62817${String(i).padStart(8, '0')}`, [2, 3, 4, 5, 6].flatMap((day) => [[day, 'morning'], [day, 'afternoon']]))).user);
    await drive('anonymous pages', 10, 20, async function* anonymous() {
      yield [200, () => stack.api('GET', '/')];
      yield [200, () => stack.api('GET', '/api/v1/health')];
      yield [200, () => stack.api('GET', '/api/v1/packages')];
    }, { p95: 300 });
    await drive('cutoff surge', users.length, 5, async function* student(index) {
      const as = users[index];
      const page = await stack.api('GET', '/api/v1/student/dashboard', { as });
      const meal = page.json.deliveries.find((delivery) => delivery.status === 'SCHEDULED');
      yield [200, () => stack.api('GET', '/api/v1/student/dashboard', { as })];
      yield [200, () => stack.api('POST', '/api/v1/student/skips', { as, body: { delivery_id: meal.id } })];
      yield [200, () => stack.api('DELETE', `/api/v1/student/skips/${meal.id}`, { as })];
    }, { p95: 300 });
    const { rows: [{ wrong }] } = await stack.db.query(`SELECT count(*)::int AS wrong FROM (SELECT customer_id FROM catering_deliveries WHERE status = 'SCHEDULED' GROUP BY 1 HAVING count(*) <> 10) t`);
    limit('students with a wrong meal count after the surge', wrong, 0);
  },

  /** Fifty admin tabs stay open while drafts keep arriving, then all disconnect. */
  async sse() {
    const admin = await stack.admin();
    const warm = await memoryMb('fs-api');
    const abort = new AbortController();
    const received = Array(50).fill(0);
    await Promise.all(received.map(async (_, index) => {
      const response = await fetch(`${stack.base}/api/v1/admin/stream`, { headers: { Cookie: stack.cookie(admin) }, signal: abort.signal });
      assert.equal(response.status, 200);
      (async () => { for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) received[index] += chunk.split('event: wa.status').length - 1; })().catch(() => {});
    }));
    const until = Date.now() + SECONDS * 1000;
    const samples = [];
    let published = 0;
    while (Date.now() < until) {
      const burst = await Promise.all(Array.from({ length: 10 }, () => stack.api('POST', '/internal/wa/status-event', { base: stack.fsUrl, headers: { 'X-Internal-Api-Key': 'integration-internal-key' }, body: { session: 'default', status: 'WORKING' } })));
      published += burst.filter((response) => response.status === 200).length;
      if (published % 200 === 0 || !samples.length) samples.push(await memoryMb('fs-api'));
    }
    await waitFor('every tab to receive every event', () => received.every((count) => count === published), { timeout: 5000 }).catch(() => {});
    limit('events missed by any of 50 tabs', published - Math.min(...received), 0);
    abort.abort();
    const half = samples.slice(Math.floor(samples.length / 2));
    limit('fs-api growth in the second half of the fan-out', Math.max(0, Math.max(...half) - half[0]), 60, ' MB');
    console.log(`SSE: ${published} events x 50 tabs, fs-api memory ${warm} -> ${samples.at(-1)} MB`);
    // Closed tabs must release their sockets: count what Caddy still holds open towards fs-api.
    limit('sockets still open 10 s after all tabs close', await openSockets(), 15);
  },

  /** A WhatsApp burst with every message delivered three times, over many chats. */
  async webhooks() {
    stack.llama.reply = () => completion({ a: 'RENEW_PACKAGE', k: 'hemat' });
    const before = await memoryMb('ae-api');
    const chats = 40;
    const unique = new Set();
    const started = Date.now();
    let round = 0;
    let resent = 0;
    // WAHA sends again after a dropped connection (WHATSAPP_HOOK_RETRIES_ATTEMPTS=8), for example when a keep-alive just expired.
    const deliver = async (message, attempt = 1) => {
      try { return await stack.webhook(message); } catch (error) { if (attempt === 8) throw error; resent += 1; return deliver(message, attempt + 1); }
    };
    const samples = [];
    while (Date.now() - started < SECONDS * 1000 || round < 3) {
      const messages = Array.from({ length: chats }, (_, chat) => stack.message(`62818${String(chat).padStart(8, '0')}`, `pesan ${round}`));
      for (const message of messages) unique.add(message.id);
      const answers = await Promise.all(messages.flatMap((message) => [message, message, message]).map((message) => deliver(message)));
      const bad = answers.filter((answer) => answer.status !== 200).length;
      if (bad) failures.push(`webhooks: ${bad} of ${answers.length} rejected in round ${round}`);
      round += 1;
      samples.push(await memoryMb('ae-api'));
    }
    const stored = async () => (await stack.db.query("SELECT count(*)::int AS n FROM chat_messages WHERE chat_key LIKE '62818%'")).rows[0].n;
    limit('WhatsApp messages lost', unique.size - await stored(), 0);
    await waitFor('a current draft for every chat', async () => (await stack.db.query(`SELECT count(*)::int AS n FROM hitl_drafts d WHERE chat_key LIKE '62818%'
      AND last_turn_id = (SELECT max(id) FROM chat_messages m WHERE m.chat_key = d.chat_key)`)).rows[0].n === chats, { timeout: 30_000 });
    const { rows: [{ n }] } = await stack.db.query("SELECT count(*)::int AS n FROM ai_decision_logs WHERE chat_key LIKE '62818%'");
    limit('model calls per message round and chat', Math.round((n / (round * chats)) * 100) / 100, 1);
    limit('ae-api growth in the second half of the soak', Math.max(0, samples.at(-1) - samples[Math.floor(samples.length / 2)]), 40, ' MB');
    console.log(`webhooks: ${unique.size} messages x 3 in ${round} rounds, ${resent} sent again after a dropped connection, ${n} model calls, ae-api memory ${before} -> ${samples.at(-1)} MB`);
  },
};

try {
  const selected = process.argv.slice(2);
  for (const name of selected.length ? selected : Object.keys(PHASES)) await PHASES[name]();
  for (const [name, max] of Object.entries(MEMORY_LIMIT_MB)) limit(`${name} memory (container limit)`, await memoryMb(name), Math.round(max * 0.8), ' MB');
} finally {
  await stack.close();
}
console.table(report);
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
