import React, { useEffect, useMemo, useRef, useState } from 'react';
import './HomePage.css';
import namirimsLogo from '../../assets/namirims-marun.png';
import stampBatikCrest from '../../generated/stamp-batik-crest-720.avif';
import { LogOut, Menu, X } from 'lucide-react';
import { Avatar } from '../../components/Avatar.jsx';
import {
  IconArrowUpRight,
  IconChevronRight,
  IconInbox,
  IconLock,
  KitchenLoadIcon,
} from '../../components/Icons.jsx';
import {
  PREVIEW_TODAY_ISO,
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

function buildStampPath(w, h, r = 4.5, pitch = 14, minTab = 5) {
  if (!w || !h || w < r * 4 || h < r * 4) return '';
  const calc = (len) => {
    const avail = len - 2 * minTab;
    const count = Math.max(1, Math.floor((avail + (pitch - 2 * r)) / pitch));
    const used = (count - 1) * pitch + 2 * r;
    const start = (len - used) / 2;
    return { count, start };
  };
  const hx = calc(w);
  const vy = calc(h);
  const f = (n) => Number(n.toFixed(2));
  const parts = ['M 0 0'];
  for (let i = 0; i < hx.count; i += 1) {
    const x1 = hx.start + i * pitch;
    parts.push(`L ${f(x1)} 0 A ${r} ${r} 0 0 0 ${f(x1 + 2 * r)} 0`);
  }
  parts.push(`L ${f(w)} 0`);
  for (let i = 0; i < vy.count; i += 1) {
    const y1 = vy.start + i * pitch;
    parts.push(`L ${f(w)} ${f(y1)} A ${r} ${r} 0 0 0 ${f(w)} ${f(y1 + 2 * r)}`);
  }
  parts.push(`L ${f(w)} ${f(h)}`);
  for (let i = 0; i < hx.count; i += 1) {
    const x1 = w - (hx.start + i * pitch);
    parts.push(`L ${f(x1)} ${f(h)} A ${r} ${r} 0 0 0 ${f(x1 - 2 * r)} ${f(h)}`);
  }
  parts.push(`L 0 ${f(h)}`);
  for (let i = 0; i < vy.count; i += 1) {
    const y1 = h - (vy.start + i * pitch);
    parts.push(`L 0 ${f(y1)} A ${r} ${r} 0 0 0 0 ${f(y1 - 2 * r)}`);
  }
  parts.push('Z');
  return parts.join(' ');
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
  const [nowTick, setNowTick] = useState(() => new Date());
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);
  const stampRef = useRef(null);
  const [stampSize, setStampSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = stampRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Number(rect.width.toFixed(2));
      const h = Number(rect.height.toFixed(2));
      setStampSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [uiState]);

  const stampPath = useMemo(
    () => buildStampPath(stampSize.w, stampSize.h),
    [stampSize.w, stampSize.h],
  );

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
    const id = window.setInterval(() => setNowTick(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setSelectedDate(isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso());
  }, [isPreviewMode]);

  const greetingWord = getWibGreeting(nowTick);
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
    return parts.join(', ');
  }, [drafts]);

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
  const periodFmt = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta',
  });
  const period = days.length ? periodFmt.formatRange(new Date(days[0].date), new Date(days.at(-1).date)) : '';
  const mobileDays = weeklyLoad.slice(0, 3).flatMap((week) => week.days);
  const mobilePeriod = mobileDays.length ? periodFmt.formatRange(new Date(mobileDays[0].date), new Date(mobileDays.at(-1).date)) : '';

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
            width={1120}
            height={312}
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
            className="relative w-8 h-8 -translate-y-px rounded-[10px] lg:w-9 lg:h-9 lg:translate-y-0 lg:rounded-[var(--radius-control)] bg-white text-[#361413] hover:bg-[#faecdc] shadow-[0_2px_10px_rgba(54,20,19,0.08)] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#821422] focus-visible:ring-offset-2 after:content-[''] after:absolute after:-inset-1.5 lg:after:hidden"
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
              <div className="my-1 h-px bg-[#f0e4d6]" role="separator" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAccountOpen(false);
                  onOpenStudentPortal?.();
                }}
                className="w-full flex items-center gap-2 rounded-[var(--radius-inner)] px-3 py-2.5 text-sm font-medium text-[#361413] hover:bg-[#faecdc] transition-colors"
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

      <section className="kitchen-intro hidden sm:block" aria-labelledby="home-greeting">
        <h1
          id="home-greeting"
          className="text-[26px] sm:text-[34px] font-extrabold text-[#111827] leading-[1.12] tracking-[-0.025em]"
        >
          {greetingWord}, {operatorName}!
          <br />{' '}Daftar masak hari ini.
        </h1>
      </section>

      <div className="kitchen-workspace">
        <div className="kitchen-today">
          <section aria-label="Ringkasan antrean chat" className="home-card queue-summary">
            <button type="button" onClick={onOpenQueue} className="queue-link">
              <span className="queue-icon"><IconInbox className="size-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">
                  {queueUnavailable ? 'Antrean gagal dimuat' : drafts.length ? `${drafts.length} kasus menunggu HITL` : 'Antrean selesai'}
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

          <div className="meal-stamp-wrap home-card">
            <section
              ref={stampRef}
              aria-label="Total porsi disetujui hari ini"
              className="hero-blue-card meal-stamp"
              style={stampPath ? { clipPath: `path("${stampPath}")` } : undefined}
            >
              {stampPath && (
                <svg
                  className="meal-stamp-stroke"
                  viewBox={`0 0 ${stampSize.w} ${stampSize.h}`}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path
                    d={stampPath}
                    fill="none"
                    stroke="#821422"
                    strokeWidth={2}
                    strokeLinejoin="miter"
                    shapeRendering="geometricPrecision"
                  />
                </svg>
              )}
              <div className="meal-overview">
                <div>
                  <h2>Disetujui hari ini</h2>
                  <p className="meal-total">{todayUnavailable ? 'Gagal dimuat' : `${totalToday} porsi`}</p>
                </div>
                {!todayUnavailable && (
                  <dl className="meal-breakdown">
                    <dt>Pagi</dt><dd>{todayStats.morning}</dd>
                    <dt>Sore</dt><dd>{todayStats.afternoon}</dd>
                    <dt>Skip</dt><dd>{todayStats.skipsApproved}</dd>
                  </dl>
                )}
              </div>
              <div className="meal-stamp-body">
                <img
                  src={stampBatikCrest}
                  alt=""
                  aria-hidden="true"
                  width={864}
                  height={874}
                  className="meal-stamp-art"
                />
                <div className="meal-stamp-blur" aria-hidden="true">
                  <span /><span /><span /><span /><span />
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
                      <span className="flex -space-x-2" aria-hidden="true">
                        {customers.slice(0, 3).map((customer) => (
                          <Avatar key={customer.id} name={customer.full_name} size="sm" />
                        ))}
                        {customers.length > 3 && (
                          <span className="grid size-8 place-items-center rounded-full bg-[#5b1019] text-xs font-bold text-white">
                            +{customers.length - 3}
                          </span>
                        )}
                      </span>
                    )}
                    <span className="sr-only">{customers.length} pelanggan</span>
                  </div>
                  <button type="button" onClick={() => onOpenManifest(isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso())}>
                    Daftar Masak <IconChevronRight />
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>

        <section aria-labelledby="beban-dapur-title" className="home-card surface-card kitchen-load">
          <div className="load-heading">
            <h2 id="beban-dapur-title">Beban dapur</h2>
            <p className="load-period">
              {period ? (
                <>
                  <span className="sm:hidden">{mobilePeriod}</span>
                  <span className="hidden sm:inline">{period}</span>
                </>
              ) : 'Jadwal mingguan belum tersedia'}
            </p>
          </div>

          {days.length > 0 && (
            <div className="load-grid">
              <span aria-hidden="true" />
              {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((label) => (
                <span key={label}>{label}</span>
              ))}
              {weeklyLoad.map((week, weekIdx) => (
                <React.Fragment key={week.weekLabel}>
                  <span className={weekIdx >= 3 ? 'load-week load-week-extra' : 'load-week'}>{week.weekLabel}</span>
                  {week.days.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => setSelectedDate(day.date)}
                      aria-pressed={selectedDate === day.date}
                      aria-current={day.date === today ? 'date' : undefined}
                      data-past={day.date < today ? 'true' : undefined}
                      aria-label={`${day.label}: ${day.total} porsi`}
                      title={`${day.label}, ${day.total} porsi`}
                      className={weekIdx >= 3 ? 'load-week-extra' : undefined}
                    >
                      <span className="load-icon"><KitchenLoadIcon portions={day.total} /></span>
                      <span className="load-count">{day.total} <span>porsi</span></span>
                    </button>
                  ))}
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Selected Day / Upcoming Schedule Strip */}
          {showUpcomingOverview ? (
            <div aria-live="polite" className="home-day-summary home-day-overview">
              <div>
                <span className="home-stat-label">Besok</span>
                <strong className="home-stat-value">
                  {tomorrowDay.total > 0 ? `${tomorrowDay.total} porsi` : 'Libur'}
                </strong>
              </div>
              {peakDay ? (
                <button
                  type="button"
                  onClick={() => setSelectedDate(peakDay.date)}
                  className="home-stat-action"
                  aria-label={`Lihat hari terpadat: ${peakDay.label}, ${peakDay.total} porsi`}
                >
                  <span className="home-stat-label">Terpadat</span>
                  <strong className="home-stat-value">{peakDay.total}</strong>
                  <span className="home-stat-sub">
                    {new Intl.DateTimeFormat('id-ID', {
                      day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta',
                    }).format(new Date(peakDay.date))}
                  </span>
                </button>
              ) : (
                <div>
                  <span className="home-stat-label">Terpadat</span>
                  <strong className="home-stat-value">–</strong>
                </div>
              )}
              <div className="home-stat-extra">
                <span className="home-stat-label">7 hari</span>
                <strong className="home-stat-value">{formatInt(next7Total)} porsi</strong>
              </div>
            </div>
          ) : selectedDay && (
            <div aria-live="polite" aria-atomic="true" className="home-day-summary">
              <div className="flex items-center gap-3 min-w-0">
                <span className="load-summary-icon inline-flex items-center justify-center shrink-0">
                  <KitchenLoadIcon portions={selectedDay.total} className="w-10 h-10 sm:w-11 sm:h-11" />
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
                  <p className="text-xs text-[#755347]">
                    {getLoadDescription(selectedDay.total)}
                    {selectedDate !== today && upcomingDays.length > 0 && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          onClick={() => setSelectedDate(today)}
                          className="font-semibold text-[#821422] underline underline-offset-2"
                        >
                          Ringkasan
                        </button>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <dl className="home-day-stats">
                <div>
                  <dt>Total</dt>
                  <dd key={selectedDay.total} className="home-value text-[#821422] font-bold">{selectedDay.total}</dd>
                </div>
                <div>
                  <dt className="inline-flex items-center gap-0.5">
                    Pagi
                    {selectedDay.morningLocked && <IconLock className="w-2.5 h-2.5 text-[#755347]" />}
                  </dt>
                  <dd key={`morning-${selectedDay.morning}`} className="home-value">{selectedDay.morning}</dd>
                </div>
                <div>
                  <dt>Sore</dt>
                  <dd key={`afternoon-${selectedDay.afternoon}`} className="home-value">{selectedDay.afternoon}</dd>
                </div>
              </dl>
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
                <span key={value}><KitchenLoadIcon portions={value} className="size-5" />{label}</span>
              ))}
            </div>
          )}
        </section>

        {/* Adaptive Analytics Summary Card (from Kiemm's analytics) */}
        <section
          aria-labelledby="home-analytics-title"
          className="home-card surface-card relative p-5 space-y-3 lg:col-span-2"
        >
          <div className="min-w-0 pr-12">
            <h2 id="home-analytics-title" className="text-[16px] font-semibold text-[#111827]">
              Perkiraan Belanja &amp; Pola Skip
            </h2>
            <p className="text-[11px] text-[#526071] font-medium mt-0.5">
              Ringkasan cepat dari halaman Prediksi Dapur.
            </p>
          </div>
          {onOpenAnalytics && (
            <button
              type="button"
              onClick={onOpenAnalytics}
              aria-label="Buka Prediksi"
              title="Buka Prediksi"
              className="absolute right-3 top-3 grid size-11 place-items-center rounded-xl text-[#125CE0] hover:bg-[#E8F0FE] transition-colors"
            >
              <IconArrowUpRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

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
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ede9e4] pt-3 text-[#111827]">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold">
                      {analyticsSummary.skipHighlight.label}, {analyticsSummary.skipHighlight.period}
                    </p>
                    <p className="text-xs opacity-90">{analyticsSummary.skipHighlight.detail}</p>
                  </div>
                  <span className="text-lg font-semibold tabular-nums">
                    {analyticsSummary.skipHighlight.rateText}
                  </span>
                </div>
              )}

              {analyticsSummary.progress && (
                <div className="border-l-2 border-[#d97706] pl-3 py-1 space-y-1.5 text-xs text-[#713212]">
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
              <div className="grid grid-cols-1 sm:grid-cols-2 border-t border-[#ede9e4] pt-3 gap-3 sm:gap-0 sm:divide-x sm:divide-[#ede9e4]">
                <div className="min-w-0 sm:pr-4">
                  <p className="text-[11px] text-[#755347]">
                    {analyticsSummary.tomorrow?.isExactTomorrow ? 'Perkiraan besok' : 'Perkiraan terdekat'}
                  </p>
                  {analyticsSummary.tomorrow ? (
                    <>
                      <p className="mt-0.5 text-base font-semibold text-[#111827] tabular-nums">
                        {analyticsSummary.tomorrow.isClosedOrZero
                          ? 'Libur (0 porsi)'
                          : `~${formatInt(analyticsSummary.tomorrow.total)} porsi`}
                      </p>
                      <p className="text-[11px] text-[#755347]">
                        {analyticsSummary.tomorrow.dateLabel}, Pagi{' '}
                        {analyticsSummary.tomorrow.morning == null ? '—' : formatInt(analyticsSummary.tomorrow.morning)}, Sore{' '}
                        {analyticsSummary.tomorrow.afternoon == null ? '—' : formatInt(analyticsSummary.tomorrow.afternoon)}
                      </p>
                    </>
                  ) : (
                    <p className="mt-0.5 text-xs text-[#755347]">
                      {analyticsSummary.staleNote ?? 'Menunggu periode perkiraan berikutnya.'}
                    </p>
                  )}
                </div>

                <div className="min-w-0 pt-3 border-t border-[#ede9e4] sm:pt-0 sm:border-t-0 sm:pl-4">
                  <p className="text-[11px] text-[#755347]">
                    Total belanja ({analyticsSummary.periodSummary.rangeText})
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-[#111827] tabular-nums">
                    {formatInt(analyticsSummary.periodSummary.totalPortions)} porsi
                  </p>
                  {analyticsSummary.periodSummary.busiestDay && (
                    <p className="text-[11px] text-[#755347] truncate">
                      Terpadat: {analyticsSummary.periodSummary.busiestDay}
                    </p>
                  )}
                </div>
              </div>

              {analyticsSummary.skipWarning && (
                <p className="border-l-2 border-[#821422] pl-3 py-0.5 text-xs text-[#563127] leading-relaxed">
                  {analyticsSummary.skipWarning.text}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
