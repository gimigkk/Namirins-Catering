import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './HomePage.css';
import { useAdminHighlight } from '../../components/useAdminHighlight.js';
import namirimsLogo from '../../generated/namirims-logo-216.avif';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import {
  IconArrowUpRight,
  IconBell,
  IconChevronRight,
  IconInbox,
  IconLock,
  KitchenLoadIcon,
} from '../../components/Icons.jsx';
import {
  PREVIEW_TODAY_ISO,
  formatWibHeaderDate,
  getCutoffStatus,
  getWibGreeting,
  todayWibIso,
} from '../../lib/wib.js';
import {
  buildHomeAnalyticsSummary,
  formatInt,
} from './analyticsPresentation.js';

function getLoadDescription(total) {
  if (!total || total <= 0) return 'Tidak ada jadwal masak';
  if (total <= 40) return 'Beban ringan';
  if (total <= 65) return 'Beban sedang';
  if (total <= 85) return 'Beban tinggi';
  return 'Beban sangat tinggi';
}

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
  onOpenAnalytics,
  onOpenLanding,
  onOpenStudentPortal,
  onOpenAuth,
  onLogout,
}) {
  const [selectedDate, setSelectedDate] = useState(
    isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso(),
  );
  const [notifOpen, setNotifOpen] = useState(false);
  const dayHighlight = useAdminHighlight();
  const [accountOpen, setAccountOpen] = useState(false);
  const homeRef = useRef(null);
  const opener = useRef(null);

  useLayoutEffect(() => {
    if ((!accountOpen && !notifOpen) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const panel = homeRef.current?.querySelector('.modal-panel');
    if (!panel || !opener.current?.isConnected) return;
    const from = opener.current.getBoundingClientRect();
    const to = panel.getBoundingClientRect();
    const x = from.left - to.left + (from.width - to.width) / 2;
    const y = from.top - to.top + (from.height - to.height) / 2;
    panel.animate([
      { transform: `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})`, borderRadius: '50px' },
      { transform: 'none', borderRadius: '24px' },
    ], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [accountOpen, notifOpen]);
  const [nowTick, setNowTick] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setSelectedDate(isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso());
  }, [isPreviewMode]);

  const greetingWord = getWibGreeting(nowTick);
  const operatorName = (currentUser?.full_name || 'Admin').split(' ')[0];
  const headerDateText = isPreviewMode
    ? new Date(PREVIEW_TODAY_ISO).toLocaleDateString('id-ID', { dateStyle: 'full', timeZone: 'Asia/Jakarta' })
    : formatWibHeaderDate(nowTick);
  const cutoffStatus = useMemo(() => getCutoffStatus(nowTick), [nowTick]);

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
    return parts.join(' · ');
  }, [drafts]);

  const days = weeklyLoad.flatMap((week) => week.days);
  const selectedDay = days.find((day) => day.date === selectedDate);
  const today = isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso();
  const period = days.length ? new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta',
  }).formatRange(new Date(days[0].date), new Date(days.at(-1).date)) : '';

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
        <div className="h-64 w-full rounded-[22px] bg-white border border-[#DFE6EF] animate-pulse" />
        <p className="text-sm text-[#526071] font-medium" role="status">
          Memuat daftar masak dan antrean HITL hari ini...
        </p>
      </section>
    );
  }

  if (uiState === 'error') {
    return (
      <section className="surface-card p-6 space-y-4" role="alert">
        <h1 className="text-xl font-extrabold text-[#111827]">Gagal memuat daftar masak</h1>
        <p className="text-sm text-[#526071]">
          Koneksi ke server dapur terputus. Periksa jaringan atau muat ulang daftar masak hari ini.
        </p>
        <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
          Muat Ulang Data
        </button>
      </section>
    );
  }

  const totalToday = todayStats.morning + todayStats.afternoon;
  const analyticsSummary = useMemo(
    () => (analyticsOverview
      ? buildHomeAnalyticsSummary({
          forecast: analyticsOverview?.forecast ?? null,
          job: analyticsOverview?.job ?? null,
          skips: analyticsOverview?.skips ?? null,
          todayIso: isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso(nowTick),
        })
      : null),
    [isPreviewMode, analyticsOverview, nowTick],
  );
  const showBuildings = totalToday > 0 &&
    buildings.reduce((sum, row) => sum + row.morning, 0) === todayStats.morning &&
    buildings.reduce((sum, row) => sum + row.afternoon, 0) === todayStats.afternoon;

  return (
    <div ref={homeRef} className="admin-home">
      <header className="kitchen-bar">
        <button
          type="button"
          onClick={(event) => {
            opener.current = event.currentTarget;
            setAccountOpen(true);
          }}
          aria-label="Buka menu akun dan pindah portal"
          className="flex items-center gap-3 text-left rounded-2xl py-1 pr-2 -ml-1 hover:bg-white/70 transition-colors"
        >
          <span className="hidden lg:grid place-items-center size-10 rounded-full bg-slate-900 text-white font-semibold">
            {operatorName.slice(0, 1).toUpperCase()}
          </span>
          <img
            src={namirimsLogo}
            alt="Logo Namirims Catering"
            width={46}
            height={46}
            fetchPriority="high"
            className="lg:hidden w-[46px] h-[46px] object-contain shrink-0 select-none"
          />
          <div>
            <p className="text-xs text-black font-semibold leading-tight">
              Portal Dapur · {isPreviewMode ? 'Pratinjau' : sseStatus === 'connected' ? 'Online' : 'Sinkron'}
            </p>
            <p className="text-sm font-extrabold text-[#111827] leading-tight mt-0.5">
              <span className="lg:hidden">Namirims Catering</span>
              <span className="hidden lg:inline">{currentUser?.full_name || operatorName}</span>
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={(event) => {
            opener.current = event.currentTarget;
            setNotifOpen(true);
          }}
          aria-label="Buka notifikasi operasional"
          className="relative w-11 h-11 rounded-full bg-white border border-[#DFE6EF] text-[#111827] hover:bg-[#EDF2F8] inline-flex items-center justify-center shadow-[0_2px_8px_rgba(17,24,39,0.05)]"
        >
          <IconBell className="w-5 h-5" />
          {urgentDrafts.length > 0 && (
            <span
              className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[#C42424] ring-2 ring-white"
              aria-hidden="true"
            />
          )}
        </button>
      </header>

      <section className="kitchen-intro" aria-labelledby="home-greeting">
        <h1
          id="home-greeting"
          className="text-[26px] sm:text-[34px] font-extrabold text-[#111827] leading-[1.12] tracking-[-0.025em]"
        >
          {greetingWord}, {operatorName}!
          <br />{' '}Daftar masak hari ini.
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-[#526071] font-medium">
          <span className="tabular-nums">{headerDateText}</span>
        </div>
        {!cutoffStatus.afternoonClosed && (
          <p className="mt-1 text-[13px] text-slate-600">Batas perubahan sesi sore · 12.00 WIB</p>
        )}
      </section>

      <div className="kitchen-workspace">
        <div className="kitchen-today">
          <section aria-label="Ringkasan antrean chat" className="home-card queue-summary">
            <button type="button" onClick={onOpenQueue} className="queue-link">
              <span className="queue-icon"><IconInbox className="size-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">
                  {drafts.length ? `${drafts.length} kasus menunggu HITL` : 'Antrean selesai'}
                </span>
                {drafts.length > urgentDrafts.length && (
                  <span className="block truncate text-xs text-white/70 mt-0.5">{pendingSummary}</span>
                )}
              </span>
              <span className="queue-icon rounded-full"><IconArrowUpRight className="size-6" /></span>
            </button>
            {urgentDrafts.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenDraft(urgentDrafts[0].id)}
                className="queue-urgent"
              >
                {urgentDrafts.length === 1 ? `1 kasus darurat dari ${urgentCustomerName}` : `${urgentDrafts.length} kasus darurat`}
              </button>
            )}
          </section>

          <section aria-label="Total porsi disetujui hari ini" className="home-card hero-blue-card">
            <div className="meal-overview">
              <div>
                <h2>Disetujui hari ini</h2>
                <p className="meal-total">{totalToday} porsi</p>
              </div>
              <dl className="meal-breakdown">
                <dt>Pagi</dt><dd>{todayStats.morning}</dd>
                <dt>Sore</dt><dd>{todayStats.afternoon}</dd>
                <dt>Skip</dt><dd>{todayStats.skipsApproved}</dd>
              </dl>
            </div>
            {showBuildings && (
              <div className="meal-buildings">
                <table aria-label="Porsi terjadwal per gedung hari ini">
                  <thead>
                    <tr><th>Gedung</th><th>Pagi</th><th>Sore</th><th>Total</th></tr>
                  </thead>
                  <tbody>
                    {buildings.map(({ name, morning, afternoon }) => (
                      <tr key={name}>
                        <th scope="row">{name}</th>
                        <td>{morning || '–'}</td>
                        <td>{afternoon || '–'}</td>
                        <td>{morning + afternoon}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="meal-footer">
              <div className="meal-headcount">
                {customers.length > 0 && (
                  <span className="flex -space-x-1.5" aria-hidden="true">
                    {customers.slice(0, 3).map((customer) => (
                      <Avatar key={customer.id} name={customer.full_name} size="xs" className="ring-1 ring-blue-700" />
                    ))}
                  </span>
                )}
                {customers.length} pelanggan
              </div>
              <button type="button" onClick={() => onOpenManifest(isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso())}>
                Daftar Masak <IconChevronRight />
              </button>
            </div>
          </section>
        </div>

        <section aria-labelledby="beban-dapur-title" className="home-card surface-card kitchen-load">
          <div className="load-heading">
            <div>
              <h2 id="beban-dapur-title">Beban dapur</h2>
              <p className={period ? 'hidden sm:block' : undefined}>{period || 'Jadwal mingguan belum tersedia'}</p>
            </div>
            <button type="button" onClick={onOpenAnalytics}>Prediksi 14 hari</button>
          </div>

          {days.length > 0 && (
            <div className="load-grid">
              <span className="sm:hidden" aria-hidden="true" />
              {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((label) => (
                <span key={label}>{label}</span>
              ))}
              {weeklyLoad.map((week) => (
                <React.Fragment key={week.weekLabel}>
                  <span className="load-week sm:hidden">{week.weekLabel}</span>
                  {week.days.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedDate(day.date)}
                      aria-pressed={selectedDate === day.date}
                      aria-current={day.date === today ? 'date' : undefined}
                      aria-label={`${day.label}: ${day.total} porsi`}
                      title={`${day.label} · ${day.total} porsi`}
                    >
                      {selectedDate === day.date && <span ref={dayHighlight} className="admin-highlight" aria-hidden="true" />}
                      <span className="load-date">{Number(day.date.slice(-2))}</span>
                      <span className="load-icon"><KitchenLoadIcon portions={day.total} /></span>
                      <span className="load-count">{day.total} <span>porsi</span></span>
                    </button>
                  ))}
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Selected Day Summary Strip */}
          {selectedDay && (
            <div aria-live="polite" aria-atomic="true" className="home-day-summary">
              <div className="flex items-center gap-3 min-w-0">
                <span className="load-summary-icon w-10 h-10 rounded-[12px] bg-[#125CE0] text-white inline-flex items-center justify-center shrink-0">
                  <KitchenLoadIcon portions={selectedDay.total} className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p key={selectedDay.date} className="home-value text-sm font-extrabold text-[#111827] truncate">
                    <span className="sm:hidden">
                      {new Date(selectedDay.date).toLocaleDateString('id-ID', {
                        weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Jakarta',
                      })}
                    </span>
                    <span className="hidden sm:inline">{selectedDay.label}</span>
                  </p>
                  <p className="text-xs text-[#526071]">{getLoadDescription(selectedDay.total)}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-extrabold text-[#111827] tabular-nums">
                  <span key={selectedDay.total} className="home-value inline-block text-[#125CE0] text-base">{selectedDay.total}</span> porsi
                </p>
                <p className="text-xs text-[#526071] font-medium inline-flex items-center gap-1 tabular-nums">
                  <span className="home-value" key={`morning-${selectedDay.morning}`}>Pagi {selectedDay.morning}</span>
                  {selectedDay.morningLocked && <IconLock className="w-3 h-3 text-[#526071]" />}
                  <span className="home-value" key={`afternoon-${selectedDay.afternoon}`}>· Sore {selectedDay.afternoon}</span>
                </p>
              </div>
            </div>
          )}

          {isPreviewMode && selectedDay && selectedDate !== PREVIEW_TODAY_ISO && (
            <button type="button" onClick={() => onOpenManifest(selectedDate)}
              className="admin-text-action w-full min-h-11 text-sm text-blue-700 font-medium">
              Lihat daftar masak {selectedDay.label}
            </button>
          )}

          {days.length > 0 && (
            <div className="load-legend" aria-label="Rentang jumlah porsi">
              {[[0, 'Kosong'], [20, '1–40'], [55, '41–65'], [75, '66–85'], [90, '86+']].map(([value, label]) => (
                <span key={value}><KitchenLoadIcon portions={value} className="size-4" />{label}</span>
              ))}
            </div>
          )}
        </section>

        {/* Adaptive Analytics Summary Card (from Kiemm's analytics) */}
        <section
          aria-labelledby="home-analytics-title"
          className="home-card surface-card p-5 space-y-3 lg:col-span-2"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="home-analytics-title" className="text-[16px] font-semibold text-[#111827]">
                  Perkiraan Belanja &amp; Pola Skip
                </h2>
                {analyticsSummary && (
                  <span
                    className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                      analyticsSummary.badge.tone === 'amber'
                        ? 'bg-[#FEF3C7] text-[#92400E]'
                        : 'bg-[#E6F6F4] text-[#0F766E]'
                    }`}
                  >
                    {analyticsSummary.badge.label}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#526071] font-medium mt-0.5">
                Ringkasan cepat dari halaman Prediksi Dapur.
              </p>
            </div>
            {onOpenAnalytics && (
              <button
                type="button"
                onClick={onOpenAnalytics}
                className="admin-text-action min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#125CE0] hover:bg-[#E8F0FE] transition-colors shrink-0 inline-flex items-center gap-1"
              >
                Buka Prediksi
                <IconArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {isPreviewMode && !analyticsSummary ? (
            <p className="text-xs text-[#526071]">
              Masuk dengan akun Admin untuk melihat ringkasan perkiraan porsi dan pola skip dapur secara langsung.
            </p>
          ) : !analyticsSummary ? (
            <p className="text-xs text-[#526071]">
              Ringkasan prediksi belum dimuat. Buka halaman Prediksi Dapur untuk melihat status terbaru.
            </p>
          ) : analyticsSummary.mode === 'collecting' ? (
            <div className="space-y-2.5">
              {analyticsSummary.skipHighlight && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F4F7FC] px-3 py-2 text-[#111827]">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold">
                      {analyticsSummary.skipHighlight.label} · {analyticsSummary.skipHighlight.period}
                    </p>
                    <p className="text-xs opacity-90">{analyticsSummary.skipHighlight.detail}</p>
                  </div>
                  <span className="text-lg font-semibold tabular-nums">
                    {analyticsSummary.skipHighlight.rateText}
                  </span>
                </div>
              )}

              {analyticsSummary.progress && (
                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 space-y-1.5 text-xs text-[#92400E]">
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>Catatan dapur asli menuju prediksi otomatis</span>
                    <span className="tabular-nums">
                      {formatInt(analyticsSummary.progress.current)} / {formatInt(analyticsSummary.progress.target)} hari
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#FDE68A] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#D97706]"
                      style={{
                        width: `${Math.max(
                          analyticsSummary.progress.percent,
                          analyticsSummary.progress.current > 0 ? 4 : 0,
                        )}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] leading-relaxed">{analyticsSummary.safetyNote}</p>
                </div>
              )}

              {analyticsSummary.forecastSnippet && (
                <p className="text-xs text-[#526071] leading-relaxed">
                  {analyticsSummary.forecastSnippet}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="rounded-xl bg-[#F4F7FC] p-3 min-w-0">
                  <p className="text-[11px] text-[#526071]">
                    {analyticsSummary.tomorrow?.isExactTomorrow ? 'Perkiraan besok' : 'Perkiraan terdekat'}
                  </p>
                  {analyticsSummary.tomorrow ? (
                    <>
                      <p className="mt-0.5 text-base font-semibold text-[#111827] tabular-nums">
                        {analyticsSummary.tomorrow.isClosedOrZero
                          ? 'Libur (0 porsi)'
                          : `~${formatInt(analyticsSummary.tomorrow.total)} porsi`}
                      </p>
                      <p className="text-[11px] text-[#526071]">
                        {analyticsSummary.tomorrow.dateLabel} · Pagi{' '}
                        {analyticsSummary.tomorrow.morning == null ? '—' : formatInt(analyticsSummary.tomorrow.morning)} · Sore{' '}
                        {analyticsSummary.tomorrow.afternoon == null ? '—' : formatInt(analyticsSummary.tomorrow.afternoon)}
                      </p>
                    </>
                  ) : (
                    <p className="mt-0.5 text-xs text-[#526071]">
                      {analyticsSummary.staleNote ?? 'Menunggu periode perkiraan berikutnya.'}
                    </p>
                  )}
                </div>

                <div className="rounded-xl bg-[#F4F7FC] p-3 min-w-0">
                  <p className="text-[11px] text-[#526071]">
                    Total belanja ({analyticsSummary.periodSummary.rangeText})
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-[#111827] tabular-nums">
                    {formatInt(analyticsSummary.periodSummary.totalPortions)} porsi
                  </p>
                  {analyticsSummary.periodSummary.busiestDay && (
                    <p className="text-[11px] text-[#526071] truncate">
                      Terpadat: {analyticsSummary.periodSummary.busiestDay}
                    </p>
                  )}
                </div>
              </div>

              {analyticsSummary.skipWarning && (
                <p className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs text-[#1E3A8A] leading-relaxed">
                  {analyticsSummary.skipWarning.text}
                </p>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Notifications Drawer Modal */}
      <Modal
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        title="Notifikasi Operasional"
        subtitle={
          isPreviewMode
            ? 'Ringkasan aktivitas terbaru pada data pratinjau.'
            : `Status realtime SSE: ${sseStatus}`
        }
      >
        <div className="space-y-3">
          {urgentDrafts.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setNotifOpen(false);
                onOpenDraft(urgentDrafts[0].id);
              }}
              className="w-full text-left p-3.5 rounded-2xl bg-[#FDECEC] border border-[#F5C2C2] hover:bg-[#FADADA] transition-colors"
            >
              <p className="text-xs font-extrabold text-[#C42424] uppercase tracking-wide">
                Darurat P0 · Perlu Tindakan Segera
              </p>
              <p className="text-sm font-bold text-[#111827] mt-1">{urgentDrafts[0].title}</p>
              <p className="text-xs text-[#526071] mt-0.5">
                Pelanggan: {urgentCustomerName} · Klik untuk tangani langsung
              </p>
            </button>
          )}

          {auditLogs.slice(0, 5).map((log) => (
            <div key={log.id} className="p-3.5 rounded-2xl bg-[#F8FAFC] border border-[#DFE6EF]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#111827]">{log.title}</p>
                <span className="text-[11px] font-semibold text-[#526071] shrink-0">
                  {log.timestamp}
                </span>
              </div>
              <p className="text-xs text-[#526071] mt-1">{log.detail}</p>
            </div>
          ))}
        </div>
      </Modal>

      {/* Account & Portal Switcher Modal */}
      <Modal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title="Portal Dapur Namirims"
        subtitle="Kelola sesi akun dan kembali ke beranda."
      >
        <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-[#F1F5FA] border border-[#DFE6EF]">
            <p className="text-xs font-bold text-[#526071] uppercase">Status Koneksi</p>
            <p className="text-sm font-extrabold text-[#111827] mt-1">
              {isPreviewMode
                ? 'Mode Pratinjau Lokal (Backend offline)'
                : `Terhubung · ${currentUser.full_name} (${currentUser.role})`}
            </p>
            <p className="text-xs text-[#526071] mt-1">
              {isPreviewMode
                ? 'Semua perubahan di mode pratinjau dapat dicoba langsung tanpa memengaruhi database produksi.'
                : 'Semua perubahan tersimpan langsung ke PostgreSQL melalui /api/v1.'}
            </p>
          </div>

          {isPreviewMode && <button
            type="button"
            onClick={() => {
              setAccountOpen(false);
              onOpenStudentPortal();
            }}
            className="w-full btn-primary-blue"
          >
            Buka Portal Mahasiswa
          </button>}

          <button
            type="button"
            onClick={() => {
              setAccountOpen(false);
              onOpenLanding?.();
            }}
            className="w-full btn-ghost"
          >
            Lihat Halaman Utama Publik
          </button>

          {currentUser && !isPreviewMode ? (
            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                onLogout?.();
              }}
              className="w-full btn-ghost"
            >
              Keluar dari Sesi ({currentUser.phone})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAccountOpen(false);
                onOpenAuth();
              }}
              className="w-full btn-ghost"
            >
              Masuk / Daftar via OTP WhatsApp
            </button>
          )}
        </div>
      </Modal>
    </div>
  );
}
