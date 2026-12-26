import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, onSessionExpired, subscribeAdminStream } from '../lib/api.js';
import { buildAdminUrl } from '../lib/router.js';
import { computeStatsFromDeliveries } from '../lib/manifestStats.js';
import { createRefresher } from '../lib/refresh.js';
import { PREVIEW_TODAY_ISO, formatWibDateTime, nowWibTime, todayWibIso } from '../lib/wib.js';
import { DEFAULT_SKIP_CUTOFFS } from '../student/skip-cutoff.mjs';
import {
  MOCK_MODE,
  INITIAL_ANALYTICS_OVERVIEW,
  INITIAL_AUDIT_LOGS,
  INITIAL_CONFIG,
  INITIAL_CUSTOMERS,
  INITIAL_HITL_DRAFTS,
  INITIAL_HELD_DRAFTS,
  INITIAL_MANIFEST_DELIVERIES,
  INITIAL_PACKAGES,
  INITIAL_PENDING_SUBS,
  INITIAL_STUDENT_DASHBOARD,
  INITIAL_TODAY_STATS,
  INITIAL_WEEKLY_LOAD,
} from '../data/previewData.js';

const NOTHING_MISSING = { queue: false, today: false, customers: false };
const RETRY_MS = 5000;

export function usePortalState({ path, adminTab, draftId, routeManifestDate, customerSubTab, hash, navigate }) {
  const portalMode = path === '/order' ? 'student' : 'admin';

  const [paymentLink, setPaymentLink] = useState(() => path === '/admin'
    ? window.location.hash.match(/^#proof=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i)?.[1]
    : null);
  // Closing the proof steps back to the entry with the link in it. Without this a reload would open it again.
  useEffect(() => {
    if (path === '/admin' && !paymentLink && hash.startsWith('#proof=')) {
      navigate(buildAdminUrl({ tab: 'customers', sub: 'subscriptions' }), { replace: true });
    }
  }, [path, paymentLink, hash, navigate]);
  const activeTab = paymentLink && adminTab === 'home' ? 'customers' : adminTab;
  const selectedDraftId = activeTab === 'queue' ? draftId : null;
  const customersSubTab = activeTab === 'customers'
    ? (paymentLink && customerSubTab === 'customers' ? 'subscriptions' : customerSubTab)
    : 'customers';
  const [manifestDate, setManifestDate] = useState(routeManifestDate || PREVIEW_TODAY_ISO);
  useEffect(() => {
    if (routeManifestDate && routeManifestDate !== manifestDate) {
      setManifestDate(routeManifestDate);
    }
  }, [routeManifestDate, manifestDate]);
  const manifestDateRef = useRef(manifestDate);
  useEffect(() => {
    manifestDateRef.current = manifestDate;
  }, [manifestDate]);

  const setSelectedDraftId = useCallback((nextDraftId, options) => {
    if (nextDraftId) {
      navigate(buildAdminUrl({ tab: 'queue', draftId: nextDraftId }), options);
    } else if (options?.replace || typeof window === 'undefined' || !window.history.state?.__fromApp) {
      navigate(buildAdminUrl({ tab: 'queue' }), { replace: true });
    } else {
      window.history.back();
    }
  }, [navigate]);

  const [isPreviewMode, setIsPreviewMode] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [sseStatus, setSseStatus] = useState('offline');
  const [uiState, setUiState] = useState('loading');
  const [showSlowLoader, setShowSlowLoader] = useState(false);
  const [toast, setToast] = useState(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [connectionLost, setConnectionLost] = useState(false);
  const [partlyLoaded, setPartlyLoaded] = useState(false); // some lists on screen are older than the last refresh
  const [missing, setMissing] = useState(NOTHING_MISSING); // lists that never arrived, so an empty one means nothing
  const loadedRef = useRef(NOTHING_MISSING);
  const signedInRef = useRef(false);
  const bootIdRef = useRef(0);
  const refreshRef = useRef(null);

  // Core Operational State
  const [catalogError, setCatalogError] = useState(false);
  const [packages, setPackages] = useState(INITIAL_PACKAGES);
  const [customers, setCustomers] = useState(INITIAL_CUSTOMERS);
  const [drafts, setDrafts] = useState(INITIAL_HITL_DRAFTS);
  const [heldDrafts, setHeldDrafts] = useState(INITIAL_HELD_DRAFTS);
  const [weeklyLoad, setWeeklyLoad] = useState(INITIAL_WEEKLY_LOAD);
  const [todayStats, setTodayStats] = useState(INITIAL_TODAY_STATS);
  const [manifestDeliveries, setManifestDeliveries] = useState(INITIAL_MANIFEST_DELIVERIES);
  const [manifestLoad, setManifestLoad] = useState({ date: null, failed: false, attempt: 0 });
  const previewStats = useMemo(() => isPreviewMode
    ? computeStatsFromDeliveries(manifestDeliveries, PREVIEW_TODAY_ISO)
    : null, [isPreviewMode, manifestDeliveries]);
  const [paymentsUnavailable, setPaymentsUnavailable] = useState(false);
  const [pendingSubs, setPendingSubs] = useState(INITIAL_PENDING_SUBS);
  const [config, setConfig] = useState(INITIAL_CONFIG);
  const [waQrData, setWaQrData] = useState(null);
  const [waUnavailable, setWaUnavailable] = useState(false);
  const [auditLogs, setAuditLogs] = useState(INITIAL_AUDIT_LOGS);
  const [analyticsOverview, setAnalyticsOverview] = useState(null);
  const [studentData, setStudentData] = useState({
    ...INITIAL_STUDENT_DASHBOARD,
    pending_subscriptions: [],
    payment_info: null,
    menu_options: INITIAL_STUDENT_DASHBOARD.menu_options ?? [],
    today_menu: { morning: '', afternoon: '' },
    skip_cutoffs: INITIAL_STUDENT_DASHBOARD.skip_cutoffs ?? { ...DEFAULT_SKIP_CUTOFFS },
  });
  const [studentInitialTab, setStudentInitialTab] = useState(null);
  const [studentNotice, setStudentNotice] = useState(null);

  const showToast = useCallback((message, tone = 'info') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const hydrateStudentDashboard = useCallback(async () => {
    const res = await api.getStudentDashboard();
    if (res.data?.profile) {
      setStudentData({
        profile: res.data.profile,
        subscription: res.data.subscription ?? null,
        deliveries: res.data.deliveries ?? [],
        pending_subscriptions: Array.isArray(res.data.pending_subscriptions) ? res.data.pending_subscriptions : [],
        payment_info: res.data.payment_info ?? null,
        menu_options: Array.isArray(res.data.menu_options) ? res.data.menu_options : [],
        today_menu: res.data.today_menu ?? { morning: '', afternoon: '' },
        skip_cutoffs: res.data.skip_cutoffs ?? { ...DEFAULT_SKIP_CUTOFFS },
      });
    }
  }, []);

  const endSession = useCallback(() => {
    if (signedInRef.current) setSessionExpired(true);
    signedInRef.current = false;
    bootIdRef.current += 1; // a refresh still on its way belongs to the ended session
    setConnectionLost(false);
    setPartlyLoaded(false);
    setCurrentUser(null);
    setUiState('ready');
  }, []);
  useEffect(() => onSessionExpired(endSession), [endSession]);

  const hydrate = useCallback(async () => {
    const bootId = ++bootIdRef.current;
    const isStale = () => bootIdRef.current !== bootId;
    if (MOCK_MODE) {
      setIsPreviewMode(true);
      setUiState('ready');
      return;
    }
    let online = false;
    try {
      // Run health, public catalog, and session check concurrently to avoid sequential waterfalls.
      const [healthRes, pkgSettled, meSettled] = await Promise.allSettled([
        api.getHealth(),
        api.getPackages(),
        api.getMe(),
      ]);
      if (isStale()) return;

      if (healthRes.status !== 'fulfilled') {
        throw healthRes.reason || new Error('Backend offline');
      }
      online = true;
      setIsPreviewMode(false);

      const pkgRes = pkgSettled.status === 'fulfilled' ? pkgSettled.value : null;
      if (Array.isArray(pkgRes?.data?.packages)) {
        setPackages(pkgRes.data.packages);
      }

      if (meSettled.status === 'rejected') {
        const err = meSettled.reason;
        if (err?.response?.status === 401) {
          endSession();
          setDrafts([]);
          setHeldDrafts([]);
          setCustomers([]);
          setManifestDeliveries([]);
          setPendingSubs([]);
          setAuditLogs([]);
          setTodayStats({ morning: 0, afternoon: 0, skipsApproved: 0 });
          setUiState('ready');
          return;
        }
        throw err;
      }

      const user = meSettled.value.data?.user ?? null;

      if (user?.role === 'STUDENT') {
        setCatalogError(!Array.isArray(pkgRes?.data?.packages));
        await hydrateStudentDashboard();
        if (isStale()) return;
        signedInRef.current = true;
        setConnectionLost(false);
        setCurrentUser(user);
        setUiState('ready');
        return;
      }
      if (user?.role !== 'ADMIN') throw new Error('Sesi tidak valid.');

      const todayIso = todayWibIso();
      if (manifestDateRef.current === PREVIEW_TODAY_ISO) {
        setManifestDate(todayIso);
        manifestDateRef.current = todayIso;
      }
      const activeManifestDate = manifestDateRef.current || todayIso;

      const [
        hitlRes,
        todayManifestRes,
        activeManifestRes,
        custRes,
        subRes,
        cfgRes,
        logRes,
        fcRes,
        jobRes,
        skipRes,
      ] = await Promise.allSettled([
        api.getHitlQueue(),
        api.getManifest(todayIso),
        activeManifestDate === todayIso ? Promise.resolve(null) : api.getManifest(activeManifestDate),
        api.getCustomers(),
        api.getSubscriptions(),
        api.getConfig(),
        api.getAuditLogs(50),
        api.getDemandForecast({ week: 'all' }),
        api.getForecastJob(),
        api.getSkipMetrics(),
      ]);
      if (isStale()) return;
      const arrived = (result, key) => result.status === 'fulfilled' && Array.isArray(result.value?.data?.[key]);
      const lists = { queue: arrived(hitlRes, 'drafts'), today: arrived(todayManifestRes, 'deliveries'), customers: arrived(custRes, 'customers') };
      const loaded = loadedRef.current;
      loadedRef.current = {
        queue: loaded.queue || lists.queue, today: loaded.today || lists.today, customers: loaded.customers || lists.customers,
      };
      setMissing({ queue: !loadedRef.current.queue, today: !loadedRef.current.today, customers: !loadedRef.current.customers });
      setPartlyLoaded(!lists.queue || !lists.today || !lists.customers
        || (activeManifestDate !== todayIso && !arrived(activeManifestRes, 'deliveries')));
      const showManifest = (rows) => {
        if (manifestDateRef.current !== activeManifestDate) return;
        setManifestDeliveries(rows);
        setManifestLoad((prev) => ({ ...prev, date: activeManifestDate, failed: false }));
      };

      if (hitlRes.status === 'fulfilled' && Array.isArray(hitlRes.value.data?.drafts)) {
        const allDrafts = hitlRes.value.data.drafts;
        const openDrafts = allDrafts.filter(
          (d) => d.status === 'DRAFT_PENDING' || d.status === 'PROCESSING_DEGRADED',
        );
        const resolvedHeld = allDrafts.filter(
          (d) => d.owner_takeover && d.status !== 'DRAFT_PENDING' && d.status !== 'PROCESSING_DEGRADED',
        );
        setDrafts(openDrafts);
        setHeldDrafts(resolvedHeld);
      }
      if (
        todayManifestRes.status === 'fulfilled' &&
        Array.isArray(todayManifestRes.value.data?.deliveries)
      ) {
        const todayRows = todayManifestRes.value.data.deliveries;
        setTodayStats(computeStatsFromDeliveries(todayRows, todayIso));
        if (activeManifestDate === todayIso) showManifest(todayRows);
      }
      if (
        activeManifestDate !== todayIso &&
        activeManifestRes.status === 'fulfilled' &&
        Array.isArray(activeManifestRes.value?.data?.deliveries)
      ) {
        showManifest(activeManifestRes.value.data.deliveries);
      }
      if (custRes.status === 'fulfilled' && Array.isArray(custRes.value.data?.customers)) {
        setCustomers(custRes.value.data.customers);
      }
      setPaymentsUnavailable(subRes.status !== 'fulfilled' || !Array.isArray(subRes.value.data?.subscriptions));
      if (subRes.status === 'fulfilled' && Array.isArray(subRes.value.data?.subscriptions)) {
        setPendingSubs(subRes.value.data.subscriptions);
      }
      if (cfgRes.status === 'fulfilled' && cfgRes.value.data) {
        setConfig((prev) => ({ ...prev, ...cfgRes.value.data }));
      }
      if (logRes.status === 'fulfilled' && Array.isArray(logRes.value.data?.logs)) {
        setAuditLogs(
          logRes.value.data.logs.map((log) => ({
            ...log,
            timestamp: formatWibDateTime(log.timestamp),
          })),
        );
      }
      const nextForecast = fcRes.status === 'fulfilled' && Array.isArray(fcRes.value.data?.rows)
        ? fcRes.value.data
        : null;
      const nextJob = jobRes.status === 'fulfilled' && jobRes.value.data
        ? jobRes.value.data
        : null;
      const nextSkips = skipRes.status === 'fulfilled' && skipRes.value.data?.totals
        ? skipRes.value.data
        : null;
      setAnalyticsOverview(
        nextForecast || nextJob || nextSkips
          ? { forecast: nextForecast, job: nextJob, skips: nextSkips }
          : null,
      );
      signedInRef.current = true;
      setConnectionLost(false);
      setCurrentUser(user);
      setUiState('ready');
    } catch {
      if (isStale()) return;
      // Keep an open portal, and whatever is being typed in it, through a short outage.
      if (signedInRef.current) {
        setConnectionLost(true);
        return;
      }
      // Only local development may open offline sample data.
      if (import.meta.env.DEV && !online) {
        setIsPreviewMode(true);
        setUiState('ready');
      } else {
        setUiState('error');
      }
    }
  }, [hydrateStudentDashboard, endSession]);

  const hydrateFromBackend = useCallback(() => refreshRef.current?.(), []);
  // Another page or person must not wait for, or see, what was requested before.
  const startOver = useCallback(() => {
    bootIdRef.current += 1;
    refreshRef.current = createRefresher(hydrate);
    return refreshRef.current();
  }, [hydrate]);

  useEffect(() => {
    startOver();
    return () => {
      bootIdRef.current += 1;
      refreshRef.current = null;
    };
  }, [path, startOver]);

  const outdated = connectionLost || partlyLoaded;
  useEffect(() => {
    if (!outdated) return undefined;
    const timer = window.setInterval(hydrateFromBackend, RETRY_MS);
    window.addEventListener('online', hydrateFromBackend);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', hydrateFromBackend);
    };
  }, [outdated, hydrateFromBackend]);

  useEffect(() => {
    if (uiState !== 'loading') {
      setShowSlowLoader(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setShowSlowLoader(true), 220);
    return () => window.clearTimeout(timer);
  }, [uiState]);

  const currentUserId = currentUser?.id ?? null;
  const currentUserRole = currentUser?.role ?? null;
  const portalPath = currentUserRole === 'STUDENT' ? '/order' : '/admin';
  const routeMismatch = !isPreviewMode && currentUser && path !== portalPath;
  useEffect(() => {
    if (routeMismatch) navigate(portalPath, { replace: true });
  }, [routeMismatch, portalPath, navigate]);

  // Realtime SSE stream when authenticated as Admin against live backend
  useEffect(() => {
    if (path !== '/admin' || isPreviewMode || currentUserRole !== 'ADMIN') {
      return undefined;
    }
    return subscribeAdminStream({
      onStatus: setSseStatus,
      onEvent: (eventType) => {
        if (eventType === 'hitl.updated' || eventType === 'manifest.updated' || eventType === 'wa.status') {
          hydrateFromBackend();
        }
      },
      onPollFallback: hydrateFromBackend,
    });
  }, [path, isPreviewMode, currentUserId, currentUserRole, hydrateFromBackend]);

  // Refetch manifest when viewing a specific date against live backend
  useEffect(() => {
    if (isPreviewMode || !manifestDate || currentUserRole !== 'ADMIN') return undefined;
    let current = true;
    setManifestLoad((prev) => ({ ...prev, failed: false }));
    api
      .getManifest(manifestDate)
      .then((res) => {
        if (!current) return;
        setManifestDeliveries(res.data.deliveries);
        setManifestLoad((prev) => ({ ...prev, date: manifestDate, failed: false }));
      })
      .catch(() => {
        if (current) setManifestLoad((prev) => ({ ...prev, failed: true }));
      });
    return () => { current = false; };
  }, [isPreviewMode, manifestDate, manifestLoad.attempt, currentUserId, currentUserRole]);

  const selectedDraft = useMemo(
    () => drafts.find((d) => d.id === selectedDraftId) || null,
    [drafts, selectedDraftId],
  );

  useEffect(() => {
    if (activeTab === 'queue') window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab, selectedDraftId]);

  const previousReview = useRef(null);
  useEffect(() => {
    const prior = previousReview.current;
    if (selectedDraft && prior?.id === selectedDraft.id && prior.version !== selectedDraft.version) {
      showToast('Draf berubah. Tinjau ulang pesan dan tindakan sebelum menyetujui.', 'info');
    }
    previousReview.current = selectedDraft;
  }, [selectedDraft, showToast]);

  function pushAudit(source, title, detail) {
    setAuditLogs((prev) => [
      {
        id: `log-${Date.now()}`,
        source,
        title,
        detail,
        actor: 'Admin Dapur',
        timestamp: `${nowWibTime()} WIB`,
      },
      ...prev,
    ]);
  }

  function clearPaymentLink() {
    setPaymentLink(null);
  }

  function handleSelectTab(tab) {
    clearPaymentLink();
    const nextDate = tab === 'manifest'
      ? (manifestDate || (isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso()))
      : null;
    if (nextDate && nextDate !== manifestDate) setManifestDate(nextDate);
    navigate(buildAdminUrl({ tab, date: nextDate }));
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  const handleAuthenticated = useCallback((user) => {
    showToast(`Masuk sebagai ${user.full_name}.`, 'success');
    if (isPreviewMode) {
      setCurrentUser(user);
      return;
    }
    setSessionExpired(false);
    setUiState('loading');
    const destination = user.role === 'STUDENT' ? '/order' : '/admin';
    if (path !== destination) navigate(destination);
    else startOver();
  }, [isPreviewMode, path, navigate, startOver, showToast]);

  async function handleLogout() {
    if (!isPreviewMode) {
      try {
        await api.logout();
      } catch {
        showToast('Gagal keluar. Periksa koneksi lalu coba lagi.', 'error');
        return;
      }
      window.google?.accounts?.id?.disableAutoSelect?.();
    }
    navigate('/');
  }

  return {
    portalMode, activeTab, selectedDraftId, setSelectedDraftId, customersSubTab,
    paymentLink, clearPaymentLink, manifestDate, setManifestDate,
    isPreviewMode, currentUser, sseStatus, uiState, showSlowLoader,
    toast, setToast, showToast, sessionExpired, connectionLost, outdated,
    missing, catalogError, packages, customers, setCustomers,
    drafts, setDrafts, heldDrafts, setHeldDrafts, weeklyLoad, setWeeklyLoad, todayStats, setTodayStats,
    manifestDeliveries, setManifestDeliveries, manifestLoad, setManifestLoad,
    previewStats, paymentsUnavailable, pendingSubs, setPendingSubs,
    config, setConfig, waQrData, setWaQrData, waUnavailable, setWaUnavailable,
    auditLogs, analyticsOverview, studentData, setStudentData,
    studentInitialTab, setStudentInitialTab, studentNotice, setStudentNotice,
    routeMismatch, hydrateFromBackend, hydrateStudentDashboard, pushAudit,
    handleSelectTab, handleAuthenticated, handleLogout,
  };
}
