import assert from 'node:assert/strict';
import test from 'node:test';
import { AxiosError } from 'axios';
import { api, apiClient, extractApiError, normalizePhone, subscribeAdminStream } from '../src/lib/api.js';
import { normalizePhone as backendPhone } from '../../backend/src/services/phone.js';

const envelope = (message) => ({ status: 409, data: { error: { code: 'X', message, details: {} } } });
const offline = 'Tidak bisa terhubung. Periksa koneksi internetmu dan coba lagi.';

for (const [name, error, expected] of [
  ['the server explanation wins', new AxiosError('Request failed with status code 409', 'ERR_BAD_REQUEST', null, null, envelope('Batas waktu sudah lewat.')), 'Batas waktu sudah lewat.'],
  ['a lost connection is explained in Indonesian', new AxiosError('Network Error', 'ERR_NETWORK'), offline],
  ['a timeout is explained in Indonesian', new AxiosError('timeout of 8000ms exceeded', 'ECONNABORTED'), offline],
  ['a proxy HTML page falls back to the action that failed', new AxiosError('Request failed with status code 502', 'ERR_BAD_RESPONSE', null, null, { status: 502, data: '<html>Bad Gateway</html>' }), 'Gagal menyimpan.'],
  ['our own validation message is kept', new Error('Respons server tidak lengkap.'), 'Respons server tidak lengkap.'],
  ['an unknown failure uses the action fallback', undefined, 'Gagal menyimpan.'],
]) {
  test(`error text shown to users: ${name}`, () => {
    assert.equal(extractApiError(error, 'Gagal menyimpan.'), expected);
  });
}

test('the browser and the API normalize the same phone input to the same account', () => {
  for (const raw of ['0812-3456-7890', '+62 812 3456 7890', '6281234567890', ' 0812 3456 7890 ', '(0812) 3456.7890']) {
    assert.equal(normalizePhone(raw), '6281234567890', raw);
    assert.equal(normalizePhone(raw), backendPhone(raw), `backend disagrees on ${raw}`);
  }
  for (const empty of ['', null, undefined, 'abc']) assert.equal(normalizePhone(empty), '');
});

test('payment proof is sent as raw image bytes, not JSON, with a longer timeout than normal calls', async (t) => {
  const original = apiClient.defaults.adapter;
  t.after(() => { apiClient.defaults.adapter = original; });
  let sent;
  apiClient.defaults.adapter = async (config) => { sent = config; return { data: {} }; };
  const blob = new Blob(['bytes'], { type: 'image/png' });
  await api.uploadPaymentProof('sub-1', blob, 'image/png');
  assert.equal(sent.data, blob);
  assert.equal(sent.headers['Content-Type'], 'image/png');
  assert.ok(sent.timeout > apiClient.defaults.timeout, 'a 3 MB photo on campus Wi-Fi needs more than the default timeout');
});

/** Drive the admin stream with a scripted EventSource and fake time. */
function openStream(t, overrides = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const sources = [];
  const log = [];
  class FakeEventSource {
    listeners = {};
    constructor(url, options) { Object.assign(this, { url, options, closed: false }); sources.push(this); }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    close() { this.closed = true; }
  }
  globalThis.window = { EventSource: FakeEventSource, setTimeout, clearTimeout, setInterval, clearInterval, ...overrides };
  const stop = subscribeAdminStream({
    onEvent: (type, data) => log.push(['event', type, data]),
    onStatus: (status) => log.push(['status', status]),
    onPollFallback: () => log.push(['refetch']),
  });
  t.after(() => { stop(); delete globalThis.window; });
  const refetches = () => log.filter(([kind]) => kind === 'refetch').length;
  return { sources, log, stop, refetches, last: () => sources.at(-1), tick: (ms) => t.mock.timers.tick(ms) };
}

test('admin stream uses the session cookie and passes events through, even when the payload is malformed', (t) => {
  const stream = openStream(t);
  assert.equal(stream.last().url, '/api/v1/admin/stream');
  assert.deepEqual(stream.last().options, { withCredentials: true });
  stream.last().onopen();
  stream.last().listeners['hitl.updated']({ data: '{"id":"d1"}' });
  stream.last().listeners['manifest.updated']({ data: 'not json' });
  assert.deepEqual(stream.log, [['status', 'connected'], ['event', 'hitl.updated', { id: 'd1' }], ['event', 'manifest.updated', {}]]);
  stream.tick(60000);
  assert.equal(stream.refetches(), 0, 'a healthy stream must not poll');
});

test('events missed while the stream was down are fetched as soon as it reconnects', (t) => {
  const stream = openStream(t);
  stream.last().onopen();
  assert.equal(stream.refetches(), 0, 'the first connection follows a full load and needs no refetch');
  stream.last().onerror();
  assert.equal(stream.sources[0].closed, true, 'the broken connection must be released');
  stream.tick(2000);
  assert.equal(stream.sources.length, 2, 'no reconnect after 2 seconds');
  assert.equal(stream.refetches(), 0);
  stream.last().onopen();
  assert.equal(stream.refetches(), 1, 'a draft that arrived during the 2 second gap stays invisible');
  stream.tick(60000);
  assert.equal(stream.refetches(), 1, 'polling must stop once the stream is back');
});

test('after an outage longer than all quick retries the dashboard returns to realtime by itself', (t) => {
  const stream = openStream(t);
  stream.last().onopen();
  stream.last().onerror();
  for (const delay of [2000, 4000, 8000, 8000, 8000]) {
    const before = stream.sources.length;
    stream.tick(delay);
    assert.equal(stream.sources.length, before + 1, `gave up reconnecting after ${before} connections and polls forever`);
    stream.last().onerror();
  }
  assert.ok(stream.refetches() >= 5, 'the 5 second polling fallback must cover the outage');
  stream.tick(8000);
  stream.last().onopen();
  assert.deepEqual(stream.log.findLast(([kind]) => kind === 'status'), ['status', 'connected']);
});

test('leaving the dashboard stops the stream, the retry and the polling', (t) => {
  const stream = openStream(t);
  stream.last().onerror();
  stream.stop();
  stream.tick(60000);
  assert.equal(stream.sources.length, 1);
  assert.equal(stream.refetches(), 0);
});

test('a browser without EventSource still refreshes by polling', (t) => {
  const stream = openStream(t, { EventSource: undefined });
  stream.tick(15000);
  assert.equal(stream.refetches(), 3);
  assert.deepEqual(stream.log[0], ['status', 'polling']);
});
