// The production stack on ephemeral ports: Caddy (real Caddyfile + dist) -> fs-api -> PostgreSQL, with a recorded ae-api stub.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../../backend/test-support/harness.js';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const backend = join(repo, 'fs/backend');
const dist = join(repo, 'fs/frontend/dist');
const READY_TIMEOUT = 30_000;

export const ADMIN = { phone: '6281100000001', full_name: 'Sri Dapur', password: 'dapur-e2e-password' };
const PACKAGES = [
  { code: 'E2E_PAGI', name: 'Paket Pagi 6', tier: 'hemat', meals_included: 6, price_idr: 90000, sessions_allowed: ['morning'] },
  { code: 'E2E_SORE', name: 'Paket Sore 6', tier: 'hemat', meals_included: 6, price_idr: 96000, sessions_allowed: ['afternoon'] },
  { code: 'E2E_LENGKAP', name: 'Paket Lengkap 12', tier: 'nikmat', meals_included: 12, price_idr: 180000 },
  { code: 'E2E_BULANAN', name: 'Paket Bulanan 40', tier: 'bulanan', meals_included: 40, price_idr: 560000 },
];

const listen = (server, port = 0) => new Promise((done, fail) => {
  server.once('error', fail).listen(port, '127.0.0.1', () => { server.off('error', fail); done(server.address().port); });
});
const close = (server) => new Promise((done) => { server.close(done); server.closeAllConnections(); });
async function freePort() {
  const probe = http.createServer();
  const port = await listen(probe);
  await close(probe);
  return port;
}
async function readJson(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  return text ? JSON.parse(text) : {};
}
function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

/** Contract 2B: only what fs-api calls. Everything sent to WhatsApp is kept for the tests to read. */
function createAeStub(key) {
  const state = { sent: [], status: { status: 'WORKING', me_phone: '6281299990000' } };
  const routes = {
    'GET /health': () => ({ status: 'ok', llama_ok: true, waha_status: state.status.status }),
    'GET /internal/wa/status': () => state.status,
    'GET /internal/wa/qr': () => ({ mimetype: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }),
    'POST /internal/wa/pair-code': () => ({ code: 'E2E1-CODE' }),
    'POST /internal/wa/logout': () => {
      state.status = { status: 'STOPPED', me_phone: null };
      return state.status;
    },
    'POST /internal/faq-preview': ({ faqs, question }) => {
      const match = faqs.find(item => item.question === question);
      return { reply: match?.answer ?? null, faq_title: match?.title ?? null, takeover: !match };
    },
    'POST /internal/wa/send': (body) => {
      state.sent.push(body);
      return { wamid: `e2e-out-${state.sent.length}`, dry_run: false };
    },
  };
  const server = http.createServer(async (req, res) => {
    const handler = routes[`${req.method} ${req.url}`];
    if (!handler) return reply(res, 404, {});
    if (req.url.startsWith('/internal/') && req.headers['x-internal-api-key'] !== key) return reply(res, 401, {});
    return reply(res, 200, handler(await readJson(req)));
  });
  return { server, state };
}

function replaceOnce(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`infra/Caddyfile changed: expected exactly one "${from}". Update e2e/stack.js.`);
  return text.replace(from, () => to);
}

export async function startStack() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a disposable PostgreSQL 16 instance with CREATEDB permission.');
  if (!existsSync(join(dist, 'index.html'))) throw new Error('No production bundle in fs/frontend/dist. Run "npm run build" or "npm run test:e2e".');

  const cleanups = [];
  async function stop() {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  }
  try {
    const work = mkdtempSync(join(tmpdir(), 'namirims-e2e-'));
    cleanups.push(() => rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
    const noPrograms = join(work, 'empty-path');
    mkdirSync(noPrograms);

    function start(name, command, args, options) {
      const log = join(work, `${name}.log`);
      const fd = openSync(log, 'a');
      const child = spawn(command, args, { ...options, stdio: ['ignore', fd, fd], windowsHide: true });
      closeSync(fd);
      const service = { child, exit: null, tail: () => readFileSync(log, 'utf8').slice(-2000) };
      service.exited = new Promise((done) => {
        const end = (reason) => { service.exit ??= reason; done(); };
        child.once('error', (error) => end(error.message)).once('exit', (code, signal) => end(`exit ${code ?? signal}`));
      });
      service.stop = async () => { if (service.exit === null) child.kill(); await service.exited; };
      cleanups.push(service.stop);
      service.ready = async (url) => {
        const deadline = Date.now() + READY_TIMEOUT;
        while (service.exit === null && Date.now() < deadline) {
          const ok = await fetch(url, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
          if (ok) return;
          await new Promise((done) => { setTimeout(done, 100); });
        }
        throw new Error(`${name} is not ready at ${url} (${service.exit ?? `timeout ${READY_TIMEOUT} ms`}). Log:\n${service.tail()}`);
      };
      return service;
    }

    const { url: databaseUrl } = await createDatabase({ after: (fn) => cleanups.push(fn) }, { migrated: false });
    const internalApiKey = randomBytes(24).toString('hex');
    const jwtSecret = randomBytes(32).toString('hex');
    const ae = createAeStub(internalApiKey);
    const aePort = await listen(ae.server);
    cleanups.push(() => close(ae.server));

    const apiPort = await freePort();
    const env = {
      SystemRoot: process.env.SystemRoot, TEMP: work, TMP: work,
      // Without a Python on PATH the forecast worker fails fast instead of training a model during the run.
      PATH: noPrograms,
      // Production mode keeps Secure cookies and proxy trust real. Chromium accepts Secure cookies on http://localhost.
      NODE_ENV: 'production', DEV_OTP_BYPASS: 'false', GOOGLE_CLIENT_ID: '', WAHA_BUSINESS_PHONE: '6281299990000',
      DATABASE_URL: databaseUrl, JWT_SECRET: jwtSecret, INTERNAL_API_KEY: internalApiKey,
      AE_API_URL: `http://127.0.0.1:${aePort}`, PORT: String(apiPort),
    };
    async function cli(command, input = '') {
      const child = spawn(process.execPath, ['src/db/cli.js', command], { cwd: backend, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      let output = '';
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
      child.stdin.end(input);
      const code = await new Promise((done, fail) => { child.once('error', fail).once('close', done); });
      if (code !== 0) throw new Error(`db ${command} failed: ${output}`);
    }
    await cli('migrate');
    await cli('seed', JSON.stringify({ admin: ADMIN, packages: PACKAGES }));
    await cli('seed-analytics');

    let api;
    const apiUrl = `http://127.0.0.1:${apiPort}`;
    async function startApi() {
      api = start('fs-api', process.execPath, ['src/server.js'], { cwd: backend, env });
      await api.ready(`${apiUrl}/api/v1/health`);
    }
    await startApi();

    const webPort = await freePort();
    const caddyfile = join(work, 'Caddyfile');
    writeFileSync(caddyfile, [
      [':80 {', `:${webPort} {\n\tbind 127.0.0.1`],
      ['reverse_proxy fs-api:4000', `reverse_proxy 127.0.0.1:${apiPort}`],
      ['handle @ai_docs {\n\t\treverse_proxy ae-api:8000', `handle @ai_docs {\n\t\treverse_proxy 127.0.0.1:${aePort}`],
      ['uri strip_prefix /ai\n\t\treverse_proxy ae-api:8000', `uri strip_prefix /ai\n\t\treverse_proxy 127.0.0.1:${aePort}`],
      ['root * /srv', `root * "${resolve(dist).replaceAll('\\', '/')}"`],
    ].reduce((text, [from, to]) => replaceOnce(text, from, to), readFileSync(join(repo, 'infra/Caddyfile'), 'utf8').replaceAll('\r\n', '\n')));
    const caddy = start('caddy', process.env.CADDY_BIN || 'caddy', ['run', '--config', caddyfile, '--adapter', 'caddyfile'], {
      cwd: work,
      env: { ...process.env, CADDY_ADMIN: `127.0.0.1:${await freePort()}`, XDG_CONFIG_HOME: work, XDG_DATA_HOME: work },
    });
    await caddy.ready(`http://127.0.0.1:${webPort}/`);

    // Workers run in other processes, so they steer the stack over HTTP.
    const commands = {
      sent: ({ phone }) => ae.state.sent.filter(({ chat_id }) => chat_id.startsWith(phone)).map(({ text }) => text),
      whatsapp: (status) => { ae.state.status = status; },
      ae: async ({ up }) => {
        if (up && !ae.server.listening) await listen(ae.server, aePort);
        if (!up && ae.server.listening) await close(ae.server);
      },
      api: async ({ up }) => {
        await api.stop();
        if (up) await startApi();
      },
    };
    const control = http.createServer(async (req, res) => {
      try {
        reply(res, 200, await commands[req.url.slice(1)](await readJson(req)) ?? null);
      } catch (error) {
        reply(res, 500, { error: error.message });
      }
    });
    const controlPort = await listen(control);
    cleanups.push(() => close(control));

    return {
      stop,
      connection: {
        baseUrl: `http://localhost:${webPort}`, apiUrl, controlUrl: `http://127.0.0.1:${controlPort}`,
        databaseUrl, internalApiKey, jwtSecret,
      },
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
