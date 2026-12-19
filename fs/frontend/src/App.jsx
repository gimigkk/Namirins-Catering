import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/AppShell.jsx';
import { LandingPage } from './pages/landing/LandingPage.jsx';
import { HomePage } from './pages/admin/HomePage.jsx';
import { QueuePage } from './pages/admin/QueuePage.jsx';
import { DraftDetailPage } from './pages/admin/DraftDetailPage.jsx';
import { AgenticSettingsPage } from './pages/admin/AgenticSettingsPage.jsx';
import { ManifestPage } from './pages/admin/ManifestPage.jsx';
import { StudentPortalPage } from './pages/student/StudentPortalPage.jsx';
import { AuthModal } from './pages/auth/AuthModal.jsx';
import { useRoute } from './lib/router.js';

const CustomersAnalyticsPage = lazy(() =>
  import('./pages/admin/CustomersAnalyticsPage.jsx').then((m) => ({
    default: m.CustomersAnalyticsPage,
  })),
);
import { api, extractApiError, normalizePhone, subscribeAdminStream } from './lib/api.js';
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_CONFIG,
  INITIAL_CUSTOMERS,
  INITIAL_DS_FORECAST,
  INITIAL_DS_SKIP_METRICS,
  INITIAL_HITL_DRAFTS,
  INITIAL_MANIFEST_DELIVERIES,
  INITIAL_PACKAGES,
  INITIAL_PENDING_SUBS,
  INITIAL_STUDENT_DASHBOARD,
  INITIAL_WEEKLY_LOAD,
} from './data/previewData.js';

function nowWibTime() {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

function todayWibIso() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatAuditTimestamp(raw) {
  if (!raw) return '';
  if (typeof raw === 'string' && raw.endsWith('WIB')) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return String(raw);
  const datePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
  }).format(parsed);
  const timePart = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(parsed);
  return `${datePart} · ${timePart} WIB`;
}

function computeStatsFromDeliveries(rows) {
  let lunch = 0;
  let dinner = 0;
  let skipsApproved = 0;
  (rows || []).forEach((row) => {
    if (row.status === 'SCHEDULED') {
      if (row.session === 'lunch') lunch += 1;
      else if (row.session === 'dinner') dinner += 1;
    } else if (row.status === 'SKIPPED') {
      skipsApproved += 1;
    }
  });
  return { lunch, dinner, skipsApproved };
}

function cleanConfigPayload(cfg) {
  const payload = {};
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
      lunch: cfg.today_menu.lunch ?? '',
      dinner: cfg.today_menu.dinner ?? '',
    };
  }
  if (typeof cfg.sop_faq === 'string') payload.sop_faq = cfg.sop_faq;
  if (cfg.wa_status && cfg.wa_status.status) {
    payload.wa_status = {
      session: cfg.wa_status.session || 'default',
      status: cfg.wa_status.status,
      me_phone: cfg.wa_status.me_phone || null,
      detail: cfg.wa_status.detail ?? null,
    };
  }
  return payload;
}

function cleanOverridePayload(op) {
  const out = {};
  if (op.action) out.action = op.action;
  if (op.urgent_resolution) out.urgent_resolution = op.urgent_resolution;
  if (Array.isArray(op.target_slots) && op.target_slots.length > 0) {
    out.target_slots = op.target_slots.filter((s) => s.date && s.session);
  }
  if (typeof op.compensation_quota === 'number' && op.compensation_quota >= 0) {
    out.compensation_quota = op.compensation_quota;
  }
  if (op.dietary_notes !== undefined) out.dietary_notes = op.dietary_notes;
  if (Array.isArray(op.allergens)) out.allergens = op.allergens.filter(Boolean);
  if (op.package_id) out.package_id = op.package_id;
  if (op.note !== undefined) out.note = op.note;
  return out;
}

function nextDeliverySlot(deliveries) {
  const scheduled = deliveries
    .filter((d) => d.status === 'SCHEDULED')
    .sort((a, b) => a.delivery_date.localeCompare(b.delivery_date));
  const last = scheduled[scheduled.length - 1];
  if (!last) return { delivery_date: '2026-12-23', session: 'lunch' };
  if (last.session === 'lunch') {
    return { delivery_date: last.delivery_date, session: 'dinner' };
  }
  const d = new Date(`${last.delivery_date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1); // Skip Sunday (delivery_days 1..6)
  return { delivery_date: d.toISOString().slice(0, 10), session: 'lunch' };
}

export default function App() {
  const { path, pkgCode, navigate } = useRoute();
  const portalMode = path === '/order' ? 'student' : 'admin';

  const [activeTab, setActiveTab] = useState('home'); // 'home' | 'queue' | 'customers' | 'settings'
  const [selectedDraftId, setSelectedDraftId] = useState(null);
  const [manifestDate, setManifestDate] = useState(null);
  const [customersSubTab, setCustomersSubTab] = useState('customers');
  const [authOpen, setAuthOpen] = useState(false);

  // Sync document title with active route (R-39)
  useEffect(() => {
    if (path === '/') {
      document.title = 'Namirims Catering · Katering Harian Mahasiswa IPB Dramaga';
    } else if (path === '/order') {
      document.title = 'Portal Pesan & Skip · Namirims Catering';
    } else {
      document.title = 'Portal Dapur · Namirims Catering';
    }
  }, [path]);

  const [isPreviewMode, setIsPreviewMode] = useState(true);
  const [currentUser, setCurrentUser] = useState(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [sseStatus, setSseStatus] = useState('offline');
  const [uiState, setUiState] = useState('ready'); // 'loading' | 'ready' | 'error'
  const [toast, setToast] = useState(null);

  // Core Operational State
  const [packages, setPackages] = useState(INITIAL_PACKAGES);
  const [customers, setCustomers] = useState(INITIAL_CUSTOMERS);
  const [drafts, setDrafts] = useState(INITIAL_HITL_DRAFTS);
  const [weeklyLoad] = useState(INITIAL_WEEKLY_LOAD);
  const [todayStats, setTodayStats] = useState({ lunch: 48, dinner: 38, skipsApproved: 6 });
  const [manifestDeliveries, setManifestDeliveries] = useState(INITIAL_MANIFEST_DELIVERIES);
  const [pendingSubs, setPendingSubs] = useState(INITIAL_PENDING_SUBS);
  const [config, setConfig] = useState(INITIAL_CONFIG);
  const [waQrData, setWaQrData] = useState(null);
  const [auditLogs, setAuditLogs] = useState(INITIAL_AUDIT_LOGS);
  const [forecastData, setForecastData] = useState(INITIAL_DS_FORECAST);
  const [skipMetricsData, setSkipMetricsData] = useState(INITIAL_DS_SKIP_METRICS);
  const [studentData, setStudentData] = useState(INITIAL_STUDENT_DASHBOARD);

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
      });
    }
  }, []);

  const hydrateFromBackend = useCallback(async () => {
    try {
      await api.getHealth();
      setIsPreviewMode(false);

      // Load public packages immediately
      const pkgRes = await api.getPackages().catch(() => null);
      if (Array.isArray(pkgRes?.data?.packages)) {
        setPackages(pkgRes.data.packages);
      }

      // Check existing HttpOnly cookie session
      let user = null;
      try {
        const meRes = await api.getMe();
        user = meRes.data?.user ?? null;
      } catch (err) {
        if (err?.response?.status === 401) {
          setCurrentUser(null);
          setAuthRequired(true);
          setUiState('ready');
          return;
        }
        throw err;
      }

      setCurrentUser(user);
      setAuthRequired(false);

      if (user?.role === 'STUDENT') {
        await hydrateStudentDashboard();
        setUiState('ready');
        return;
      }

      const todayIso = todayWibIso();
      const [hitlRes, manifestRes, custRes, subRes, cfgRes, logRes, fcRes, skipRes] =
        await Promise.allSettled([
          api.getHitlQueue(),
          api.getManifest(todayIso),
          api.getCustomers(),
          api.getSubscriptions(),
          api.getConfig(),
          api.getAuditLogs(50),
          api.getDemandForecast(7),
          api.getSkipMetrics(),
        ]);

      if (hitlRes.status === 'fulfilled' && Array.isArray(hitlRes.value.data?.drafts)) {
        const openDrafts = hitlRes.value.data.drafts.filter(
          (d) => d.status === 'DRAFT_PENDING' || d.status === 'PROCESSING_DEGRADED',
        );
        setDrafts(openDrafts);
      }
      if (manifestRes.status === 'fulfilled' && Array.isArray(manifestRes.value.data?.deliveries)) {
        const rows = manifestRes.value.data.deliveries;
        setManifestDeliveries(rows);
        setTodayStats(computeStatsFromDeliveries(rows));
      }
      if (custRes.status === 'fulfilled' && Array.isArray(custRes.value.data?.customers)) {
        setCustomers(custRes.value.data.customers);
      }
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
            timestamp: formatAuditTimestamp(log.timestamp),
          })),
        );
      }
      if (fcRes.status === 'fulfilled' && Array.isArray(fcRes.value.data?.rows)) {
        setForecastData(fcRes.value.data);
      }
      if (skipRes.status === 'fulfilled' && Array.isArray(skipRes.value.data?.rows)) {
        setSkipMetricsData(skipRes.value.data);
      }
      setUiState('ready');
    } catch {
      // Backend offline -> stay cleanly in preview mode with zero console clutter
      setIsPreviewMode(true);
      setAuthRequired(false);
      setUiState('ready');
    }
  }, [hydrateStudentDashboard]);

  useEffect(() => {
    // Public landing page renders statically without blocking on API health
    if (path === '/') return;
    hydrateFromBackend();
  }, [path, hydrateFromBackend]);

  // Auto-open OTP Auth modal when navigating to /order?pkg=... against live API while unauthenticated
  useEffect(() => {
    if (path === '/order' && !isPreviewMode && authRequired) {
      setAuthOpen(true);
    }
  }, [path, isPreviewMode, authRequired]);

  // Realtime SSE stream when authenticated as Admin against live backend
  useEffect(() => {
    if (path !== '/admin' || isPreviewMode || authRequired || currentUser?.role !== 'ADMIN') {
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
  }, [path, isPreviewMode, authRequired, currentUser, hydrateFromBackend]);

  // Refetch manifest when viewing a specific date against live backend
  useEffect(() => {
    if (isPreviewMode || !manifestDate || currentUser?.role !== 'ADMIN') return;
    api
      .getManifest(manifestDate)
      .then((res) => {
        if (Array.isArray(res.data?.deliveries)) {
          setManifestDeliveries(res.data.deliveries);
        }
      })
      .catch(() => {});
  }, [isPreviewMode, manifestDate, currentUser]);

  const selectedDraft = useMemo(
    () => drafts.find((d) => d.id === selectedDraftId) || null,
    [drafts, selectedDraftId],
  );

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

  function handleSelectTab(tab) {
    setActiveTab(tab);
    setSelectedDraftId(null);
    if (tab === 'manifest') {
      setManifestDate((prev) => prev || (isPreviewMode ? '2026-11-02' : todayWibIso()));
    } else {
      setManifestDate(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleApproveDraft(draftId, payload) {
    const targetDraft = drafts.find((d) => d.id === draftId);
    if (!targetDraft) return;
    const cust = customers.find((c) => c.id === targetDraft.customer_id);
    const custName = cust?.full_name || targetDraft.chat_key;

    if (!isPreviewMode) {
      try {
        await api.approveHitlDraft(draftId, {
          expected_version: payload.expected_version,
          override_payload: cleanOverridePayload(payload.override_payload || {}),
          send_receipt: payload.send_receipt,
        });
        await hydrateFromBackend();
        setSelectedDraftId(null);
        showToast(`Draf ${custName} disetujui dan tersimpan.`, 'success');
        return;
      } catch (err) {
        if (err?.response?.status === 409 && err?.response?.data?.latest_draft) {
          const latest = err.response.data.latest_draft;
          setDrafts((prev) => prev.map((d) => (d.id === draftId ? { ...d, ...latest } : d)));
          throw new Error(
            'Pesan baru masuk saat meninjau draf. Versi terbaru telah dimuat, silakan tinjau ulang.',
          );
        }
        throw new Error(extractApiError(err, 'Gagal menyetujui draf.'));
      }
    }

    // Preview mode deterministic state mutation
    const { override_payload: op, impact } = payload;
    if (impact?.manifestDelta) {
      setTodayStats((prev) => ({
        ...prev,
        lunch: Math.max(0, prev.lunch + impact.manifestDelta),
        skipsApproved:
          op.action === 'APPLY_SKIP'
            ? prev.skipsApproved + 1
            : op.action === 'CANCEL_SKIP'
              ? Math.max(0, prev.skipsApproved - 1)
              : prev.skipsApproved,
      }));
    }

    if (cust) {
      setCustomers((prev) =>
        prev.map((c) => {
          if (c.id !== cust.id) return c;
          return {
            ...c,
            remaining_quota: Math.max(0, c.remaining_quota + (impact?.quotaDelta || 0)),
            allergens: op.allergens ?? c.allergens,
            dietary_notes: op.dietary_notes ?? c.dietary_notes,
          };
        }),
      );
    }

    setDrafts((prev) => prev.filter((d) => d.id !== draftId));
    pushAudit(
      targetDraft.ai_action === 'ESCALATE_OWNER' ? 'ESCALATE_RESOLVED' : 'HITL_APPROVE',
      `${targetDraft.action_title || targetDraft.title} · ${custName}`,
      op.note || 'Disetujui oleh Admin Dapur',
    );
    setSelectedDraftId(null);
    showToast(`Keputusan untuk ${custName} berhasil disimpan.`, 'success');
  }

  async function handleRejectDraft(draftId) {
    const targetDraft = drafts.find((d) => d.id === draftId);
    const cust = customers.find((c) => c.id === targetDraft?.customer_id);
    const custName = cust?.full_name || targetDraft?.chat_key || 'Pelanggan';

    if (!isPreviewMode) {
      await api.rejectHitlDraft(draftId);
      await hydrateFromBackend();
    } else {
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      pushAudit('HITL_REJECT', `Draf Ditolak · ${custName}`, 'Chat diarsipkan tanpa mutasi manifes.');
    }
    setSelectedDraftId(null);
    showToast(`Draf ${custName} diarsipkan tanpa mengubah manifes.`, 'info');
  }

  async function handleLinkCustomer(draftId, { full_name, phone }) {
    const normalized = normalizePhone(phone);
    if (!isPreviewMode) {
      await api.linkHitlCustomer(draftId, { full_name, phone: normalized });
      await hydrateFromBackend();
    } else {
      const newId = `cust-${Date.now()}`;
      setCustomers((prev) => [
        {
          id: newId,
          full_name,
          phone: normalized,
          dorm_cluster: 'Asrama IPB',
          room_detail: 'Belum diisi',
          package_name: 'Belum berlangganan',
          remaining_quota: 0,
          dietary_notes: '',
          allergens: [],
          is_active: true,
        },
        ...prev,
      ]);
      setDrafts((prev) => prev.map((d) => (d.id === draftId ? { ...d, customer_id: newId } : d)));
    }
    showToast(`Pelanggan ${full_name} berhasil ditautkan.`, 'success');
  }

  async function handleRetryParseDraft(draftId) {
    await new Promise((resolve) => window.setTimeout(resolve, 450));
    setDrafts((prev) =>
      prev.map((d) =>
        d.id === draftId
          ? {
              ...d,
              status: 'DRAFT_PENDING',
              group: 'decision',
              ai_action: 'APPLY_SKIP',
              action_title: 'Skip Malam (Hasil Parse Ulang)',
              summary_line: 'Besok malam skip · Siap ditinjau Admin',
              has_retry: false,
            }
          : d,
      ),
    );
    showToast('Draf berhasil diproses ulang dan dipindahkan ke Draf Menunggu Keputusan.', 'success');
  }

  async function handleUpdateConfig(nextConfig) {
    setConfig(nextConfig);
    if (!isPreviewMode) {
      try {
        const res = await api.updateConfig(cleanConfigPayload(nextConfig));
        if (res.data) setConfig((prev) => ({ ...prev, ...res.data }));
      } catch (err) {
        showToast(extractApiError(err, 'Gagal menyimpan konfigurasi.'), 'error');
        return;
      }
    }
    showToast('Pengaturan operasional bot diperbarui.', 'success');
  }

  async function handleRequestPairCode(phoneRaw) {
    if (!isPreviewMode) {
      const res = await api.requestWaPairCode(phoneRaw);
      return res.data?.code || 'ABCD-EFGH';
    }
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    return 'NMRM-2026';
  }

  async function handleRefreshWaStatus() {
    if (!isPreviewMode) {
      try {
        const [st, qr] = await Promise.allSettled([api.getWaStatus(), api.getWaQr()]);
        if (st.status === 'fulfilled' && st.value.data) {
          setConfig((prev) => ({ ...prev, wa_status: st.value.data }));
        }
        if (qr.status === 'fulfilled' && qr.value.data?.data) {
          setWaQrData(qr.value.data);
        }
        showToast('Status WAHA diperbarui.', 'info');
      } catch (err) {
        showToast(extractApiError(err), 'error');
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
      await api.updateDeliveryStatus(deliveryId, { status });
      await hydrateFromBackend();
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
        if (delta !== 0) {
          setTodayStats((prev) => ({
            ...prev,
            [prevRow.session]: Math.max(0, prev[prevRow.session] + delta),
          }));
        }
        pushAudit(
          'ADMIN_MANUAL',
          `Override Manifest · ${prevRow.full_name}`,
          `Status sesi ${prevRow.session === 'lunch' ? 'Siang' : 'Malam'} diubah ke ${status}`,
        );
      }
    }
    showToast(`Status pengantaran diperbarui ke ${status}.`, 'success');
  }

  async function handleFinalizeSession(date, session) {
    if (!isPreviewMode) {
      await api.finalizeSession({ date, session });
      await hydrateFromBackend();
    } else {
      setManifestDeliveries((prev) =>
        prev.map((row) =>
          row.session === session && row.status === 'SCHEDULED'
            ? { ...row, status: 'DELIVERED' }
            : row,
        ),
      );
      pushAudit(
        'SESSION_FINALIZE',
        `Finalisasi Sesi ${session === 'lunch' ? 'Siang' : 'Malam'}`,
        `Seluruh porsi SCHEDULED pada ${date} ditandai DELIVERED.`,
      );
    }
    showToast(`Sesi ${session === 'lunch' ? 'Siang' : 'Malam'} selesai ditandai terkirim.`, 'success');
  }

  async function handleAddCustomer(newCust) {
    if (!isPreviewMode) {
      await api.createCustomer(newCust);
      await hydrateFromBackend();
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
      pushAudit('CUSTOMER_ADD', `Pelanggan Baru · ${newCust.full_name}`, `${newCust.dorm_cluster} · ${newCust.room_detail}`);
    }
    showToast(`Pelanggan ${newCust.full_name} berhasil ditambahkan.`, 'success');
  }

  async function handleApproveSub(subId) {
    const sub = pendingSubs.find((s) => s.id === subId);
    if (!sub) return;
    if (!isPreviewMode) {
      await api.approveSubscription(subId);
      await hydrateFromBackend();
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
        `Langganan Diaktifkan · ${sub.customer_name}`,
        `${sub.package_name} (+${sub.total_meals} porsi dijadwalkan)`,
      );
    }
    showToast(`Langganan ${sub.customer_name} aktif (+${sub.total_meals} porsi).`, 'success');
  }

  async function handleRejectSub(subId) {
    const sub = pendingSubs.find((s) => s.id === subId);
    if (!isPreviewMode) {
      await api.rejectSubscription(subId);
      await hydrateFromBackend();
    } else {
      setPendingSubs((prev) => prev.filter((s) => s.id !== subId));
      if (sub) {
        pushAudit('SUBSCRIPTION_REJECT', `Pengajuan Ditolak · ${sub.customer_name}`, sub.package_name);
      }
    }
    showToast('Pengajuan langganan ditolak.', 'info');
  }

  // Student Portal Mutations (live API when connected, conserving COUNT(SCHEDULED) per ADR-09)
  async function handleStudentSkip(deliveryId) {
    if (!isPreviewMode) {
      try {
        await api.createStudentSkip({ delivery_id: deliveryId });
        await hydrateStudentDashboard();
        return;
      } catch (err) {
        throw new Error(extractApiError(err, 'Gagal mengajukan skip.'));
      }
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
      try {
        await api.cancelStudentSkip(deliveryId);
        await hydrateStudentDashboard();
        return;
      } catch (err) {
        throw new Error(extractApiError(err, 'Gagal membatalkan skip.'));
      }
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

  async function handleStudentRequestSub(pkg) {
    if (!isPreviewMode) {
      try {
        await api.createStudentSubscription({ package_id: pkg.id });
        await hydrateStudentDashboard();
        return;
      } catch (err) {
        throw new Error(extractApiError(err, 'Gagal mengajukan langganan.'));
      }
    }
    setPendingSubs((prev) => [
      {
        id: `sub-req-${Date.now()}`,
        customer_id: studentData.profile.id,
        customer_name: studentData.profile.full_name,
        dorm_cluster: studentData.profile.dorm_cluster,
        package_id: pkg.id,
        package_name: pkg.name,
        total_meals: pkg.meals_included,
        price_idr: pkg.price_idr,
        status: 'PENDING_PAYMENT',
        start_date: '2026-12-23',
        created_at: `Hari ini ${nowWibTime()} WIB`,
      },
      ...prev,
    ]);
  }

  async function handleStudentProfileUpdate(patch) {
    if (!isPreviewMode) {
      try {
        await api.updateStudentProfile(patch);
        await hydrateStudentDashboard();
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

  async function handleLogout() {
    if (!isPreviewMode) {
      await api.logout().catch(() => {});
    }
    setCurrentUser(null);
    setAuthRequired(!isPreviewMode);
    navigate('/');
    showToast('Sesi keluar berhasil.', 'info');
  }

  // Public Landing Page at "/"
  if (path === '/') {
    return <LandingPage onNavigate={navigate} />;
  }

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        pendingCount={drafts.length}
        pendingSubsCount={pendingSubs.length}
        hideBottomNav={Boolean(selectedDraft)}
        portalMode={portalMode}
        onTogglePortalMode={() => navigate(path === '/order' ? '/admin' : '/order')}
        isPreviewMode={isPreviewMode}
      >
        {portalMode === 'student' ? (
          <StudentPortalPage
            key={pkgCode || 'order'}
            studentData={studentData}
            packages={packages}
            initialPackageCode={pkgCode}
            isPreviewMode={isPreviewMode}
            authRequired={authRequired}
            onOpenAuth={() => setAuthOpen(true)}
            onBackToLanding={() => navigate('/')}
            onBackToAdmin={() => navigate('/admin')}
            onSkipDelivery={handleStudentSkip}
            onCancelSkip={handleStudentCancelSkip}
            onRequestSubscription={handleStudentRequestSub}
            onUpdateProfile={handleStudentProfileUpdate}
          />
        ) : activeTab === 'manifest' || manifestDate ? (
          <ManifestPage
            date={manifestDate || (isPreviewMode ? '2026-11-02' : todayWibIso())}
            deliveries={manifestDeliveries}
            isTopLevelTab={activeTab === 'manifest'}
            onBack={() => handleSelectTab('home')}
            onChangeDate={(nextDate) => setManifestDate(nextDate)}
            onChangeDeliveryStatus={handleChangeDeliveryStatus}
            onFinalizeSession={handleFinalizeSession}
          />
        ) : selectedDraft ? (
          <DraftDetailPage
            key={`${selectedDraft.id}-v${selectedDraft.version}`}
            draft={selectedDraft}
            customer={selectedCustomer}
            packages={packages}
            todayStats={todayStats}
            onBack={() => setSelectedDraftId(null)}
            onApprove={handleApproveDraft}
            onReject={handleRejectDraft}
            onLinkCustomer={handleLinkCustomer}
          />
        ) : activeTab === 'home' ? (
          <HomePage
            drafts={drafts}
            customers={customers}
            weeklyLoad={weeklyLoad}
            todayStats={todayStats}
            auditLogs={auditLogs}
            isPreviewMode={isPreviewMode}
            currentUser={currentUser}
            authRequired={authRequired}
            sseStatus={sseStatus}
            uiState={uiState}
            onRetryLoad={hydrateFromBackend}
            onOpenQueue={() => handleSelectTab('queue')}
            onOpenDraft={(id) => {
              setActiveTab('queue');
              setSelectedDraftId(id);
            }}
            onOpenManifest={(date) => {
              setManifestDate(date || (isPreviewMode ? '2026-11-02' : todayWibIso()));
              setActiveTab('manifest');
            }}
            onOpenAnalytics={() => {
              setCustomersSubTab('analytics');
              handleSelectTab('customers');
            }}
            onOpenLanding={() => navigate('/')}
            onOpenStudentPortal={() => navigate('/order')}
            onOpenAuth={() => setAuthOpen(true)}
            onLogout={handleLogout}
          />
        ) : activeTab === 'queue' ? (
          <QueuePage
            drafts={drafts}
            customers={customers}
            auditLogs={auditLogs}
            uiState={uiState}
            onRetryLoad={hydrateFromBackend}
            onBack={() => handleSelectTab('home')}
            onSelectDraft={(id) => setSelectedDraftId(id)}
            onRetryParseDraft={handleRetryParseDraft}
          />
        ) : activeTab === 'customers' ? (
          <Suspense
            fallback={
              <div className="surface-card p-6 text-sm text-[#526071]" role="status">
                Memuat halaman pelanggan dan grafik analitik...
              </div>
            }
          >
            <CustomersAnalyticsPage
              key={customersSubTab}
              initialSubTab={customersSubTab}
              customers={customers}
              pendingSubs={pendingSubs}
              forecastData={forecastData}
              skipMetricsData={skipMetricsData}
              onAddCustomer={handleAddCustomer}
              onApproveSub={handleApproveSub}
              onRejectSub={handleRejectSub}
            />
          </Suspense>
        ) : (
          <AgenticSettingsPage
            config={config}
            waQrData={waQrData}
            isPreviewMode={isPreviewMode}
            onBack={() => handleSelectTab('home')}
            onUpdateConfig={handleUpdateConfig}
            onRequestPairCode={handleRequestPairCode}
            onRefreshWaStatus={handleRefreshWaStatus}
          />
        )}
      </AppShell>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        isPreviewMode={isPreviewMode}
        onAuthenticated={async (user) => {
          setCurrentUser(user || null);
          setAuthRequired(false);
          showToast(`Masuk sebagai ${user?.full_name || 'Pengguna'}.`, 'success');
          if (user?.role === 'STUDENT') {
            if (path !== '/order') navigate('/order');
          } else if (path !== '/admin') {
            navigate('/admin');
          }
          if (!isPreviewMode) {
            await hydrateFromBackend();
          }
        }}
      />

      {/* Global Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,420px)] px-4 py-3 rounded-2xl shadow-lg text-sm font-bold flex items-center justify-between gap-3"
          style={{
            backgroundColor:
              toast.tone === 'error'
                ? '#C81D08'
                : toast.tone === 'success'
                  ? '#22130A'
                  : '#FCE130',
            color: toast.tone === 'info' ? '#24140B' : '#FFFFFF',
          }}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className={`text-xs font-extrabold shrink-0 px-2 py-1 rounded-lg ${
              toast.tone === 'info'
                ? 'text-[#24140B] hover:bg-black/10'
                : 'text-[#FCE130] hover:bg-white/10'
            }`}
          >
            Tutup
          </button>
        </div>
      )}
    </>
  );
}
