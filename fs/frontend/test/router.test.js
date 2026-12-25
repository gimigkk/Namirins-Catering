import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAdminUrl, navigateTo, readRouteState } from '../src/lib/router.js';

function withMockWindow(initialUrl, fn) {
  const prevWindow = globalThis.window;
  const prevPopStateEvent = globalThis.PopStateEvent;
  const historyStack = [{ url: new URL(initialUrl, 'http://localhost:5173').href, state: null }];
  let idx = 0;
  const listeners = new Map();

  class MockPopStateEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.state = init.state ?? null;
    }
  }

  const syncLocation = () => {
    const u = new URL(historyStack[idx].url);
    mockWindow.location = {
      origin: u.origin,
      pathname: u.pathname,
      search: u.search,
      hash: u.hash,
      href: u.href,
    };
  };

  const mockWindow = {
    location: null,
    history: {
      get state() {
        return historyStack[idx].state;
      },
      pushState(state, _title, url) {
        historyStack.splice(idx + 1);
        const resolved = new URL(url, mockWindow.location.origin).href;
        historyStack.push({ url: resolved, state });
        idx = historyStack.length - 1;
        syncLocation();
      },
      replaceState(state, _title, url) {
        const resolved = new URL(url, mockWindow.location.origin).href;
        historyStack[idx] = { url: resolved, state };
        syncLocation();
      },
      back() {
        if (idx > 0) {
          idx -= 1;
          syncLocation();
          mockWindow.dispatchEvent(new MockPopStateEvent('popstate', { state: historyStack[idx].state }));
        }
      },
    },
    addEventListener(type, handler) {
      const list = listeners.get(type) || [];
      list.push(handler);
      listeners.set(type, list);
    },
    dispatchEvent(event) {
      for (const handler of listeners.get(event.type) || []) handler(event);
    },
  };

  syncLocation();
  globalThis.window = mockWindow;
  globalThis.PopStateEvent = MockPopStateEvent;
  try {
    return fn({ mockWindow, historyStack, getIndex: () => idx });
  } finally {
    globalThis.window = prevWindow;
    globalThis.PopStateEvent = prevPopStateEvent;
  }
}

test('buildAdminUrl encodes admin tabs, draft, date, sub, and sanitizes invalid values', () => {
  assert.equal(buildAdminUrl(), '/admin');
  assert.equal(buildAdminUrl({ tab: 'home' }), '/admin');
  assert.equal(buildAdminUrl({ tab: 'unknown' }), '/admin');
  assert.equal(buildAdminUrl({ tab: 'queue' }), '/admin?tab=queue');
  assert.equal(buildAdminUrl({ tab: 'queue', draftId: 'draft-1' }), '/admin?tab=queue&draft=draft-1');
  assert.equal(buildAdminUrl({ tab: 'manifest', date: '2026-12-19' }), '/admin?tab=manifest&date=2026-12-19');
  assert.equal(buildAdminUrl({ tab: 'manifest', date: 'bad-date' }), '/admin?tab=manifest');
  assert.equal(buildAdminUrl({ tab: 'customers', sub: 'customers' }), '/admin?tab=customers');
  assert.equal(buildAdminUrl({ tab: 'customers', sub: 'subscriptions' }), '/admin?tab=customers&sub=subscriptions');
  assert.equal(buildAdminUrl({ tab: 'customers', sub: 'analytics' }), '/admin?tab=customers&sub=analytics');
  assert.equal(buildAdminUrl({ tab: 'customers', sub: 'bogus' }), '/admin?tab=customers');
  assert.equal(buildAdminUrl({ tab: 'settings', hash: '#proof=abc' }), '/admin?tab=settings#proof=abc');
});

test('readRouteState parses valid admin query params and strips invalid combinations', () => {
  withMockWindow('/admin?tab=queue&draft=d-42', () => {
    const r = readRouteState();
    assert.equal(r.path, '/admin');
    assert.equal(r.adminTab, 'queue');
    assert.equal(r.draftId, 'd-42');
  });

  withMockWindow('/admin?tab=manifest&draft=d-42&date=2026-12-25', () => {
    const r = readRouteState();
    assert.equal(r.adminTab, 'manifest');
    assert.equal(r.draftId, null);
    assert.equal(r.manifestDate, '2026-12-25');
  });

  withMockWindow('/admin?tab=invalid&sub=invalid&date=nope', () => {
    const r = readRouteState();
    assert.equal(r.adminTab, 'home');
    assert.equal(r.customerSubTab, 'customers');
    assert.equal(r.manifestDate, null);
  });
});

test('navigateTo skips duplicate pushState, forwards state on PopStateEvent, and supports back/replace', () => {
  withMockWindow('/admin', ({ mockWindow, historyStack, getIndex }) => {
    const events = [];
    mockWindow.addEventListener('popstate', (e) => events.push({ path: mockWindow.location.search, state: e.state }));

    navigateTo('/admin');
    assert.equal(historyStack.length, 1);

    navigateTo('/admin?tab=queue');
    assert.equal(historyStack.length, 2);
    assert.deepEqual(events.at(-1), { path: '?tab=queue', state: { __fromApp: true } });

    navigateTo('/admin?tab=queue');
    assert.equal(historyStack.length, 2);

    navigateTo('/admin?tab=queue&draft=123');
    assert.equal(historyStack.length, 3);
    assert.equal(getIndex(), 2);

    navigateTo('/admin?tab=queue', { replace: true });
    assert.equal(historyStack.length, 3);
    assert.equal(readRouteState().draftId, null);

    mockWindow.history.back();
    assert.equal(getIndex(), 1);
    assert.equal(readRouteState().adminTab, 'queue');

    mockWindow.history.back();
    assert.equal(getIndex(), 0);
    assert.equal(readRouteState().adminTab, 'home');
  });
});
