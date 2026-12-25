import { applyMockReview } from './data/mockAdminData.js';
import { actionLabels, resolutions } from './lib/hitlActions.js';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from './components/AppShell.jsx';
import { LandingPage } from './pages/landing/LandingPage.jsx';
import { HomePage } from './pages/admin/HomePage.jsx';
import { QueuePage } from './pages/admin/QueuePage.jsx';
import { DraftDetailPage } from './pages/admin/DraftDetailPage.jsx';
import { AgenticSettingsPage } from './pages/admin/AgenticSettingsPage.jsx';
import { ManifestPage } from './pages/admin/ManifestPage.jsx';
import { StudentPortalPage } from './pages/student/StudentPortalPage.jsx';
import { CheckoutPage } from './pages/student/CheckoutPage.jsx';
import { SignInPage } from './pages/auth/SignInPage.jsx';
import { buildAdminUrl, useRoute } from './lib/router.js';
import {
  PREVIEW_TODAY_ISO,
  formatWibDateTime,
  nowWibTime,
  todayWibIso,
} from './lib/wib.js';

const CustomersAnalyticsPage = lazy(() =>
  import('./pages/admin/CustomersAnalyticsPage.jsx').then((m) => ({
    default: m.CustomersAnalyticsPage,
  })),
);
import { api, extractApiError, normalizePhone, onSessionExpired, subscribeAdminStream } from './lib/api.js';
import {
  MOCK_MODE,
  INITIAL_ANALYTICS_OVERVIEW,
  INITIAL_AUDIT_LOGS,
  INITIAL_CONFIG,
  INITIAL_CUSTOMERS,
  INITIAL_HITL_DRAFTS,
  INITIAL_MANIFEST_DELIVERIES,
  INITIAL_PACKAGES,
  INITIAL_PENDING_SUBS,
  INITIAL_STUDENT_DASHBOARD,
  INITIAL_TODAY_STATS,
  INITIAL_WEEKLY_LOAD,
} from './data/previewData.js';

import { computeStatsFromDeliveries } from './lib/manifestStats.js';
import { createRefresher } from './lib/refresh.js';

const NOTHING_MISSING = { queue: false, today: false, customers: false };
const RETRY_MS = 5000;

function cleanConfigPayload(cfg) {
  const payload = {};
  if (typeof cfg.payment_notification_phone === 'string') {
    payload.payment_notification_phone = cfg.payment_notification_phone;
  }
  if (cfg.bot_mode_override) payload.bot_mode_override = cfg.bot_mode_override;
  if (Array.isArray(cfg.bot_schedule)) {
    payload.bot_schedule = cfg.bot_schedule.map(({ id, label, days, start, end, enabled }) => ({
      id,
      label,
      days,
      start,
      end,
      enabled: Boolean(enabled),
    }));
  }
  if (cfg.today_menu) {
    payload.today_menu = {
      morning: cfg.today_menu.morning ?? '',
      afternoon: cfg.today_menu.afternoon ?? '',
    };
  }
  if (typeof cfg.sop_faq === 'string') payload.sop_faq = cfg.sop_faq;
  return payload;
}

function nextDeliverySlot(deliveries) {
  const scheduled = deliveries
    .filter((d) => d.status === 'SCHEDULED')
    .sort((a, b) => a.delivery_date.localeCompare(b.delivery_date));
  const last = scheduled[scheduled.length - 1];
  if (!last) return { delivery_date: '2026-12-23', session: 'morning' };
  if (last.session === 'morning') {
    return { delivery_date: last.delivery_date, session: 'afternoon' };
  }
  const d = new Date(`${last.delivery_date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1); // Skip Sunday (delivery_days 1..6)
  return { delivery_date: d.toISOString().slice(0, 10), session: 'morning' };
}

export default function App() {
  const {
    path,
    pkgCode,
    checkoutId,
    adminTab,
    draftId,
    manifestDate: routeManifestDate,
    customerSubTab,
    hash,
    navigate,
  } = useRoute();

  useEffect(() => {
    if (path === '/') {
      document.title = 'Namirims Catering – Katering Harian Mahasiswa IPB Dramaga';
    } else if (path === '/order') {
      document.title = checkoutId
        ? 'Checkout Pembayaran – Namirims Catering'
        : 'Portal Pesan & Skip – Namirims Catering';
    } else {
      document.title = 'Portal Dapur – Namirims Catering';
    }
  }, [path, checkoutId]);

  // Leaving the portal discards all private data and any pending sign-in requests.
  if (path === '/') return <LandingPage onNavigate={navigate} />;
  return (
    <Portal
      path={path}
      pkgCode={pkgCode}
      checkoutId={checkoutId}
      adminTab={adminTab}
      draftId={draftId}
      routeManifestDate={routeManifestDate}
      customerSubTab={customerSubTab}
      hash={hash}
      navigate={navigate}
    />
  );
}

function Portal({ path, pkgCode, checkoutId, adminTab, draftId, routeManifestDate, customerSubTab, hash, navigate }) {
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
    menu_options: [],
    today_menu: { morning: '', afternoon: '' },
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
        const openDrafts = hitlRes.value.data.drafts.filter(
          (d) => d.status === 'DRAFT_PENDING' || d.status === 'PROCESSING_DEGRADED',
        );
        setDrafts(openDrafts);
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

  const selectedCustomer = useMemo(() => {
    if (!selectedDraft?.customer_id) return null;
    return customers.find((c) => c.id === selectedDraft.customer_id) || null;
  }, [selectedDraft, customers]);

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

  async function handleApproveDraft(draftId, payload) {
    const targetDraft = drafts.find((d) => d.id === draftId);
    if (!targetDraft) return;
    const cust = customers.find((c) => c.id === targetDraft.customer_id);
    const custName = cust?.full_name || targetDraft.chat_key;

    if (!isPreviewMode) {
      try {
        await api.approveHitlDraft(draftId, payload);
        await hydrateFromBackend();
        setSelectedDraftId(null, { replace: true });
        showToast(`Draf ${custName} disetujui dan tersimpan.`, 'success');
        return;
      } catch (err) {
        if (err?.response?.data?.error?.code === 'DIETARY_CHANGED') {
          await hydrateFromBackend();
          setSelectedDraftId(null, { replace: true });
          showToast('Pantangan berubah. Buka draf untuk meninjau profil terbaru.', 'error');
          return;
        }
        if (err?.response?.data?.error?.code === 'STALE_DRAFT' || err?.response?.data?.error?.code === 'DRAFT_NOT_OPEN') {
          await hydrateFromBackend();
          showToast('Draf berubah. Tinjau ulang pesan terbaru.', 'error');
          throw new Error('Draf berubah. Tinjau ulang pesan terbaru.');
        }
        throw new Error(extractApiError(err, 'Gagal menyetujui draf.'));
      }
    }

    const { actions } = payload.override_payload;
    if (targetDraft.version !== payload.expected_version) throw new Error('Draf berubah. Tinjau ulang pesan terbaru.');
    if (cust) {
      const { rows, profile } = applyMockReview(actions, cust, manifestDeliveries, packages);
      setManifestDeliveries(rows);
      setTodayStats(computeStatsFromDeliveries(rows, PREVIEW_TODAY_ISO));
      setWeeklyLoad(weeks => weeks.map(week => ({
        ...week, days: week.days.map(day => {
          const before = computeStatsFromDeliveries(manifestDeliveries, day.date);
          const after = computeStatsFromDeliveries(rows, day.date);
          const morning = day.morning + after.morning - before.morning;
          const afternoon = day.afternoon + after.afternoon - before.afternoon;
          return { ...day, morning, afternoon, total: morning + afternoon };
        }),
      })));
      setCustomers(prev => prev.map(c => c.id === cust.id ? profile : c));
    }
    setDrafts(prev => prev.filter(d => d.id !== draftId));
    pushAudit(
      targetDraft.ai_action === 'ESCALATE_OWNER' ? 'ESCALATE_RESOLVED' : 'HITL_APPROVE',
      `Tinjauan – ${custName}`,
      actions.map(item => [resolutions[item.urgent_resolution] || actionLabels[item.action], item.note].filter(Boolean).join(' – ')).join(', '),
    );
    setSelectedDraftId(null, { replace: true });
    showToast(`Keputusan untuk ${custName} berhasil disimpan.`, 'success');
  }

  // Refresh after a conflict too: the refused change means this screen is out of date.
  async function saveAndRefresh(request, fallback) {
    try {
      await request();
      await hydrateFromBackend();
    } catch (err) {
      if (err?.response?.status === 409) await hydrateFromBackend();
      const msg = extractApiError(err, fallback);
      showToast(msg, 'error');
      throw new Error(msg);
    }
  }

  async function handleRejectDraft(draftId) {
    const targetDraft = drafts.find((d) => d.id === draftId);
    const cust = customers.find((c) => c.id === targetDraft?.customer_id);
    const custName = cust?.full_name || targetDraft?.chat_key || 'Pelanggan';

    if (!isPreviewMode) {
      await saveAndRefresh(() => api.rejectHitlDraft(draftId), 'Gagal menolak draf.');
    } else {
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      pushAudit('HITL_REJECT', `Draf Ditolak – ${custName}`, 'Chat diarsipkan tanpa perubahan daftar masak.');
    }
    setSelectedDraftId(null, { replace: true });
    showToast(`Draf ${custName} diarsipkan tanpa mengubah daftar masak.`, 'info');
  }

  async function handleLinkCustomer(draftId, { full_name, phone }) {
    const normalized = normalizePhone(phone);
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.linkHitlCustomer(draftId, { full_name, phone: normalized }), 'Gagal menautkan pelanggan.');
    } else {
      const newId = `cust-${Date.now()}`;
      setCustomers((prev) => [
        {
          id: newId,
          full_name,
          phone: normalized,
          dorm_cluster: 'A1',
          room_detail: 'Belum diisi',
          package_name: 'Belum berlangganan',
          remaining_quota: 0,
          dietary_notes: '',
          allergens: [],
          is_active: true,
        },
        ...prev,
      ]);
      setDrafts((prev) => prev.map((d) => (d.id === draftId ? { ...d, customer_id: newId, version: d.version + 1 } : d)));
    }
    showToast(`Pelanggan ${full_name} berhasil ditautkan.`, 'success');
  }

  async function handleRetryParseDraft(draftId) {
    if (!isPreviewMode) return;
    await new Promise((resolve) => window.setTimeout(resolve, 450));
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === draftId
          ? {
              ...d,
              status: 'DRAFT_PENDING',
              group: 'decision',
              ai_action: 'APPLY_SKIP',
              action_title: 'Skip Sore (Hasil Parse Ulang)',
              summary_line: 'Besok sore skip – Siap ditinjau Admin',
              has_retry: false,
            }
          : d,
      ),
    );
    showToast('Draf berhasil diproses ulang dan dipindahkan ke Draf Menunggu Keputusan.', 'success');
  }

  async function handleUpdateConfig(partialPatch) {
    const prevConfig = config;
    const nextConfig = { ...config, ...partialPatch };
    const recipientChange = 'payment_notification_phone' in partialPatch;
    if (isPreviewMode || !recipientChange) setConfig(nextConfig);
    if (!isPreviewMode) {
      try {
        const res = await api.updateConfig(cleanConfigPayload(partialPatch));
        if (recipientChange && res.data?.payment_notification_phone !== partialPatch.payment_notification_phone) {
          throw new Error('Nomor penerima belum tersimpan.');
        }
        if (res.data) setConfig((prev) => ({ ...prev, ...res.data }));
      } catch (err) {
        if (!recipientChange) setConfig(prevConfig);
        const msg = extractApiError(err, 'Gagal menyimpan konfigurasi.');
        showToast(msg, 'error');
        throw new Error(msg);
      }
    }
    showToast(recipientChange ? 'Penerima notifikasi pembayaran diperbarui.' : 'Pengaturan operasional bot diperbarui.', 'success');
  }

  async function handleRequestPairCode(phoneRaw) {
    if (!isPreviewMode) {
      try {
        const { data } = await api.requestWaPairCode(phoneRaw);
        if (!data?.code) throw new Error('Kode pairing tidak diterima. Coba lagi.');
        return data.code;
      } catch (err) {
        throw new Error(extractApiError(err, 'Gagal meminta kode pairing WhatsApp.'));
      }
    }
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    return 'NMRM-2026';
  }

  async function handleRefreshWaStatus() {
    if (!isPreviewMode) {
      const [st, qr] = await Promise.allSettled([api.getWaStatus(), api.getWaQr()]);
      setWaQrData(qr.status === 'fulfilled' && qr.value.data?.data ? qr.value.data : null);
      setWaUnavailable(st.status !== 'fulfilled');
      if (st.status === 'fulfilled') {
        setConfig((prev) => ({ ...prev, wa_status: st.value.data }));
        showToast('Status WAHA diperbarui.', 'info');
      } else {
        showToast(extractApiError(st.reason, 'Status WhatsApp gagal dimuat.'), 'error');
      }
      return;
    }
    setConfig((prev) => ({
      ...prev,
      wa_status:
        prev.wa_status?.status === 'WORKING'
          ? { status: 'SCAN_QR_CODE', me_phone: null }
          : { status: 'WORKING', me_phone: '6281200001234' },
    }));
    showToast('Status WAHA diperbarui (simulasi pratinjau).', 'info');
  }

  async function handleChangeDeliveryStatus(deliveryId, status) {
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.updateDeliveryStatus(deliveryId, { status }), 'Gagal mengubah status pengantaran.');
    } else {
      const prevRow = manifestDeliveries.find((r) => r.id === deliveryId);
      setManifestDeliveries((prev) =>
        prev.map((row) => (row.id === deliveryId ? { ...row, status } : row)),
      );
      if (prevRow && prevRow.status !== status) {
        const delta =
          status === 'SCHEDULED' && prevRow.status !== 'SCHEDULED'
            ? 1
            : prevRow.status === 'SCHEDULED' && status !== 'SCHEDULED'
              ? -1
              : 0;
        if (!prevRow.delivery_date || prevRow.delivery_date === PREVIEW_TODAY_ISO) {
          setTodayStats((prev) => ({
            ...prev,
            [prevRow.session]: Math.max(0, prev[prevRow.session] + delta),
            skipsApproved: Math.max(0, prev.skipsApproved + Number(status === 'SKIPPED') - Number(prevRow.status === 'SKIPPED')),
          }));
        }
        pushAudit(
          'ADMIN_MANUAL',
          `Override Manifest – ${prevRow.full_name}`,
          `Status sesi ${prevRow.session === 'morning' ? 'Pagi' : 'Sore'} diubah ke ${status}`,
        );
      }
    }
    showToast(`Status pengantaran diperbarui ke ${status}.`, 'success');
  }

  async function handleFinalizeSession(date, session) {
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.finalizeSession({ date, session }), 'Gagal memfinalisasi sesi.');
    } else {
      setManifestDeliveries((prev) =>
        prev.map((row) =>
          row.session === session &&
          (!row.delivery_date || row.delivery_date === date) &&
          row.status === 'SCHEDULED'
            ? { ...row, status: 'DELIVERED' }
            : row,
        ),
      );
      if (date === PREVIEW_TODAY_ISO) {
        setTodayStats((prev) => ({ ...prev, [session]: 0 }));
      }
      pushAudit(
        'SESSION_FINALIZE',
        `Finalisasi Sesi ${session === 'morning' ? 'Pagi' : 'Sore'}`,
        `Seluruh porsi SCHEDULED pada ${date} ditandai DELIVERED.`,
      );
    }
    showToast(`Sesi ${session === 'morning' ? 'Pagi' : 'Sore'} selesai ditandai terkirim.`, 'success');
  }

  async function handleAddCustomer(newCust) {
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.createCustomer(newCust), 'Gagal menambahkan pelanggan.');
    } else {
      setCustomers((prev) => [
        {
          id: `cust-${Date.now()}`,
          ...newCust,
          phone: normalizePhone(newCust.phone),
          package_name: 'Belum berlangganan',
          remaining_quota: 0,
          is_active: true,
        },
        ...prev,
      ]);
      pushAudit('CUSTOMER_ADD', `Pelanggan Baru – ${newCust.full_name}`, `${newCust.dorm_cluster} – ${newCust.room_detail}`);
    }
    showToast(`Pelanggan ${newCust.full_name} berhasil ditambahkan.`, 'success');
  }

  async function handleEditCustomer(customerId, patch) {
    const payload = {
      ...patch,
      phone: patch.phone ? normalizePhone(patch.phone) : undefined,
    };
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.updateCustomer(customerId, payload), 'Gagal memperbarui data pelanggan.');
    } else {
      setCustomers((prev) =>
        prev.map((c) => (c.id === customerId ? { ...c, ...payload } : c)),
      );
      pushAudit(
        'CUSTOMER_EDIT',
        `Perbarui Pelanggan – ${patch.full_name || customerId}`,
        `${patch.dorm_cluster || ''} ${patch.room_detail || ''}`.trim(),
      );
    }
    showToast(`Data ${patch.full_name || 'pelanggan'} diperbarui.`, 'success');
  }

  async function handleApproveSub(subId) {
    const sub = pendingSubs.find((s) => s.id === subId);
    if (!sub) return;
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.approveSubscription(subId), 'Gagal menyetujui langganan.');
    } else {
      setPendingSubs((prev) => prev.filter((s) => s.id !== subId));
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === sub.customer_id
            ? {
                ...c,
                package_name: sub.package_name,
                remaining_quota: c.remaining_quota + sub.total_meals,
              }
            : c,
        ),
      );
      pushAudit(
        'SUBSCRIPTION',
        `Langganan Diaktifkan – ${sub.customer_name}`,
        `${sub.package_name} (+${sub.total_meals} porsi dijadwalkan)`,
      );
    }
    showToast(`Langganan ${sub.customer_name} aktif (+${sub.total_meals} porsi).`, 'success');
  }

  async function handleRejectSub(subId, decision) {
    const sub = pendingSubs.find((s) => s.id === subId);
    if (!isPreviewMode) {
      await saveAndRefresh(() => api.rejectSubscription(subId, decision), 'Gagal menolak pengajuan langganan.');
    } else {
      setPendingSubs((prev) => prev.filter((s) => s.id !== subId));
      if (sub) {
        pushAudit('SUBSCRIPTION_REJECT', `Pengajuan Ditolak – ${sub.customer_name}`, sub.package_name);
      }
    }
    showToast(decision?.allow_reupload ? 'Pelanggan dapat mengunggah ulang bukti.' : 'Pengajuan langganan ditolak.', 'info');
  }

  // Student Portal Mutations (live API when connected, conserving COUNT(SCHEDULED) per ADR-09)
  async function changeSchedule(request, fallback) {
    try {
      await request();
    } catch (err) {
      if (err?.response?.status === 409) await hydrateStudentDashboard().catch(() => {});
      throw new Error(extractApiError(err, fallback));
    }
    await hydrateStudentDashboard().catch(() => {
      throw new Error('Perubahan sudah tersimpan. Muat ulang halaman untuk melihat jadwal terbaru.');
    });
  }

  async function handleStudentSkip(deliveryId) {
    if (!isPreviewMode) {
      return changeSchedule(() => api.createStudentSkip({ delivery_id: deliveryId }), 'Gagal mengajukan skip.');
    }
    setStudentData((prev) => {
      const updated = prev.deliveries.map((d) =>
        d.id === deliveryId ? { ...d, status: 'SKIPPED' } : d,
      );
      const tail = nextDeliverySlot(updated);
      return {
        ...prev,
        deliveries: [
          ...updated,
          { id: Date.now(), delivery_date: tail.delivery_date, session: tail.session, status: 'SCHEDULED' },
        ],
      };
    });
  }

  async function handleStudentCancelSkip(deliveryId) {
    if (!isPreviewMode) {
      return changeSchedule(() => api.cancelStudentSkip(deliveryId), 'Gagal membatalkan skip.');
    }
    setStudentData((prev) => {
      const scheduled = prev.deliveries.filter((d) => d.status === 'SCHEDULED');
      const tail = scheduled[scheduled.length - 1];
      if (!tail || tail.id === deliveryId) return prev;
      return {
        ...prev,
        deliveries: prev.deliveries
          .filter((d) => d.id !== tail.id)
          .map((d) => (d.id === deliveryId ? { ...d, status: 'SCHEDULED' } : d)),
      };
    });
  }

  async function handleStudentStartCheckout(pkg) {
    if (!isPreviewMode) {
      try {
        const res = await api.createStudentSubscription({ package_id: pkg.id });
        const sub = res.data?.subscription;
        if (!sub?.id) throw new Error('Respons server tidak lengkap.');
        await hydrateStudentDashboard().catch(() => {}); // the checkout loads its own data
        navigate(`/order?checkout=${encodeURIComponent(sub.id)}`);
        return;
      } catch (err) {
        const code = err?.response?.data?.error?.code;
        throw Object.assign(new Error(extractApiError(err, 'Gagal membuka halaman checkout.')), { code });
      }
    }
    const existing = (studentData.pending_subscriptions || []).find(
      (item) => item.package_id === pkg.id && (!item.payment_status || item.payment_status === 'UNPAID'),
    );
    if (existing) {
      navigate(`/order?checkout=${encodeURIComponent(existing.id)}`);
      return;
    }
    const id = `sub-req-${Date.now()}`;
    const refCode = `NMR-${todayWibIso().replaceAll('-', '')}-PRV${String(Date.now()).slice(-1)}`;
    const nextPending = {
      id,
      customer_id: studentData.profile.id,
      customer_name: studentData.profile.full_name,
      dorm_cluster: studentData.profile.dorm_cluster,
      package_id: pkg.id,
      package_code: pkg.code,
      package_name: pkg.name,
      total_meals: pkg.meals_included,
      amount_idr: pkg.price_idr,
      price_idr: pkg.price_idr,
      reference_code: refCode,
      payment_method: 'QRIS',
      payment_status: 'UNPAID',
      has_proof: false,
      customer_note: '',
      status: 'PENDING_PAYMENT',
      start_date: todayWibIso(),
      created_at: `Hari ini ${nowWibTime()} WIB`,
    };
    setStudentData((prev) => ({
      ...prev,
      pending_subscriptions: [nextPending, ...(prev.pending_subscriptions || [])],
    }));
    setPendingSubs((prev) => [nextPending, ...prev]);
    navigate(`/order?checkout=${encodeURIComponent(id)}`);
  }

  function handlePreviewCheckoutUpdate(updated) {
    setStudentData((prev) => ({
      ...prev,
      pending_subscriptions: (prev.pending_subscriptions || []).map((row) =>
        row.id === updated.id ? { ...row, ...updated } : row,
      ),
    }));
    setPendingSubs((prev) => prev.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)));
  }

  function handlePreviewCheckoutCancel(subId) {
    setStudentData((prev) => ({
      ...prev,
      pending_subscriptions: (prev.pending_subscriptions || []).filter((row) => row.id !== subId),
    }));
    setPendingSubs((prev) => prev.filter((row) => row.id !== subId));
  }

  async function handleStudentProfileUpdate(patch) {
    if (!isPreviewMode) {
      try {
        const { data } = await api.updateStudentProfile(patch);
        setStudentData((prev) => ({ ...prev, profile: data.profile }));
        return;
      } catch (err) {
        throw new Error(extractApiError(err, 'Gagal memperbarui profil.'));
      }
    }
    setStudentData((prev) => ({
      ...prev,
      profile: { ...prev.profile, ...patch },
    }));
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

  if (uiState === 'loading' || routeMismatch) {
    if (!showSlowLoader || routeMismatch) {
      return <main className="entry min-h-dvh" aria-busy="true" />;
    }
    return (
      <main className="entry min-h-dvh grid place-items-center p-5 text-sm font-semibold text-[#73554a]" role="status">
        Memeriksa sesi…
      </main>
    );
  }
  if (uiState === 'error') {
    return (
      <main className="min-h-dvh flex flex-col items-center justify-center gap-4 p-5 text-center">
        <p role="alert">Portal belum dapat dimuat. Periksa koneksimu.</p>
        <button className="btn-primary-blue" onClick={hydrateFromBackend}>Coba lagi</button>
        <button className="btn-ghost" onClick={() => navigate('/')}>Beranda</button>
      </main>
    );
  }
  if (!isPreviewMode && !currentUser) {
    return <SignInPage adminLogin={Boolean(paymentLink)} onAuthenticated={handleAuthenticated} onBack={() => navigate('/')} packageCode={pkgCode} packages={packages}
      notice={sessionExpired ? 'Sesimu berakhir. Silakan masuk lagi.' : ''} />;
  }

  const banner = toast || (outdated && {
    message: connectionLost ? 'Koneksi terputus. Menampilkan data terakhir.' : 'Sebagian data gagal dimuat dan mungkin belum terbaru.',
    tone: 'error',
  });
  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        pendingCount={drafts.length}
        portalMode={portalMode}
        onTogglePortalMode={() => navigate(path === '/order' ? '/admin' : '/order')}
        isPreviewMode={isPreviewMode}
      >
        {portalMode === 'student' ? (
          checkoutId ? (
            <CheckoutPage
              key={checkoutId}
              checkoutId={checkoutId}
              packages={packages}
              studentData={studentData}
              isPreviewMode={isPreviewMode}
              onBack={(notice) => {
                setStudentInitialTab('packages');
                setStudentNotice(notice || null);
                navigate('/order');
              }}
              onGoProfile={() => {
                setStudentInitialTab('profile');
                setStudentNotice(null);
                navigate('/order');
              }}
              onGoSchedule={() => {
                setStudentInitialTab('calendar');
                setStudentNotice(null);
                navigate('/order');
              }}
              onSaveProfile={handleStudentProfileUpdate}
              onPreviewUpdate={handlePreviewCheckoutUpdate}
              onPreviewCancel={handlePreviewCheckoutCancel}
              onRefreshDashboard={hydrateStudentDashboard}
            />
          ) : (
            <StudentPortalPage
              key={`${pkgCode || 'order'}:${studentInitialTab || 'default'}:${studentNotice || ''}`}
              studentData={studentData}
              packages={packages}
              initialPackageCode={pkgCode}
              initialTab={studentInitialTab}
              initialNotice={studentNotice}
              pendingSubscriptions={studentData.pending_subscriptions || []}
              catalogError={catalogError}
              onRetryCatalog={hydrateFromBackend}
              isPreviewMode={isPreviewMode}
              onLogout={handleLogout}
              onBackToLanding={() => navigate('/')}
              onBackToAdmin={() => navigate('/admin')}
              onSkipDelivery={handleStudentSkip}
              onCancelSkip={handleStudentCancelSkip}
              onStartCheckout={handleStudentStartCheckout}
              onOpenCheckout={(id) => {
                setStudentNotice(null);
                navigate(`/order?checkout=${encodeURIComponent(id)}`);
              }}
              onUpdateProfile={handleStudentProfileUpdate}
            />
          )
        ) : selectedDraft ? (
          <DraftDetailPage
            key={selectedDraft.id + ':' + selectedDraft.version}
            draft={selectedDraft}
            deliveries={isPreviewMode ? manifestDeliveries.filter(row => row.customer_id === selectedDraft.customer_id)
              .map(row => ({ date: row.delivery_date, session: row.session, status: row.status })) : selectedDraft.delivery_options}
            customer={selectedCustomer}
            todayStats={todayStats}
            packages={packages}
            isPreviewMode={isPreviewMode}
            onBack={() => setSelectedDraftId(null)}
            onApprove={handleApproveDraft}
            onReject={handleRejectDraft}
            onLinkCustomer={handleLinkCustomer}
          />
        ) : activeTab === 'home' ? (
          <HomePage
            pendingSubs={pendingSubs}
            paymentsUnavailable={paymentsUnavailable}
            queueUnavailable={missing.queue}
            todayUnavailable={missing.today}
            onOpenPayments={() => {
              navigate(buildAdminUrl({ tab: 'customers', sub: 'subscriptions' }));
            }}
            drafts={drafts}
            customers={customers}
            weeklyLoad={weeklyLoad}
            buildings={(previewStats ?? todayStats).buildings}
            todayStats={todayStats}
            auditLogs={auditLogs}
            analyticsOverview={isPreviewMode ? INITIAL_ANALYTICS_OVERVIEW : analyticsOverview}
            isPreviewMode={isPreviewMode}
            currentUser={currentUser}
            sseStatus={sseStatus}
            uiState={uiState}
            onRetryLoad={hydrateFromBackend}
            onOpenQueue={() => handleSelectTab('queue')}
            onOpenDraft={(id) => {
              navigate(buildAdminUrl({ tab: 'queue', draftId: id }));
            }}
            onOpenManifest={(date) => {
              const targetDate = date || (isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso());
              setManifestDate(targetDate);
              navigate(buildAdminUrl({ tab: 'manifest', date: targetDate }));
            }}
            onOpenAnalytics={() => {
              navigate(buildAdminUrl({ tab: 'customers', sub: 'analytics' }));
            }}
            onOpenLanding={() => navigate('/')}
            onOpenStudentPortal={() => navigate('/order')}
            onLogout={handleLogout}
          />
        ) : activeTab === 'queue' ? (
          <QueuePage
            onBack={() => handleSelectTab('home')}
            drafts={drafts}
            customers={customers}
            auditLogs={auditLogs}
            isPreviewMode={isPreviewMode}
            uiState={missing.queue ? 'error' : uiState}
            onRetryLoad={hydrateFromBackend}
            onSelectDraft={(id) => setSelectedDraftId(id)}
            onRetryParseDraft={handleRetryParseDraft}
          />
        ) : activeTab === 'manifest' ? (
          <ManifestPage
            onBack={() => handleSelectTab('home')}
            date={manifestDate || (isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso())}
            deliveries={manifestDeliveries}
            isPreviewMode={isPreviewMode}
            uiState={uiState}
            dayState={isPreviewMode ? 'ready' : manifestLoad.failed ? 'error' : manifestLoad.date === manifestDate ? 'ready' : 'loading'}
            onRetryLoad={() => setManifestLoad((prev) => ({ ...prev, attempt: prev.attempt + 1 }))}
            onChangeDate={(nextDate) => {
              setManifestDate(nextDate);
              navigate(buildAdminUrl({ tab: 'manifest', date: nextDate }), { replace: true });
            }}
            onChangeDeliveryStatus={handleChangeDeliveryStatus}
            onFinalizeSession={handleFinalizeSession}
          />
        ) : activeTab === 'customers' ? (
          <Suspense
            fallback={
              <div className="surface-card p-6 text-sm text-[#5C3A2E]" role="status">
                Memuat halaman pelanggan dan grafik analitik...
              </div>
            }
          >
            <CustomersAnalyticsPage
              onBack={() => handleSelectTab('home')}
              key={customersSubTab}
              initialSubTab={customersSubTab}
              onChangeSubTab={(sub) => navigate(buildAdminUrl({ tab: 'customers', sub }))}
              paymentLink={paymentLink}
              clearPaymentLink={clearPaymentLink}
              paymentsUnavailable={paymentsUnavailable}
              customers={customers}
              pendingSubs={pendingSubs}
              isPreviewMode={isPreviewMode}
              uiState={missing.customers ? 'error' : uiState}
              onRetryLoad={hydrateFromBackend}
              onAddCustomer={handleAddCustomer}
              onEditCustomer={handleEditCustomer}
              onApproveSub={handleApproveSub}
              onRejectSub={handleRejectSub}
            />
          </Suspense>
        ) : (
          <AgenticSettingsPage
            onBack={() => handleSelectTab('home')}
            config={config}
            waQrData={waQrData}
            waUnavailable={waUnavailable}
            isPreviewMode={isPreviewMode}
            onUpdateConfig={handleUpdateConfig}
            onRequestPairCode={handleRequestPairCode}
            onRefreshWaStatus={handleRefreshWaStatus}
          />
        )}
      </AppShell>

      {/* Global Toast Notification */}
      {banner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,420px)] px-4 py-3 rounded-2xl shadow-lg text-sm font-bold text-white flex items-center justify-between gap-3"
          style={{
            backgroundColor:
              banner.tone === 'error'
                ? '#991B1B'
                : banner.tone === 'success'
                  ? '#2B0602'
                  : '#851827',
          }}
        >
          <span>{banner.message}</span>
          {toast && <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs font-extrabold text-[#FCE130] shrink-0 px-2 py-1 rounded-lg hover:bg-white/10"
          >
            Tutup
          </button>}
          {!toast && <button
            type="button"
            onClick={hydrateFromBackend}
            className="text-xs font-extrabold text-[#FCE130] shrink-0 px-2 py-1 rounded-lg hover:bg-white/10"
          >
            Coba lagi
          </button>}
        </div>
      )}
    </>
  );
}
