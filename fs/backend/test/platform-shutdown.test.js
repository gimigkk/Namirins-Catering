// The real server process: what a deploy, a crash of a dependency or a bad setting does to it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import {
  createDatabase, makeAdmin, makeDelivery, makePackage, makeSubscription, makeUser, startAe, within, addDays,
} from '../test-support/harness.js';
import { listenSafely } from '../test-support/serve.js';
import { todayWib } from '../src/services/wib.js';
import http from 'node:http';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const JWT_SECRET = 'shutdown-suite-jwt-secret-of-32-chars';
// Windows cannot deliver SIGTERM to a child, so there a message raises the same event inside it.
const RELAY = `data:text/javascript,${encodeURIComponent("process.on('message', (signal) => process.emit(signal)); process.channel?.unref();")}`;

async function freePort() {
  const server = await listenSafely(http.createServer());
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function launch(t, env) {
  const child = spawn(process.execPath, ['--import', RELAY, 'src/server.js'], {
    cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', JWT_SECRET, INTERNAL_API_KEY: 'k', AE_API_URL: 'http://127.0.0.1:9', ...env },
  });
  const server = { child, log: '', exit: once(child, 'close') };
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { server.log += text; });
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
  server.signal = (name) => (process.platform === 'win32' ? child.send(name) : child.kill(name));
  server.listening = async () => {
    while (!server.log.includes('listening')) {
      const [code] = await Promise.race([once(child.stdout, 'data'), server.exit.then((result) => [result])]);
      if (Array.isArray(code)) assert.fail(`fs-api exited with ${code[0]} before listening:\n${server.log}`);
    }
  };
  /** Exit code, required well before the 13 s after which the process gives up and Docker would kill it. */
  server.exited = async () => (await within(server.exit, `fs-api did not exit:\n${server.log}`, 8000))[0];
  return server;
}

test('a deploy finishes running requests and messages, closes live streams and exits cleanly', async (t) => {
  const { db, url, control, name } = await createDatabase(t);
  const [admin, customer, pack] = [await makeAdmin(db), await makeUser(db), await makePackage(db, { delivery_days: [1, 2, 3, 4, 5, 6, 7] })];
  const sub = await makeSubscription(db, { customer, pack, status: 'ACTIVE' });
  const meal = await makeDelivery(db, { sub, date: addDays(todayWib(), 2) });
  const { rows: [{ id: sending }] } = await db.query("INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind) VALUES ('6281', '6281@c.us', 'halo', 'ADMIN_MANUAL') RETURNING id");
  let release;
  const ae = await startAe(t, () => new Promise((resolve) => { release = () => resolve({ wamid: 'w-1', dry_run: false }); }));
  const port = await freePort();
  const server = launch(t, { DATABASE_URL: url, PORT: String(port), AE_API_URL: ae.url });
  await server.listening();
  // The outbox is now in the middle of sending. It polls every 5 s, and on a busy machine the first poll may time out.
  await ae.received(1, 15_000);
  await db.query("INSERT INTO outbox_messages (chat_key, wa_chat_id, body, kind) VALUES ('6282', '6282@c.us', 'antre', 'ADMIN_MANUAL')");

  const as = (user) => ({ Cookie: `namirims_session=${jwt.sign({}, JWT_SECRET, { subject: user.id, expiresIn: 60 })}` });
  const stream = await fetch(`http://127.0.0.1:${port}/api/v1/admin/stream`, { headers: as(admin) });
  assert.equal(stream.status, 200);
  const streamed = stream.text(); // settles only when the server ends the stream

  // Hold the customer's lock, so that the skip is certainly still running when the signal arrives.
  const holder = await db.connect();
  await holder.query('BEGIN');
  await holder.query("SELECT pg_advisory_xact_lock(hashtext('cust:' || $1::text))", [customer.id]);
  const skip = fetch(`http://127.0.0.1:${port}/api/v1/student/skips`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...as(customer) }, body: JSON.stringify({ delivery_id: meal.id }),
  });
  const blocked = async () => (await control.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [name])).rows[0].n;
  await within((async () => { while (!await blocked()) await new Promise((resolve) => setTimeout(resolve, 10)); })(), 'the skip never reached the customer lock');

  server.signal('SIGTERM');
  assert.match(await within(streamed, 'the live stream stayed open during shutdown'), /^: connected/);
  await holder.query('COMMIT');
  holder.release();
  assert.equal((await skip).status, 200, 'a request that was already running must be answered');
  release();
  assert.equal(await server.exited(), 0, server.log);

  const { rows } = await db.query('SELECT id, status, attempts FROM outbox_messages ORDER BY id');
  assert.deepEqual(rows.map(({ status, attempts }) => [status, attempts]), [['SENT', 1], ['PENDING', 0]], 'the message in flight is recorded, the next one waits for the new container');
  assert.equal(rows[0].id, sending);
  assert.equal(ae.requests.length, 1);
  assert.equal((await db.query('SELECT status FROM catering_deliveries WHERE id = $1', [meal.id])).rows[0].status, 'SKIPPED');
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/v1/health`), 'the port must be free for the next container');
});

test('a browser or proxy that keeps its connection open does not delay a deploy', async (t) => {
  const { db, url } = await createDatabase(t);
  const admin = await makeAdmin(db);
  let answer;
  const ae = await startAe(t, () => new Promise((resolve) => { answer = () => resolve({ status: 'WORKING' }); }));
  const port = await freePort();
  const server = launch(t, { DATABASE_URL: url, PORT: String(port), AE_API_URL: ae.url });
  await server.listening();
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  const headers = { Cookie: `namirims_session=${jwt.sign({}, JWT_SECRET, { subject: admin.id, expiresIn: 60 })}` };
  const answered = new Promise((resolve, reject) => {
    http.get({ port, host: '127.0.0.1', path: '/api/v1/admin/wa/status', agent, headers }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject);
  });
  await ae.received(1);
  server.signal('SIGTERM');
  answer();
  assert.equal(await answered, 200);
  const started = Date.now();
  assert.equal(await server.exited(), 0, server.log);
  assert.ok(Date.now() - started < 3000, `the idle connection held the server open for ${Date.now() - started} ms`);
});

test('without a database the server stays up, reports 503 and still stops cleanly on Ctrl+C', async (t) => {
  const [port, closed] = [await freePort(), await freePort()];
  const server = launch(t, { DATABASE_URL: `postgresql://nobody:hidden-password@127.0.0.1:${closed}/none`, PORT: String(port) });
  await server.listening();
  const health = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
  assert.equal(health.status, 503, 'a restart loop would make a database outage worse');
  server.signal('SIGINT');
  assert.equal(await server.exited(), 0, server.log);
  assert.doesNotMatch(server.log, /hidden-password/);
});

test('a server that cannot start exits with an error that names the cause and no secret', async (t) => {
  const port = await freePort();
  // Same address as fs-api: Windows lets 0.0.0.0 and 127.0.0.1 share a port.
  const occupied = http.createServer().listen(port, '0.0.0.0');
  await once(occupied, 'listening');
  t.after(() => occupied.close());
  const url = 'postgresql://u:hidden-password@127.0.0.1:9/none';
  for (const [env, message] of [
    [{ DATABASE_URL: url, PORT: String(port) }, new RegExp(`could not listen on :${port}`)],
    [{ DATABASE_URL: url, PORT: '4000', JWT_SECRET: 'hidden-password' }, /could not start/],
    [{ DATABASE_URL: url, PORT: '4000', DEV_OTP_BYPASS: 'true' }, /could not start/],
  ]) {
    const server = launch(t, env);
    const [code] = await within(server.exit, `fs-api kept running without a usable setup:\n${server.log}`, 30_000);
    assert.equal(code, 1, `${Object.keys(env)}: ${server.log}`);
    assert.match(server.log, message);
    assert.doesNotMatch(server.log, /hidden-password/);
  }
});
