import React, { useMemo, useState } from 'react';
import namirimsLogo from '../../assets/namirims-logo.png';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import {
  IconArrowUpRight,
  IconBell,
  IconInbox,
  IconLock,
  KitchenLoadIcon,
} from '../../components/Icons.jsx';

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
  todayStats,
  auditLogs,
  isPreviewMode,
  currentUser,
  authRequired,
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
  const [selectedDate, setSelectedDate] = useState('2026-11-02');
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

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
    return parts.join(', ') || 'Semua draf sudah ditinjau';
  }, [drafts]);

  const selectedDay = useMemo(() => {
    for (const week of weeklyLoad) {
      const match = week.days.find((d) => d.date === selectedDate);
      if (match) {
        if (match.date === '2026-11-02') {
          return {
            ...match,
            lunch: todayStats.lunch,
            dinner: todayStats.dinner,
            total: todayStats.lunch + todayStats.dinner,
          };
        }
        return match;
      }
    }
    return weeklyLoad[1]?.days[0] ?? null;
  }, [weeklyLoad, selectedDate, todayStats]);

  const urgentCustomerName = useMemo(() => {
    if (urgentDrafts.length === 0) return '';
    const first = urgentDrafts[0];
    return customers.find((c) => c.id === first.customer_id)?.full_name ?? first.chat_key;
  }, [urgentDrafts, customers]);

  const previewAvatarNames = useMemo(
    () => customers.slice(0, 3).map((c) => c.full_name),
    [customers],
  );

  if (uiState === 'loading') {
    return (
      <section aria-busy="true" aria-label="Memuat beranda dapur" className="space-y-4">
        <div className="h-12 w-52 rounded-2xl bg-[#FFF4D2] animate-pulse" />
        <div className="h-24 w-full rounded-[22px] bg-[#FFF4D2] animate-pulse" />
        <div className="h-48 w-full rounded-[22px] bg-[#FDECEC] animate-pulse" />
        <div className="h-64 w-full rounded-[22px] bg-white border border-[#E8D6B5] animate-pulse" />
        <p className="text-sm text-[#5C3A2E] font-medium" role="status">
          Memuat manifest dapur dan antrean HITL hari ini...
        </p>
      </section>
    );
  }

  if (uiState === 'error') {
    return (
      <section className="surface-card p-6 space-y-4" role="alert">
        <h1 className="text-xl font-extrabold text-[#240905]">Gagal memuat data manifest</h1>
        <p className="text-sm text-[#5C3A2E]">
          Koneksi ke server dapur terputus. Periksa jaringan atau muat ulang data manifest hari ini.
        </p>
        <button type="button" onClick={onRetryLoad} className="btn-primary-brand">
          Muat Ulang Data
        </button>
      </section>
    );
  }

  const totalToday = todayStats.lunch + todayStats.dinner;

  return (
    <div className="space-y-5">
      {/* Top Bar (Exact Wireframe Screen 1 Header) */}
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setAccountOpen(true)}
          aria-label="Buka menu akun dan pindah portal"
          className="flex items-center gap-3 text-left rounded-2xl py-1 pr-2 -ml-1 hover:bg-[#FFF8EB] transition-colors"
        >
          <img
            src={namirimsLogo}
            alt="Logo Namirims Catering"
            width={46}
            height={46}
            fetchPriority="high"
            className="w-[46px] h-[46px] object-contain shrink-0 select-none"
          />
          <div>
            <p className="text-xs text-[#5C3A2E] font-medium leading-tight">
              Portal Dapur · {isPreviewMode ? 'Pratinjau' : sseStatus === 'connected' ? 'Online' : 'Sinkron'}
            </p>
            <p className="text-sm font-extrabold text-[#240905] leading-tight mt-0.5">
              Namirims Catering
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setNotifOpen(true)}
          aria-label="Buka notifikasi operasional"
          className="relative w-11 h-11 rounded-full bg-white border border-[#E8D6B5] text-[#240905] hover:bg-[#FFF8EB] inline-flex items-center justify-center shadow-[0_2px_8px_rgba(36,9,5,0.06)]"
        >
          <IconBell className="w-5 h-5" />
          {urgentDrafts.length > 0 && (
            <span
              className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[#C81D08] ring-2 ring-white"
              aria-hidden="true"
            />
          )}
        </button>
      </header>

      {/* Editorial Greeting + WIB Date */}
      <section aria-labelledby="home-greeting">
        <h1
          id="home-greeting"
          className="text-[30px] sm:text-[34px] font-extrabold text-[#240905] leading-[1.12] tracking-[-0.025em]"
        >
          Pagi, Rapid!
          <br />
          Manifest hari ini.
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-[#5C3A2E] font-medium">
          <span>Senin, 2 Nov 2026 · 08:12 WIB</span>
          {isPreviewMode && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FFF4D2] border border-[#E8D6B5] text-[#240905] text-[11px] font-bold">
              Data Pratinjau
            </span>
          )}
        </div>
      </section>

      {/* Live Backend Auth Prompt Banner (when backend is reachable but session cookie not set) */}
      {!isPreviewMode && authRequired && (
        <section
          role="status"
          className="surface-card p-4 border-l-4 border-l-[#C81D08] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <p className="text-sm font-extrabold text-[#240905]">
              Server API terhubung, silakan masuk untuk memuat data live
            </p>
            <p className="text-xs text-[#5C3A2E] mt-0.5">
              Masuk dengan akun Admin Dapur atau Mahasiswa berbasis nomor WhatsApp.
            </p>
          </div>
          <button type="button" onClick={onOpenAuth} className="btn-primary-brand text-xs shrink-0">
            Masuk Sekarang
          </button>
        </section>
      )}

      {/* Desktop 2-column grid for primary operational cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 space-y-5">
          {/* Composite Deep Espresso HITL Alert + Crimson Emergency Strip */}
          <section aria-label="Ringkasan antrean HITL" className="rounded-[22px] overflow-hidden shadow-[0_6px_20px_rgba(36,9,5,0.12)]">
            <div className="bg-[#2B0602] text-white px-4 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="w-11 h-11 rounded-[14px] bg-[#FCE130] text-[#240905] inline-flex items-center justify-center shrink-0">
                  <IconInbox className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[15px] font-extrabold leading-snug text-white tabular-nums">
                    {drafts.length} kasus menunggu HITL
                  </p>
                  <p className="text-xs text-[#FFE896] truncate mt-0.5">{pendingSummary}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenQueue}
                aria-label="Buka antrean HITL"
                className="w-11 h-11 rounded-full bg-[#FCE130] hover:bg-[#EFD214] text-[#240905] inline-flex items-center justify-center shrink-0 transition-transform active:scale-95"
              >
                <IconArrowUpRight className="w-5 h-5" />
              </button>
            </div>

            {urgentDrafts.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenDraft(urgentDrafts[0].id)}
                className="w-full min-h-[44px] bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-bold px-4 py-2.5 text-center transition-colors"
              >
                {urgentDrafts.length} kasus darurat dari {urgentCustomerName}
              </button>
            )}
          </section>

          {/* Hero Namirims Red Card: Porsi Disetujui Hari Ini */}
          <section aria-label="Total porsi disetujui hari ini" className="hero-brand-card p-5 sm:p-6">
            <p className="text-[11px] font-bold tracking-[0.06em] uppercase text-[#FFE896]">
              PORSI DISETUJUI HARI INI
            </p>
            <p className="mt-2 text-[44px] sm:text-[48px] font-extrabold leading-none tracking-[-0.03em] text-[#FCE130] tabular-nums">
              {totalToday} porsi
            </p>
            <p className="mt-2.5 text-sm text-white/95 font-medium tabular-nums">
              Siang {todayStats.lunch} · Malam {todayStats.dinner} · {todayStats.skipsApproved} skip disetujui
            </p>

            <div className="mt-3.5 flex flex-wrap gap-2">
              <span className="px-3 py-1 rounded-full bg-[#2B0602]/35 text-white text-xs font-semibold tabular-nums">
                Siang: {todayStats.lunch}
              </span>
              <span className="px-3 py-1 rounded-full bg-[#2B0602]/35 text-white text-xs font-semibold tabular-nums">
                Malam: {todayStats.dinner}
              </span>
              <span className="px-3 py-1 rounded-full bg-[#2B0602]/35 text-white text-xs font-semibold tabular-nums">
                {todayStats.skipsApproved} Skip Disetujui
              </span>
            </div>

            <div className="mt-5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onOpenManifest(selectedDate)}
                className="min-h-[44px] px-5 rounded-full bg-[#FCE130] hover:bg-[#EFD214] text-[#240905] text-sm font-extrabold transition-colors active:scale-98"
              >
                Tinjau Manifest
              </button>

              <div className="flex items-center -space-x-2" aria-label={`${customers.length} pelanggan aktif`}>
                {previewAvatarNames.map((name) => (
                  <Avatar key={name} name={name} size="sm" className="ring-2 ring-[#C81D08]" />
                ))}
                <span className="w-8 h-8 rounded-full bg-[#2B0602] text-[#FCE130] text-xs font-extrabold inline-flex items-center justify-center ring-2 ring-[#C81D08] tabular-nums">
                  +{Math.max(0, customers.length - 3)}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Right / Lower Column: Beban Dapur 3-Week Matrix */}
        <section
          aria-labelledby="beban-dapur-title"
          className="lg:col-span-7 surface-card p-5"
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 id="beban-dapur-title" className="text-[17px] font-extrabold text-[#240905]">
              Beban dapur
            </h2>
            <button
              type="button"
              onClick={onOpenAnalytics}
              className="min-h-[44px] px-3 rounded-xl text-xs font-bold text-[#C81D08] hover:bg-[#FFF4D2] transition-colors"
            >
              Prediksi 7 Hari
            </button>
          </div>

          {/* 3-Week Kitchen Load Calendar Grid */}
          <div className="overflow-x-auto">
            <div className="min-w-[290px]">
              <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] items-center gap-y-2.5 text-center">
                <div />
                {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
                  <span key={d} className="text-[11px] font-semibold text-[#5C3A2E]">
                    {d}
                  </span>
                ))}

                {weeklyLoad.map((week) => (
                  <React.Fragment key={week.weekLabel}>
                    <span className="text-[11px] font-semibold text-[#5C3A2E] text-left pr-1 tabular-nums">
                      {week.weekLabel}
                    </span>
                    {week.days.map((day) => {
                      const isToday = day.date === '2026-11-02';
                      const effectiveTotal = isToday ? totalToday : day.total;
                      const isSelected = selectedDate === day.date;
                      return (
                        <div key={day.date} className="flex items-center justify-center">
                          <button
                            type="button"
                            onClick={() => setSelectedDate(day.date)}
                            aria-pressed={isSelected}
                            aria-label={`${day.label}: ${effectiveTotal} porsi`}
                            className={`w-11 h-11 rounded-[14px] inline-flex items-center justify-center transition-colors ${
                              isSelected
                                ? 'bg-[#C81D08] text-[#FCE130] shadow-[0_4px_12px_rgba(200,29,8,0.28)]'
                                : 'text-[#C81D08] hover:bg-[#FFF4D2]'
                            }`}
                          >
                            <KitchenLoadIcon portions={effectiveTotal} className="w-5 h-5" />
                          </button>
                        </div>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>

          {/* Selected Day Summary Strip */}
          {selectedDay && (
            <div className="mt-4 rounded-[18px] border border-[#E8D6B5] bg-[#FFF8EB] px-3.5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[12px] bg-[#C81D08] text-[#FCE130] inline-flex items-center justify-center shrink-0">
                  <KitchenLoadIcon portions={selectedDay.total} className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#240905] truncate">
                    {selectedDay.label}
                  </p>
                  <p className="text-xs text-[#5C3A2E]">{getLoadDescription(selectedDay.total)}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-extrabold text-[#240905] tabular-nums">
                  <span className="text-[#C81D08] text-base">{selectedDay.total}</span> porsi
                </p>
                <p className="text-[11px] text-[#5C3A2E] font-medium inline-flex items-center gap-1 tabular-nums">
                  <span>Siang {selectedDay.lunch}</span>
                  {selectedDay.lunchLocked && <IconLock className="w-3 h-3 text-[#5C3A2E]" />}
                  <span>· Malam {selectedDay.dinner}</span>
                </p>
              </div>
            </div>
          )}

          {/* Legend Row matching Wireframe */}
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C3A2E] font-medium pt-1">
            <span className="inline-flex items-center gap-1.5">
              <KitchenLoadIcon portions={0} /> Tidak ada
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#C81D08]">
              <KitchenLoadIcon portions={20} className="w-3.5 h-3.5" />
              <span className="text-[#5C3A2E]">1-40</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#C81D08]">
              <KitchenLoadIcon portions={55} className="w-3.5 h-3.5" />
              <span className="text-[#5C3A2E]">41-65</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#C81D08]">
              <KitchenLoadIcon portions={75} className="w-3.5 h-3.5" />
              <span className="text-[#5C3A2E]">66-85</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#C81D08]">
              <KitchenLoadIcon portions={90} className="w-3.5 h-3.5" />
              <span className="text-[#5C3A2E]">86+</span>
            </span>
          </div>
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
              className="w-full text-left p-3.5 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] hover:bg-[#FEE2E2] transition-colors"
            >
              <p className="text-xs font-extrabold text-[#991B1B] uppercase tracking-wide">
                Darurat P0 · Perlu Tindakan Segera
              </p>
              <p className="text-sm font-bold text-[#240905] mt-1">{urgentDrafts[0].title}</p>
              <p className="text-xs text-[#5C3A2E] mt-0.5">
                Pelanggan: {urgentCustomerName} · Klik untuk tangani langsung
              </p>
            </button>
          )}

          {auditLogs.slice(0, 5).map((log) => (
            <div key={log.id} className="p-3.5 rounded-2xl bg-[#FFF8EB] border border-[#E8D6B5]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-[#240905]">{log.title}</p>
                <span className="text-[11px] font-semibold text-[#5C3A2E] shrink-0">
                  {log.timestamp}
                </span>
              </div>
              <p className="text-xs text-[#5C3A2E] mt-1">{log.detail}</p>
            </div>
          ))}
        </div>
      </Modal>

      {/* Account & Portal Switcher Modal */}
      <Modal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        title="Portal Dapur Namirims"
        subtitle="Pilih tampilan portal atau hubungkan sesi akun ke server API."
      >
        <div className="space-y-3">
          <div className="p-4 rounded-2xl bg-[#FFF8EB] border border-[#E8D6B5]">
            <p className="text-xs font-bold text-[#5C3A2E] uppercase">Status Koneksi</p>
            <p className="text-sm font-extrabold text-[#240905] mt-1">
              {isPreviewMode
                ? 'Mode Pratinjau Lokal (Backend offline)'
                : currentUser
                  ? `Terhubung · ${currentUser.full_name} (${currentUser.role})`
                  : 'Server API Aktif (Belum masuk sesi)'}
            </p>
            <p className="text-xs text-[#5C3A2E] mt-1">
              {isPreviewMode
                ? 'Semua perubahan di mode pratinjau dapat dicoba langsung tanpa memengaruhi database produksi.'
                : 'Semua perubahan tersimpan langsung ke PostgreSQL melalui /api/v1.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setAccountOpen(false);
              onOpenStudentPortal();
            }}
            className="w-full btn-primary-brand"
          >
            Buka Portal Mahasiswa (/order)
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountOpen(false);
              onOpenLanding?.();
            }}
            className="w-full btn-ghost"
          >
            Lihat Halaman Utama Publik (/)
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
