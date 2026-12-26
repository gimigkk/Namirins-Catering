// scripts/fs-acceptance.sh is the production smoke test: prove it passes on a healthy stack and fails on a broken one.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { ROOT, startStack } from './stack.mjs';

async function acceptance(...args) {
  const child = spawn('bash', [path.join(ROOT, 'scripts/fs-acceptance.sh').replaceAll('\\', '/'), ...args], { windowsHide: true });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (text) => { stdout += text; });
  child.stderr.setEncoding('utf8').on('data', (text) => { stderr += text; });
  const [code] = await once(child, 'close');
  return { code, stdout, stderr };
}

/** An origin identical to `target` except for what `tamper(path, response)` changes. */
async function tampered(t, target, tamper) {
  const server = http.createServer(async (req, res) => {
    const upstream = await fetch(target + req.url, { method: req.method, redirect: 'manual' });
    const response = { status: upstream.status, headers: Object.fromEntries(upstream.headers), body: Buffer.from(await upstream.arrayBuffer()) };
    for (const name of ['content-encoding', 'content-length', 'transfer-encoding', 'connection']) delete response.headers[name];
    await tamper(req.url, response);
    res.writeHead(response.status, response.headers);
    res.end(response.body);
  });
  server.sendDate = false;
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

test('acceptance script', async (t) => {
  const stack = await startStack();
  t.after(() => stack.close());

  await t.test('passes against the real stack and reports machine-readable results', async () => {
    const { code, stdout, stderr } = await acceptance('--with-ae', '--json', stack.base);
    assert.equal(code, 0, stderr + stdout);
    const report = JSON.parse(stdout);
    assert.equal(report.ok, true);
    assert.equal(report.failed, 0);
    assert.equal(report.passed, report.checks.length);
    assert.ok(report.checks.length >= 30, `only ${report.checks.length} checks ran`);
  });

  const sha = 'a'.repeat(40);
  for (const [name, args, tamper, expected] of [
    ['a leaked internal route', [], (url, r) => { if (url === '/internal/hitl/ingest') r.status = 401; }, /FAIL 404 \/internal\/hitl\/ingest: expected 404, got 401/],
    ['a missing security header', [], (_url, r) => { delete r.headers['x-frame-options']; }, /FAIL X-Frame-Options header/],
    ['an exposed Server header', [], (_url, r) => { r.headers.server = 'Caddy'; }, /FAIL no Server header/],
    ['an unhealthy database', [], (url, r) => { if (url === '/api/v1/health') r.status = 503; }, /FAIL 200 \/api\/v1\/health/],
    ['an open admin route', [], (url, r) => { if (url === '/api/v1/admin/hitl') r.status = 200; }, /FAIL 401 \/api\/v1\/admin\/hitl/],
    ['the previous release still being served', ['--expect-release', sha], (_url, r) => { r.headers['x-namirims-release'] = 'b'.repeat(40); }, /FAIL X-Namirims-Release header/],
  ]) {
    await t.test(`fails on ${name}`, async (t2) => {
      const { code, stderr } = await acceptance(...args, await tampered(t2, stack.base, tamper));
      assert.equal(code, 1, stderr);
      assert.match(stderr, expected);
      assert.match(stderr, /1 check\(s\) failed/, 'one defect must produce exactly one failure');
    });
  }

  await t.test('fails when a response exceeds the latency budget, and rejects bad arguments', async () => {
    // A deliberate delay makes the budget failure deterministic; a healthy local stack can answer in under 1 ms.
    const slowOrigin = await tampered(t, stack.base, async () => { await new Promise((resolve) => setTimeout(resolve, 25)); });
    const slow = await acceptance('--max-ms', '1', slowOrigin);
    assert.equal(slow.code, 1);
    assert.match(slow.stderr, /budget 1 ms/);
    for (const args of [[], ['not-a-url'], ['--expect-release', 'short', stack.base], ['--bogus', stack.base], [stack.base, stack.base]]) {
      assert.equal((await acceptance(...args)).code, 2, `accepted: ${args.join(' ')}`);
    }
  });
});
