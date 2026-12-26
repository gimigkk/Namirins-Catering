import { useCallback, useEffect, useState } from 'react';

const KNOWN_PATHS = new Set(['/', '/order', '/admin']);
const VALID_ADMIN_TABS = new Set(['home', 'queue', 'manifest', 'customers', 'settings']);
const VALID_CUSTOMER_SUBTABS = new Set(['customers', 'subscriptions', 'analytics']);
const VALID_MANIFEST_VIEWS = new Set(['today', 'schedule', 'catalog']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isKnownPathname(rawPath) {
  const cleaned = String(rawPath || '/').replace(/\/+$/, '') || '/';
  return KNOWN_PATHS.has(cleaned);
}

export function normalizePathname(rawPath) {
  const cleaned = String(rawPath || '/').replace(/\/+$/, '') || '/';
  return KNOWN_PATHS.has(cleaned) ? cleaned : '/';
}

export function buildAdminUrl({ tab = 'home', draftId = null, date = null, view = null, sub = null, hash = '' } = {}) {
  const safeTab = VALID_ADMIN_TABS.has(tab) ? tab : 'home';
  const params = new URLSearchParams();
  if (safeTab !== 'home') params.set('tab', safeTab);
  if (safeTab === 'queue' && draftId) params.set('draft', draftId);
  if (safeTab === 'manifest' && date && ISO_DATE_RE.test(date)) params.set('date', date);
  if (safeTab === 'manifest' && view && VALID_MANIFEST_VIEWS.has(view) && view !== 'today') {
    params.set('view', view);
  }
  if (safeTab === 'customers' && sub && VALID_CUSTOMER_SUBTABS.has(sub) && sub !== 'customers') {
    params.set('sub', sub);
  }
  const qs = params.toString();
  return `/admin${qs ? `?${qs}` : ''}${hash || ''}`;
}

export function readRouteState() {
  if (typeof window === 'undefined') {
    return {
      path: '/',
      pkgCode: null,
      checkoutId: null,
      hash: '',
      adminTab: 'home',
      draftId: null,
      manifestDate: null,
      manifestView: 'today',
      customerSubTab: 'customers',
    };
  }
  const path = normalizePathname(window.location.pathname);
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get('tab');
  const adminTab = VALID_ADMIN_TABS.has(rawTab) ? rawTab : 'home';
  const rawSub = params.get('sub');
  const customerSubTab = VALID_CUSTOMER_SUBTABS.has(rawSub) ? rawSub : 'customers';
  const rawDate = params.get('date');
  const manifestDate = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : null;
  const rawView = params.get('view');
  const manifestView = VALID_MANIFEST_VIEWS.has(rawView) ? rawView : 'today';
  const draftId = adminTab === 'queue' ? (params.get('draft') || null) : null;
  return {
    path,
    pkgCode: params.get('pkg') || null,
    checkoutId: params.get('checkout') || null,
    hash: window.location.hash || '',
    adminTab,
    draftId,
    manifestDate,
    manifestView,
    customerSubTab,
  };
}

export function navigateTo(url, { replace = false, state } = {}) {
  if (typeof window === 'undefined') return;
  const target = new URL(url, window.location.origin);
  const known = isKnownPathname(target.pathname);
  const normalizedPath = known ? normalizePathname(target.pathname) : '/';
  const finalUrl = known ? `${normalizedPath}${target.search}${target.hash}` : '/';
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  if (!replace && finalUrl === currentUrl) return;

  if (replace) {
    const nextState = state !== undefined ? state : (window.history.state || {});
    window.history.replaceState(nextState, '', finalUrl);
  } else {
    const nextState = state !== undefined ? state : { __fromApp: true };
    window.history.pushState(nextState, '', finalUrl);
  }
  window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
}

export function useRoute() {
  const [route, setRoute] = useState(readRouteState);

  useEffect(() => {
    function syncUnknownPath() {
      if (!isKnownPathname(window.location.pathname)) {
        window.history.replaceState({}, '', '/');
      }
    }
    syncUnknownPath();
    function handlePop() {
      syncUnknownPath();
      setRoute(readRouteState());
    }
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  const navigate = useCallback((url, options) => {
    navigateTo(url, options);
  }, []);

  return { ...route, navigate };
}
