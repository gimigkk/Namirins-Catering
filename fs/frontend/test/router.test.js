import assert from 'node:assert/strict';
import test from 'node:test';
import { isKnownPathname, navigateTo, normalizePathname, readRouteState } from '../src/lib/router.js';

function browserAt(t, url) {
  const location = new URL(url, 'https://namirims.test');
  const history = [];
  const go = (kind) => (_state, _title, next) => { history.push([kind, next]); location.href = new URL(next, location).href; };
  globalThis.PopStateEvent = class { constructor(type) { this.type = type; } };
  globalThis.window = {
    location, dispatched: [], dispatchEvent(event) { this.dispatched.push(event.type); },
    history: { pushState: go('push'), replaceState: go('replace') },
  };
  t.after(() => { delete globalThis.window; delete globalThis.PopStateEvent; });
  return history;
}

test('trailing slashes open the same page and unknown paths fall back to the landing page', () => {
  for (const [raw, path] of [['/', '/'], ['', '/'], [null, '/'], ['/order', '/order'], ['/order///', '/order'], ['/admin/', '/admin'], ['/Admin', '/'], ['/order/1', '/'], ['/internal', '/']]) {
    assert.equal(normalizePathname(raw), path, String(raw));
  }
  assert.equal(isKnownPathname('/order/'), true);
  assert.equal(isKnownPathname('/unknown'), false);
});

test('links into the portal keep the chosen package and the checkout to resume', (t) => {
  browserAt(t, '/order/?pkg=HARIAN%2020&checkout=abc#top');
  assert.deepEqual(readRouteState(), { path: '/order', pkgCode: 'HARIAN 20', checkoutId: 'abc', hash: '#top' });
});

test('empty parameters are treated as absent, so no broken checkout opens', (t) => {
  browserAt(t, '/order?pkg=&checkout=');
  assert.deepEqual(readRouteState(), { path: '/order', pkgCode: null, checkoutId: null, hash: '' });
});

test('navigation adds one history entry, redirects replace it, and neither can leave the site', (t) => {
  const history = browserAt(t, '/');
  navigateTo('/order/?checkout=1#a');
  navigateTo('/admin', { replace: true });
  navigateTo('https://evil.example/phish?x=1');
  assert.deepEqual(history, [['push', '/order?checkout=1#a'], ['replace', '/admin'], ['push', '/']]);
  assert.deepEqual(globalThis.window.dispatched, ['popstate', 'popstate', 'popstate'], 'the app re-renders after every navigation');
});

test('prerendering without a browser renders the landing route', () => {
  assert.deepEqual(readRouteState(), { path: '/', pkgCode: null, checkoutId: null, hash: '' });
  assert.doesNotThrow(() => navigateTo('/order'));
});
