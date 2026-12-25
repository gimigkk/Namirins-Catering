import assert from 'node:assert/strict';
import test from 'node:test';
import { createRefresher } from '../src/lib/refresh.js';

const settle = () => new Promise((resolve) => globalThis.setImmediate(resolve));

/** `refresh` over a server that takes `takes` ms, on a fake clock. */
function rig(t, takes, outcome = () => {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 0 });
  const runs = [];
  let open = 0;
  const refresh = createRefresher(async () => {
    const entry = { start: Date.now(), end: null };
    runs.push(entry);
    open += 1;
    assert.equal(open, 1, 'two refreshes at once overwrite each other');
    try {
      await new Promise((resolve) => { setTimeout(resolve, takes); });
      entry.end = Date.now();
      return outcome(entry);
    } finally {
      open -= 1;
    }
  });
  const advance = async (ms) => { for (let at = 0; at < ms; at += 100) { t.mock.timers.tick(100); await settle(); } };
  return { runs, refresh, advance };
}

test('polling faster than the server answers still shows new data all the time', async (t) => {
  const { runs, refresh, advance } = rig(t, 5500);
  refresh();
  const poll = setInterval(refresh, 5000);
  await advance(60_000);
  clearInterval(poll);
  assert.ok(runs.filter(({ end }) => end).length >= 9, `${runs.filter(({ end }) => end).length} answers applied in a minute`);
});

test('a save during a refresh waits for data read after it, and never for more than one extra refresh', async (t) => {
  const { runs, refresh, advance } = rig(t, 1000);
  refresh();
  await advance(400);
  let done = null;
  refresh().then(() => { done = Date.now(); });
  const storm = setInterval(refresh, 100);
  await advance(3000);
  clearInterval(storm);
  assert.equal(runs[1].start, 1000, 'the follow-up starts as soon as the first refresh ends');
  assert.equal(done, 2000);
});

test('a burst of events costs one follow-up, not one refresh each', async (t) => {
  const { runs, refresh, advance } = rig(t, 1000);
  const answers = Array.from({ length: 20 }, refresh);
  await advance(3000);
  await Promise.all(answers);
  assert.equal(runs.length, 2);
});

test('a refresh that ends in an error reaches its caller and does not block the next one', async (t) => {
  const { refresh, advance } = rig(t, 8000, ({ start }) => { if (start === 0) throw new Error('timeout'); return 'fresh'; });
  const [first, second] = [assert.rejects(refresh(), /timeout/), refresh()];
  await advance(16_000);
  await first;
  assert.equal(await second, 'fresh');
});
