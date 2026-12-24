// The admin live stream: who may listen, what arrives, and what is left behind when a phone disconnects.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createSseHub } from '../src/services/sse.js';
import { assertErrorEnvelope, createDatabase, makeAdmin, makeUser, startApp, within } from '../test-support/harness.js';

class FakeResponse extends EventEmitter {
  written = [];
  headers = {};
  writableEnded = false;
  destroyed = false;
  setHeader(name, value) { this.headers[name.toLowerCase()] = value; }
  write(chunk) { if (this.broken) throw new Error('write after end'); this.written.push(chunk); }
  end() { this.writableEnded = true; }
  drain() { return this.written.splice(0).join(''); }
}

function connect(hub) {
  const req = new EventEmitter();
  const res = new FakeResponse();
  hub.handler(req, res);
  res.drain();
  return { req, res };
}

const until = async (condition, message) => {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) assert.fail(message);
    await new Promise(globalThis.setImmediate);
  }
};

test('admins receive live updates in order, and nobody else can listen', async (t) => {
  const { db } = await createDatabase(t);
  const { app, base, call, cookieFor } = await startApp(t, { db });
  const [admin, student] = [await makeAdmin(db), await makeUser(db)];
  const { sse } = app.locals;
  assertErrorEnvelope(await call('GET', '/api/v1/admin/stream'), 401, 'UNAUTHORIZED');
  assertErrorEnvelope(await call('GET', '/api/v1/admin/stream', { as: student }), 403, 'ADMIN_REQUIRED');
  assert.equal(sse.clientCount(), 0);

  const abort = new globalThis.AbortController();
  const response = await fetch(`${base}/api/v1/admin/stream`, { headers: { Cookie: cookieFor(admin) }, signal: abort.signal });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  assert.match(response.headers.get('cache-control'), /no-transform/, 'a proxy that compresses would hold events back');
  assert.equal(response.headers.get('x-accel-buffering'), 'no');

  const ids = Array.from({ length: 50 }, (_, i) => i);
  for (const id of ids) sse.publish(id % 2 ? 'hitl.updated' : 'manifest.updated', { id, text: 'baris\n\nbaru' });
  let text = '';
  const reader = response.body.getReader();
  const decoder = new globalThis.TextDecoder();
  while (!text.includes('"id":49')) {
    const { value } = await within(reader.read(), `the stream stopped after: ${text.slice(-200)}`);
    text += decoder.decode(value, { stream: true });
  }
  const frames = text.split('\n\n').filter((frame) => frame.startsWith('event:'));
  assert.deepEqual(frames.map((frame) => {
    const [, type, data] = /^event: (.+)\ndata: (.+)$/.exec(frame);
    return [type, JSON.parse(data).id];
  }), ids.map((id) => [id % 2 ? 'hitl.updated' : 'manifest.updated', id]));

  abort.abort();
  await reader.read().catch(() => {});
  await until(() => sse.clientCount() === 0, 'a closed browser tab is still registered as a listener after 5s');
});

test('idle streams get a keepalive every 25 seconds so proxies do not cut them', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { res } = connect(createSseHub());
  t.mock.timers.tick(24_999);
  assert.equal(res.drain(), '');
  t.mock.timers.tick(1);
  assert.equal(res.drain(), ': keepalive\n\n');
  t.mock.timers.tick(50_000);
  assert.equal(res.drain(), ': keepalive\n\n'.repeat(2));
});

test('every way a client can vanish stops its keepalive and forgets it', (t) => {
  // Node 20's mock timers keep running an interval that clears itself in its own callback, so count them by hand.
  const intervals = new Set();
  t.mock.method(globalThis, 'setInterval', (run) => { intervals.add(run); return run; });
  t.mock.method(globalThis, 'clearInterval', (run) => intervals.delete(run));
  const tick = () => { for (const run of [...intervals]) run(); };
  for (const [how, vanish] of [
    ['request closed', ({ req }) => req.emit('close')], ['response closed', ({ res }) => res.emit('close')],
    ['socket error', ({ res }) => res.emit('error', new Error('ECONNRESET'))],
    ['ended before the next keepalive', ({ res }) => { res.writableEnded = true; tick(); }],
    ['destroyed before the next keepalive', ({ res }) => { res.destroyed = true; tick(); }],
    ['write throws during keepalive', ({ res }) => { res.broken = true; tick(); res.broken = false; }],
  ]) {
    const hub = createSseHub();
    const client = connect(hub);
    assert.equal(hub.clientCount(), 1);
    vanish(client);
    assert.equal(hub.clientCount(), 0, how);
    assert.equal(intervals.size, 0, `${how}: the keepalive timer is still running`);
    Object.assign(client.res, { writableEnded: false, destroyed: false });
    hub.publish('x', {});
    assert.equal(client.res.drain(), '', `${how}: the timer kept writing to a dead client`);
  }
});

test('one dead client does not stop the others from being updated', () => {
  const hub = createSseHub();
  const [broken, ended, destroyed, healthy] = [connect(hub), connect(hub), connect(hub), connect(hub)];
  broken.res.broken = true;
  ended.res.writableEnded = true;
  destroyed.res.destroyed = true;
  hub.publish('manifest.updated', { id: 1 });
  assert.equal(healthy.res.drain(), 'event: manifest.updated\ndata: {"id":1}\n\n');
  assert.equal(hub.clientCount(), 1);
  hub.close();
  assert.deepEqual([healthy.res.writableEnded, hub.clientCount()], [true, 0]);
});

test('a stream that connects while the server is shutting down is ended, so shutdown is not held up', () => {
  const hub = createSseHub();
  hub.close();
  const { res } = connect(hub);
  assert.deepEqual([res.writableEnded, hub.clientCount()], [true, 0]);
});
