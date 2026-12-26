// The production Caddyfile in front of the real services: what the public internet can and cannot reach.
import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { INTERNAL_KEY, ROOT, startStack } from './stack.mjs';

test('Caddy edge', async (t) => {
  const stack = await startStack();
  t.after(() => stack.close());
  const port = new URL(stack.base).port;
  /** Sends the path byte for byte; fetch() would normalise it first. */
  const raw = (target, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: target, method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (chunk) => { text += chunk; }).on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
  });

  await t.test('the private API is unreachable even with the right key and creative paths', async () => {
    const headers = { 'X-Internal-Api-Key': INTERNAL_KEY, 'Content-Type': 'application/json' };
    const direct = await stack.api('POST', '/internal/wa/status-event', { base: stack.fsUrl, headers, body: { session: 's', status: 'S' } });
    assert.equal(direct.status, 200, 'control request: the key must work on the private network');
    for (const prefix of ['/internal', '/internal/', '/INTERNAL', '/Internal', '/%69nternal', '/%49NTERNAL', '//internal', '///internal', '/./internal', '/x/../internal',
      '/api/v1/../internal', '/api/v1/../../internal', '/api/v1/%2e%2e/internal', '/api/v1/%2E%2E/%69nternal', '/api/v1/..%2finternal', '/api/v1//..//internal',
      '/api/v1/..;/internal', '/internal%2f', '/internal%00', '/ai/v1/../internal', '/ai/v1/../../internal', '/ai/v1/%2e%2e/internal', '/ai/v1/..%2finternal']) {
      for (const route of ['wa/status-event', 'chat/turns', 'webhooks/waha', 'wa/send']) {
        const target = `${prefix.replace(/\/$/, '')}/${route}`;
        const response = await raw(target, { method: 'POST', headers, body: JSON.stringify({ session: 's', status: 'PWNED', chat_id: '628110000000@c.us', text: 'PWNED' }) });
        // 400 is Caddy or Express refusing the path itself. 401, 422 or 200 would mean a private handler ran.
        assert.ok([400, 404, 405].includes(response.status), `${target} answered ${response.status}: ${response.text.slice(0, 200)}`);
      }
    }
    const { rows } = await stack.db.query("SELECT value->>'status' AS status FROM app_config WHERE key = 'wa_status'");
    assert.deepEqual(rows, [{ status: 'S' }], 'a request through the edge changed private state');
    assert.deepEqual(stack.sentTexts(), [], 'a request through the edge sent a WhatsApp message');
  });

  await t.test('an explicit rule blocks the private API, so a new proxy rule cannot expose it by accident', async () => {
    for (const target of ['/internal', '/internal/', '/internal/chat/turns', '/INTERNAL/chat/turns', '/%69nternal/chat/turns', '//internal/chat/turns', '/api/v1/../../internal/chat/turns']) {
      const { status, text } = await raw(target);
      // Without the rule the web root would answer with the 404 page.
      assert.deepEqual([status, text], [404, ''], `${target} fell through to the rules below the block`);
    }
  });

  await t.test('AI routes: docs are public, inference needs the key, everything else is hidden', async () => {
    assert.equal((await raw('/ai/docs')).status, 200);
    const spec = JSON.parse((await raw('/ai/openapi.json')).text);
    assert.match(spec.openapi, /^3\./);
    assert.deepEqual(Object.keys(spec.paths).filter((route) => route.includes('internal')), []);
    const body = JSON.stringify({ clock: '2026-12-01 09:00:00', turns: [{ role: 'user', content: 'menu besok apa?' }] });
    const post = (headers) => raw('/ai/v1/decision', { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });
    assert.equal((await post({})).status, 401);
    assert.equal((await post({ 'X-Internal-Api-Key': `${INTERNAL_KEY}x` })).status, 401);
    const ok = await post({ 'X-Internal-Api-Key': INTERNAL_KEY });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(JSON.parse(ok.text).action, 'QUERY_ONLY');
    assert.equal((await raw('/health')).status, 404, 'ae-api health must stay private');
    assert.equal((await raw('/ai/health')).status, 404);
  });

  await t.test('pages, redirects, 404 and cache rules', async () => {
    const assets = await readdir(path.join(ROOT, 'fs/frontend/dist/assets'));
    // Caddy skips compression under 512 bytes; pick a large script so the gzip check is meaningful.
    const scripts = await Promise.all(assets.filter((name) => name.endsWith('.js')).map(async (name) => [name, (await stat(path.join(ROOT, 'fs/frontend/dist/assets', name))).size]));
    const script = scripts.sort((a, b) => b[1] - a[1])[0][0];
    for (const [target, status, cache, location] of [
      ['/', 200, 'no-cache'], ['/order', 200, 'no-cache'], ['/order/', 200, 'no-cache'], ['/admin', 200, 'no-cache'], ['/admin/', 200, 'no-cache'],
      ['/order.html', 301, undefined, '/order'], ['/admin.html', 301, undefined, '/admin'],
      [`/assets/${script}`, 200, 'public, max-age=31536000, immutable'], ['/qris-namirims.jpg', 200, 'public, max-age=604800, stale-while-revalidate=86400'],
      ['/robots.txt', 200, 'public, max-age=3600'], ['/sitemap.xml', 200, 'public, max-age=3600'],
      ['/missing', 404, 'no-store'], ['/assets/missing-12345678.js', 404, 'no-store'], ['/.env', 404, 'no-store'], ['/Caddyfile', 404, 'no-store'],
    ]) {
      const response = await raw(target);
      assert.equal(response.status, status, target);
      if (cache) assert.equal(response.headers['cache-control'], cache, `Cache-Control of ${target}`);
      if (location) assert.equal(response.headers.location, location);
    }
    assert.match((await raw('/missing')).text, /<html/i, 'visitors must see the designed 404 page');
    assert.match((await raw('/admin')).text, /noindex/);
    assert.equal((await raw(`/assets/${script}`, { headers: { 'Accept-Encoding': 'gzip' } })).headers['content-encoding'], 'gzip');
  });

  await t.test('security headers are on pages, API answers, errors and blocked routes', async () => {
    for (const target of ['/', '/api/v1/health', '/api/v1/auth/me', '/missing', '/internal/chat/turns', '/ai/docs']) {
      const { headers } = await raw(target);
      assert.equal(headers['strict-transport-security'], 'max-age=31536000; includeSubDomains', target);
      assert.equal(headers['x-content-type-options'], 'nosniff', target);
      assert.equal(headers['x-frame-options'], 'DENY', target);
      assert.match(headers['content-security-policy'], /frame-ancestors 'none'/, target);
      assert.equal(headers.server, undefined, `${target} reveals its server`);
      assert.equal(headers['x-powered-by'], undefined, target);
    }
  });

  await t.test('a forged X-Forwarded-For cannot bypass the OTP limit of 10 requests per IP', async () => {
    const statuses = [];
    for (let i = 0; i < 12; i += 1) {
      statuses.push((await raw('/api/v1/auth/otp/request', {
        method: 'POST', body: JSON.stringify({ phone: `62812000000${10 + i}`, purpose: 'REGISTER' }),
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${i}`, 'X-Real-IP': `203.0.113.${i}`, Forwarded: `for=203.0.113.${i}` },
      })).status);
    }
    assert.deepEqual(statuses, [...Array(10).fill(200), 429, 429]);
    assert.equal(stack.sentTexts().length, 10);
  });
});
