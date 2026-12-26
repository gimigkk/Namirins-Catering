import React, { useEffect, useMemo, useRef, useState } from 'react';
import './HomePage.css';
import namirimsLogo from '../../../generated/namirims-marun-372.avif';
import { LogOut, Menu, X } from 'lucide-react';
import { Avatar } from '../../../components/Avatar.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { PREVIEW_TODAY_ISO, getWibGreeting, todayWibIso } from '../../../lib/wib.js';
import { buildHomeAnalyticsSummary } from '../customers/analytics/analyticsPresentation.js';
import { MealStampCard } from './MealStampCard.jsx';
import { KitchenLoadPanel } from './KitchenLoadPanel.jsx';
import { AnalyticsSummaryCard } from './AnalyticsSummaryCard.jsx';

export function HomePage({
  drafts,
  customers,
  weeklyLoad,
  buildings = [],
  todayStats,
  auditLogs,
  analyticsOverview = null,
  isPreviewMode,
  currentUser,
  sseStatus,
  uiState,
  onRetryLoad,
  onOpenQueue,
  onOpenDraft,
  onOpenManifest,
  pendingSubs = [],
  paymentsUnavailable,
  queueUnavailable,
  todayUnavailable,
  onOpenPayments,
  onOpenAnalytics,
  onOpenLanding,
  onOpenStudentPortal,
  onLogout,
}) {
  const [selectedDate, setSelectedDate] = useState(
    isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso(),
  );
  const proofCount = pendingSubs.filter((s) => s.payment_status === 'SUBMITTED' && s.has_proof).length;
  const [timeKey, setTimeKey] = useState(() => {
    const now = new Date();
    return `${getWibGreeting(now)}|${todayWibIso(now)}`;
  });
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);
  const stampRef = useRef(null);
  const [stampSize, setStampSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!accountOpen) return undefined;
    const onPointerDown = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setAccountOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountOpen]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const now = new Date();
      const nextKey = `${getWibGreeting(now)}|${todayWibIso(now)}`;
      setTimeKey((prev) => (prev === nextKey ? prev : nextKey));
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setSelectedDate(isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso());
  }, [isPreviewMode]);

  const [greetingWord, currentTodayIso] = timeKey.split('|');
  const operatorName = (currentUser?.full_name || 'Admin').split(' ')[0];

  const urgentDrafts = useMemo(
    () => drafts.filter((d) => d.ai_action === 'ESCALATE_OWNER'),
    [drafts],
  );

  const pendingSummary = useMemo(() => {
    const counts = {
      skip: 0,
      cancel: 0,
      allergy: 0,
      renew: 0,
      other: 0,
    };
    drafts.forEach((d) => {
      if (d.ai_action === 'APPLY_SKIP') counts.skip += 1;
      else if (d.ai_action === 'CANCEL_SKIP') counts.cancel += 1;
      else if (d.ai_action === 'UPDATE_DIETARY') counts.allergy += 1;
      else if (d.ai_action === 'RENEW_PACKAGE') counts.renew += 1;
      else if (d.ai_action !== 'ESCALATE_OWNER') counts.other += 1;
    });
    const parts = [];
    if (counts.skip) parts.push(`${counts.skip} skip`);
    if (counts.cancel) parts.push(`${counts.cancel} pembatalan`);
    if (counts.allergy) parts.push(`${counts.allergy} alergi`);
    if (counts.renew) parts.push(`${counts.renew} paket`);
    if (counts.other) parts.push(`${counts.other} tindak lanjut`);
    if (urgentDrafts.length) parts.push(`${urgentDrafts.length} darurat`);
    return parts.join(' · ');
  }, [drafts, urgentDrafts.length]);

  const days = weeklyLoad.flatMap((week) => week.days);
  const selectedDay = days.find((day) => day.date === selectedDate);
  const today = isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso();
  const upcomingDays = days.filter((day) => day.date > today).sort((a, b) => a.date.localeCompare(b.date));
  const tomorrowDay = upcomingDays[0] || null;
  const next7Days = upcomingDays.slice(0, 7);
  const next7Total = next7Days.reduce((sum, day) => sum + day.total, 0);
  const peakDay = upcomingDays.reduce(
    (best, day) => (day.total > (best?.total || 0) ? day : best),
    null,
  );
  const showUpcomingOverview = selectedDate === today && upcomingDays.length > 0;
  const todayFmt = new Intl.DateTimeFormat('id-ID', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta',
  });
  const currentDateLabel = todayFmt.format(new Date(`${today}T12:00:00+07:00`));

  const urgentCustomerName = useMemo(() => {
    if (urgentDrafts.length === 0) return '';
    const first = urgentDrafts[0];
    return customers.find((c) => c.id === first.customer_id)?.full_name ?? first.chat_key;
  }, [urgentDrafts, customers]);

  if (uiState === 'loading') {
    return (
      <section aria-busy="true" aria-label="Memuat beranda dapur" className="space-y-4">
        <div className="h-12 w-52 rounded-2xl bg-[#E2E9F3] animate-pulse" />
        <div className="h-24 w-full rounded-[22px] bg-[#E2E9F3] animate-pulse" />
        <div className="h-48 w-full rounded-[22px] bg-[#D8E5F8] animate-pulse" />
        <div className="h-64 w-full rounded-[22px] bg-white animate-pulse" />
        <p className="text-sm text-[#526071] font-medium" role="status">
          Memuat daftar masak dan antrean pesan hari ini...
        </p>
      </section>
    );
  }

  if (uiState === 'error') {
    return (
      <Panel nested={false} role="alert" className="space-y-4">
        <h1 className="text-xl font-extrabold text-[#111827]">Gagal memuat daftar masak</h1>
        <p className="text-sm text-[#526071]">
          Koneksi ke server dapur terputus. Periksa jaringan atau muat ulang daftar masak hari ini.
        </p>
        <div>
          <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
            Muat Ulang Data
          </button>
        </div>
      </Panel>
    );
  }

  const totalToday = todayStats.morning + todayStats.afternoon;
  const analyticsSummary = useMemo(
    () => (analyticsOverview
      ? buildHomeAnalyticsSummary({
          forecast: analyticsOverview?.forecast ?? null,
          job: analyticsOverview?.job ?? null,
          skips: analyticsOverview?.skips ?? null,
          todayIso: isPreviewMode ? PREVIEW_TODAY_ISO : currentTodayIso,
        })
      : null),
    [isPreviewMode, analyticsOverview, currentTodayIso],
  );
  const showBuildings = totalToday > 0 &&
    buildings.reduce((sum, row) => sum + row.morning, 0) === todayStats.morning &&
    buildings.reduce((sum, row) => sum + row.afternoon, 0) === todayStats.afternoon;

  return (
    <div className="admin-home">
      <header className="kitchen-bar">
        <button
          type="button"
          onClick={isPreviewMode ? onOpenStudentPortal : onOpenLanding}
          aria-label={isPreviewMode ? 'Buka Portal Mahasiswa' : 'Buka halaman utama'}
          className="lg:hidden shrink-0 inline-flex items-center h-11 rounded-2xl"
        >
          <img
            src={namirimsLogo}
            alt="Namirims Catering"
            width={186}
            height={52}
            decoding="async"
            fetchPriority="high"
            className="h-[52px] w-auto max-w-none -ml-[11px] object-contain select-none"
          />
        </button>
        <div ref={accountRef} className="relative ml-auto shrink-0 flex items-center">
          <button
            type="button"
            onClick={() => setAccountOpen((open) => !open)}
            aria-label="Menu akun admin"
            aria-haspopup="menu"
            aria-expanded={accountOpen}
            className="relative w-8 h-8 -translate-y-px rounded-[10px] lg:w-10 lg:h-10 lg:translate-y-0 lg:rounded-[var(--radius-control)] bg-white text-[#361413] hover:bg-[#efefef] shadow-[0_2px_10px_rgba(54,20,19,0.08)] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#821422] focus-visible:ring-offset-2 after:content-[''] after:absolute after:-inset-1.5 lg:after:hidden"
          >
            {accountOpen
              ? <X className="w-4 h-4 lg:w-[18px] lg:h-[18px]" aria-hidden="true" />
              : <Menu className="w-4 h-4 lg:w-[18px] lg:h-[18px]" aria-hidden="true" />}
          </button>
          {accountOpen && (
            <div
              role="menu"
              aria-label="Akun admin"
              className="absolute right-0 top-[calc(100%+8px)] z-40 w-60 rounded-[var(--radius-card)] bg-white p-1.5 text-left shadow-[0_12px_32px_rgba(54,20,19,0.16)]"
            >
              <div className="flex items-center gap-2.5 px-3 py-2.5">
                <Avatar name={currentUser?.full_name || 'Admin'} size="sm" dark />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#361413] truncate">
                    {currentUser?.full_name || 'Admin'}
                  </p>
                  <p className="text-xs text-[#755347] truncate">
                    {isPreviewMode ? 'Mode Pratinjau' : (currentUser?.email || currentUser?.phone || 'Admin Dapur')}
                  </p>
                </div>
              </div>
              <div className="my-1 h-px bg-[#e6e6e6]" role="separator" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAccountOpen(false);
                  onOpenStudentPortal?.();
                }}
                className="w-full flex items-center gap-2 rounded-[var(--radius-inner)] px-3 py-2.5 text-sm font-medium text-[#361413] hover:bg-[#efefef] transition-colors"
              >
                Portal Mahasiswa
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAccountOpen(false);
                  onLogout?.();
                }}
                className="w-full flex items-center gap-2 rounded-[var(--radius-inner)] px-3 py-2.5 text-sm font-semibold text-[#821422] hover:bg-[#fdecec] transition-colors"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Keluar
              </button>
            </div>
          )}
        </div>
      </header>

      <section className="kitchen-intro sr-only sm:not-sr-only" aria-labelledby="home-greeting">
        <h1
          id="home-greeting"
          className="text-[26px] sm:text-[34px] font-extrabold text-[#361413] leading-[1.12] tracking-[-0.025em]"
        >
          {greetingWord}, {operatorName}!
          <br />{' '}Daftar masak hari ini.
        </h1>
      </section>

      <div className="kitchen-workspace">
        <div className="kitchen-today">
          <MealStampCard
            uiState={uiState}
            isPreviewMode={isPreviewMode}
            todayStats={todayStats}
            totalToday={totalToday}
            showBuildings={showBuildings}
            buildings={buildings}
            customers={customers}
            todayUnavailable={todayUnavailable}
            onOpenManifest={onOpenManifest}
          />

          <section
            aria-label="Ringkasan antrean chat"
            className="home-card queue-summary"
            data-alert={urgentDrafts.length > 0 ? 'danger' : undefined}
          >
            <button type="button" onClick={onOpenQueue} className="queue-link">
              <span
                className="queue-count"
                data-empty={!queueUnavailable && drafts.length === 0 ? 'true' : undefined}
              >
                {queueUnavailable ? '!' : drafts.length}
              </span>
              <span className="min-w-0 flex-1">
                <span className="queue-primary-title">
                  {queueUnavailable ? 'Antrean gagal dimuat' : drafts.length ? 'pesan perlu ditinjau' : 'Antrean selesai'}
                </span>
                <span className="queue-primary-sub">
                  {queueUnavailable ? 'Buka Antrean untuk mencoba lagi' : drafts.length ? pendingSummary : 'Semua pesan sudah diproses'}
                </span>
              </span>
              <span
                className="queue-action-label"
                data-empty={drafts.length === 0 ? 'true' : undefined}
              >
                {drafts.length ? 'Lihat' : 'Buka'}
              </span>
            </button>
            {urgentDrafts.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenDraft(urgentDrafts[0].id)}
                className="queue-urgent"
              >
                <span className="queue-urgent-label">Darurat</span>
                <span className="min-w-0 truncate">
                  {urgentDrafts.length === 1
                    ? urgentCustomerName
                    : `${urgentDrafts.length} kasus menunggu`}
                </span>
              </button>
            )}
          </section>

          {(paymentsUnavailable || pendingSubs.length > 0) && (
            <button type="button" onClick={onOpenPayments}
              className="surface-card flex items-center gap-3 w-full p-4 text-left">
              <span className="min-w-0 flex-1">
                <strong className="block text-sm">
                  {paymentsUnavailable ? 'Pembayaran gagal dimuat' : proofCount
                    ? proofCount + ' bukti perlu diperiksa' : 'Menunggu pembayaran'}
                </strong>
                <span className="block mt-1 text-xs text-[#73554a]">
                  {paymentsUnavailable ? 'Buka Langganan untuk mencoba lagi' : pendingSubs.length + ' pengajuan langganan'}
                </span>
              </span>
              <span className="text-sm font-bold text-[#791424] underline underline-offset-4">Lihat</span>
            </button>
          )}
        </div>

        <KitchenLoadPanel
          weeklyLoad={weeklyLoad}
          days={days}
          upcomingDays={upcomingDays}
          selectedDate={selectedDate}
          setSelectedDate={setSelectedDate}
          selectedDay={selectedDay}
          today={today}
          currentDateLabel={currentDateLabel}
          showUpcomingOverview={showUpcomingOverview}
          tomorrowDay={tomorrowDay}
          next7Total={next7Total}
          peakDay={peakDay}
          isPreviewMode={isPreviewMode}
          onOpenManifest={onOpenManifest}
        />

        <AnalyticsSummaryCard
          analyticsSummary={analyticsSummary}
          isPreviewMode={isPreviewMode}
          onOpenAnalytics={onOpenAnalytics}
        />
      </div>
    </div>
  );
}
