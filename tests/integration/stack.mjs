// Full local stack: real PostgreSQL 16, fs-api, ae-api and Caddy (the production Caddyfile), with
// in-process stubs for WAHA, llama-server and 9router. Nothing here can reach a real external service.
import { spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { listenSafely } from '../../fs/backend/test-support/serve.js';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BACKEND = path.join(ROOT, 'fs/backend');
const backendRequire = createRequire(path.join(BACKEND, 'package.json'));
const pg = backendRequire('pg');
const jwt = backendRequire('jsonwebtoken');

export const INTERNAL_KEY = 'integration-internal-key';
export const HMAC_KEY = 'integration-hmac-key';
const JWT_SECRET = 'integration-jwt-secret-of-32-characters';
const PYTHON = process.env.AE_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');

/** Poll an explicit condition; on timeout say what was being waited for and what was last seen. */
export async function waitFor(description, probe, { timeout = 15_000, interval = 50 } = {}) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await probe();
      if (value) return value;
      last = value;
    } catch (error) { last = error; }
    await delay(interval);
  }
  throw new Error(`Timed out after ${timeout} ms waiting for ${description}. Last result: ${last?.stack ?? JSON.stringify(last)}`);
}

async function freePort() {
  const server = await listenSafely(net.createServer());
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

/** JSON stub server. `behavior` may be 'ok', 'reset', 'hang' or { status, headers, body }. */
async function startStub(name, reply) {
  const stub = { name, behavior: 'ok', requests: [], reply };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const request = { method: req.method, path: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null };
    stub.requests.push(request);
    const { behavior } = stub;
    if (behavior === 'reset') return req.socket.destroy();
    if (behavior === 'hang') return undefined;
    const { status = 200, headers = {}, body } = behavior === 'ok' ? { body: await stub.reply(request) } : behavior;
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    return res.end(typeof body === 'string' ? body : JSON.stringify(body ?? {}));
  });
  await listenSafely(server);
  stub.url = `http://127.0.0.1:${server.address().port}`;
  stub.close = () => { server.closeAllConnections(); server.close(); };
  return stub;
}

/** TCP proxy in front of PostgreSQL, so a test can cut the database without touching the shared server. */
async function startDatabaseProxy(target) {
  const sockets = new Set();
  let up = true;
  const server = net.createServer((client) => {
    if (!up) return client.destroy();
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on('error', () => {}).on('close', () => { sockets.delete(socket); client.destroy(); upstream.destroy(); });
    }
    return client.pipe(upstream).pipe(client);
  });
  await listenSafely(server);
  return {
    port: server.address().port,
    cut() { up = false; for (const socket of sockets) socket.destroy(); },
    restore() { up = true; },
    close() { this.cut(); server.close(); },
  };
}

/** HTTP proxy that keeps every exchange between two services for contract validation. */
async function startRecorder(target) {
  const exchanges = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    try {
      const { host: _host, connection: _connection, 'content-length': _length, ...headers } = req.headers;
      const upstream = await fetch(target + req.url, { method: req.method, headers, body: raw.length ? raw : undefined });
      const text = await upstream.text();
      exchanges.push({ route: `${req.method} ${req.url}`, key: req.headers['x-internal-api-key'], status: upstream.status, request: raw.length ? JSON.parse(raw) : null, response: JSON.parse(text) });
      res.writeHead(upstream.status, { 'Content-Type': 'application/json' }).end(text);
    } catch { req.socket.destroy(); }
  });
  await listenSafely(server);
  return { exchanges, url: `http://127.0.0.1:${server.address().port}`, close() { server.closeAllConnections(); server.close(); } };
}

/** A decision as llama-server returns it: compact JSON plus token log-probabilities. */
export const completion = (decision, logprob = -0.01) => ({
  content: JSON.stringify({ a: 'QUERY_ONLY', d: [], s: 'unspecified', k: 'unspecified', u: 0, r: 0, ...decision }),
  completion_probabilities: [{ logprob }],
});
export const chatCompletion = (content) => ({
  choices: [{ finish_reason: 'stop', message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }],
});

/** `directDatabase` skips the proxy that lets a test cut the database: it runs in this process and would distort load results. */
export async function startStack({ withAe = true, record = false, directDatabase = false, env = {}, aeEnv = {}, dist = path.join(ROOT, 'fs/frontend/dist') } = {}) {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a disposable PostgreSQL 16 server with CREATEDB permission.');
  if (!existsSync(path.join(dist, 'index.html'))) throw new Error(`Build the frontend first: ${dist}/index.html is missing.`);
  const cleanups = [];
  const processes = new Map();
  const stack = { logs: {} };

  function launch(name, command, args, options) {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...options });
    stack.logs[name] ??= '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (text) => { stack.logs[name] = (stack.logs[name] + text).slice(-20_000); });
    }
    child.once('error', (error) => { stack.logs[name] += `\nspawn failed: ${error.message}`; });
    processes.set(name, child);
    return child;
  }
  async function ready(name, url, accept = (response) => response.ok) {
    try {
      await waitFor(`${name} at ${url}`, async () => {
        const child = processes.get(name);
        if (child.exitCode !== null) throw new Error(`${name} exited with ${child.exitCode}`);
        return accept(await fetch(url, { signal: AbortSignal.timeout(2000) }));
      }, { timeout: 40_000, interval: 100 });
    } catch (error) {
      throw new Error(`${error.message}\n--- ${name} log ---\n${stack.logs[name]}`, { cause: error });
    }
  }
  stack.pid = (name) => processes.get(name).pid;
  stack.kill = async (name) => {
    const child = processes.get(name);
    if (!child || child.exitCode !== null || child.signalCode) return;
    child.kill('SIGKILL');
    await once(child, 'exit');
  };
  stack.close = async () => {
    for (const name of [...processes.keys()].reverse()) await stack.kill(name);
    for (const cleanup of cleanups.reverse()) await cleanup();
  };

  try {
    const work = await mkdtemp(path.join(tmpdir(), 'namirims-stack-'));
    cleanups.push(() => rm(work, { recursive: true, force: true, maxRetries: 5 }));

    // 1. Disposable database, migrated by the same command the rollout uses.
    const adminUrl = new URL(process.env.DATABASE_URL);
    const database = `nt_stack_${randomUUID().replaceAll('-', '')}`;
    const control = new pg.Client({ connectionString: adminUrl.toString() });
    await control.connect();
    await control.query(`CREATE DATABASE "${database}"`);
    cleanups.push(async () => {
      await control.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
      await control.end();
    });
    const directUrl = new URL(adminUrl);
    directUrl.pathname = `/${database}`;
    stack.databaseUrl = directUrl.toString();
    stack.db = new pg.Pool({ connectionString: stack.databaseUrl, max: 5, options: '-c timezone=Asia/Jakarta' });
    stack.db.on('error', () => {});
    cleanups.push(() => stack.db.end());
    const migration = launch('migrate', process.execPath, ['src/db/ensure-schema.js'], {
      cwd: BACKEND, env: { ...process.env, DATABASE_URL: stack.databaseUrl, NODE_ENV: 'test' },
    });
    // 'close', not 'exit': only then has all of its error output arrived.
    const [code] = await once(migration, 'close');
    if (code !== 0) throw new Error(`Migration failed:\n${stack.logs.migrate}`);
    stack.pgProxy = await startDatabaseProxy(adminUrl);
    cleanups.push(() => stack.pgProxy.close());
    const proxiedUrl = new URL(directUrl);
    proxiedUrl.hostname = '127.0.0.1';
    proxiedUrl.port = stack.pgProxy.port;

    // 2. External services.
    let sent = 0;
    stack.waha = await startStub('waha', (request) => {
      if (request.path === '/api/sendText') return { id: `true_${request.body.chatId}_STUB${sent += 1}` };
      if (request.path.startsWith('/api/sessions/')) return { status: 'WORKING', me: { id: '628110000000@c.us' } };
      return {};
    });
    stack.llama = await startStub('llama', (request) => (request.path === '/health' ? { status: 'ok' } : completion({})));
    stack.router = await startStub('router', () => chatCompletion({ handling: 'routine', topics: ['greeting'] }));
    for (const stub of [stack.waha, stack.llama, stack.router]) cleanups.push(() => stub.close());
    /** WhatsApp texts accepted by the stub, in order. */
    stack.sentTexts = () => stack.waha.requests.filter((r) => r.path === '/api/sendText').map((r) => r.body);

    // 3. Application services on fixed ports, so each one can be killed and started again.
    const ports = { fs: await freePort(), ae: await freePort(), caddy: await freePort() };
    stack.fsUrl = `http://127.0.0.1:${ports.fs}`;
    stack.aeUrl = `http://127.0.0.1:${ports.ae}`;
    stack.base = `http://127.0.0.1:${ports.caddy}`;
    // Optionally record both directions of the ae-api <-> fs-api contract.
    let [fsForAe, aeForFs] = [stack.fsUrl, stack.aeUrl];
    if (record) {
      const recorders = [await startRecorder(stack.fsUrl), await startRecorder(stack.aeUrl)];
      for (const recorder of recorders) cleanups.push(() => recorder.close());
      [fsForAe, aeForFs] = recorders.map((recorder) => recorder.url);
      stack.exchanges = () => recorders.flatMap((recorder) => recorder.exchanges);
    }
    stack.start = async (name) => {
      if (name === 'fs-api') {
        launch(name, process.execPath, ['src/server.js'], { cwd: BACKEND, env: {
          ...process.env, NODE_ENV: 'production', DEV_OTP_BYPASS: 'false', PORT: ports.fs, DATABASE_URL: (directDatabase ? directUrl : proxiedUrl).toString(),
          JWT_SECRET, INTERNAL_API_KEY: INTERNAL_KEY, AE_API_URL: aeForFs, GOOGLE_CLIENT_ID: '', WAHA_BUSINESS_PHONE: '', ...env,
        } });
        await ready(name, `${stack.fsUrl}/api/v1/health`);
      } else if (name === 'ae-api') {
        launch(name, PYTHON, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(ports.ae), '--workers', '1', '--log-level', 'warning'], {
          cwd: path.join(ROOT, 'ae'), env: {
            ...process.env, PYTHONPATH: [path.join(ROOT, 'ae'), ROOT].join(path.delimiter), PYTHONDONTWRITEBYTECODE: '1',
            INTERNAL_API_KEY: INTERNAL_KEY, WHATSAPP_HOOK_HMAC_KEY: HMAC_KEY, FS_API_URL: fsForAe,
            LLAMA_SERVER_URL: stack.llama.url, WAHA_API_URL: stack.waha.url, WAHA_API_KEY: 'integration-waha-key', WAHA_DRY_RUN: 'false',
            WAHA_DEV_ALLOWLIST: '', LLM_BASE_URL: stack.router.url, LLM_API_KEY: 'integration-llm-key', LLM_MODEL: 'stub-model',
            LIVING_BUFFER_DEBOUNCE_SEC: '0.2', AGENT_BOT_TIMEOUT_SEC: '2', NO_PROXY: '*', ...aeEnv,
          },
        });
        await ready(name, `${stack.aeUrl}/health`);
      } else if (name === 'caddy') {
        // Only addresses and the web root change; every route, matcher and header is the production one.
        const source = (await readFile(path.join(ROOT, 'infra/Caddyfile'), 'utf8')).replaceAll('\r\n', '\n');
        const config = [
          ['auto_https off', 'auto_https off\n\tadmin off'],
          ['\n:80 {', `\nhttp://:${ports.caddy} {\n\tbind 127.0.0.1`],
          ['reverse_proxy fs-api:4000', `reverse_proxy 127.0.0.1:${ports.fs}`],
          ['reverse_proxy ae-api:8000', `reverse_proxy 127.0.0.1:${ports.ae}`],
          ['root * /srv', `root * "${dist.replaceAll('\\', '/')}"`],
        ].reduce((text, [from, to]) => {
          if (!text.includes(from)) throw new Error(`infra/Caddyfile no longer contains "${from.trim()}": update the test stack.`);
          return text.replaceAll(from, to);
        }, source);
        const file = path.join(work, 'Caddyfile');
        await writeFile(file, config);
        launch(name, 'caddy', ['run', '--config', file, '--adapter', 'caddyfile'], {
          env: { ...process.env, XDG_DATA_HOME: work, XDG_CONFIG_HOME: work, APPDATA: work },
        });
        await ready(name, `${stack.base}/robots.txt`);
      } else throw new Error(`Unknown service ${name}`);
    };
    // ae-api reads pending episodes from fs-api once at boot, so it starts after fs-api.
    await Promise.all([
      stack.start('caddy'),
      stack.start('fs-api').then(() => (withAe ? stack.start('ae-api') : undefined)),
    ]);
  } catch (error) {
    await stack.close();
    throw error;
  }

  // Helpers shared by the suites.
  stack.cookie = (user) => `namirims_session=${jwt.sign({}, JWT_SECRET, { subject: user.id, algorithm: 'HS256', expiresIn: 3600 })}`;
  stack.api = async (method, route, { as, body, headers = {}, base = stack.base } = {}) => {
    const response = await fetch(base + route, {
      method, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(as ? { Cookie: stack.cookie(as) } : {}), ...headers },
    });
    // The live stream never ends: its status and headers are the whole answer.
    const streaming = response.headers.get('content-type')?.startsWith('text/event-stream');
    const text = streaming ? (await response.body.cancel(), '') : await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* HTML or empty body */ }
    return { status: response.status, headers: response.headers, text, json };
  };
  stack.insert = async (table, row) => {
    const keys = Object.keys(row);
    const { rows } = await stack.db.query(
      `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, Object.values(row));
    return rows[0];
  };
  stack.config = (values) => Promise.all(Object.entries(values).map(([key, value]) => stack.db.query(
    'INSERT INTO app_config (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(value)])));
  /** A student with an active package and one scheduled meal per given [days from today WIB, session]. */
  stack.student = async (phone, meals = []) => {
    const user = await stack.insert('users', { role: 'STUDENT', phone, full_name: 'Siswa Sintetis', password_hash: 'x', dorm_cluster: 'Asrama IPB', room_detail: 'C1', phone_verified: true });
    const pack = await stack.insert('packages', { code: `P${phone.slice(-8)}`, name: 'Paket Uji', tier: 'hemat', meals_included: 10, price_idr: 1, delivery_days: [1, 2, 3, 4, 5, 6, 7] });
    const sub = await stack.insert('subscriptions', { customer_id: user.id, package_id: pack.id, status: 'ACTIVE', total_meals: Math.max(1, meals.length), start_date: stack.day(0) });
    for (const [offset, session] of meals) {
      await stack.insert('catering_deliveries', { subscription_id: sub.id, customer_id: user.id, delivery_date: stack.day(offset), session });
    }
    return { user, pack, sub };
  };
  stack.admin = () => stack.insert('users', { role: 'ADMIN', phone: `62899${Math.floor(Math.random() * 1e8)}`.padEnd(13, '0'), full_name: 'Admin Uji', password_hash: 'x' });
  stack.day = (offset) => new Date(Date.now() + 7 * 3_600_000 + offset * 86_400_000).toISOString().slice(0, 10);
  stack.meals = async (user) => (await stack.db.query(
    `SELECT id, delivery_date::text AS date, session, status FROM catering_deliveries WHERE customer_id = $1 ORDER BY delivery_date, session DESC`, [user.id])).rows;
  /** Post a WhatsApp event to ae-api exactly as WAHA does. */
  stack.webhook = async (payload, { event = 'message.any', key = HMAC_KEY } = {}) => {
    const raw = JSON.stringify({ event, session: 'default', me: { id: '628110000000@c.us' }, payload });
    const response = await fetch(`${stack.aeUrl}/internal/webhooks/waha`, {
      method: 'POST', body: raw,
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Hmac': createHmac('sha512', key).update(raw).digest('hex') },
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  };
  stack.message = (phone, body, extra = {}) => ({
    id: `false_${phone}@c.us_${randomUUID()}`, from: `${phone}@c.us`, fromMe: false, body, timestamp: Math.floor(Date.now() / 1000), ...extra,
  });
  return stack;
}
