import { useCallback, useEffect, useState } from 'react';

const KNOWN_PATHS = new Set(['/', '/order', '/admin']);

export function isKnownPathname(rawPath) {
  const cleaned = String(rawPath || '/').replace(/\/+$/, '') || '/';
  return KNOWN_PATHS.has(cleaned);
}

export function normalizePathname(rawPath) {
  const cleaned = String(rawPath || '/').replace(/\/+$/, '') || '/';
  return KNOWN_PATHS.has(cleaned) ? cleaned : '/';
}

export function readRouteState() {
  if (typeof window === 'undefined') {
    return { path: '/', pkgCode: null, checkoutId: null, hash: '' };
  }
  const path = normalizePathname(window.location.pathname);
  const params = new URLSearchParams(window.location.search);
  return {
    path,
    pkgCode: params.get('pkg') || null,
    checkoutId: params.get('checkout') || null,
    hash: window.location.hash || '',
  };
}

export function navigateTo(url, { replace = false } = {}) {
  if (typeof window === 'undefined') return;
  const target = new URL(url, window.location.origin);
  const known = isKnownPathname(target.pathname);
  const normalizedPath = known ? normalizePathname(target.pathname) : '/';
  const finalUrl = known ? `${normalizedPath}${target.search}${target.hash}` : '/';

  if (replace) {
    window.history.replaceState({}, '', finalUrl);
  } else {
    window.history.pushState({}, '', finalUrl);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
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
