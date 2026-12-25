import React, { useMemo, useState } from 'react';
import { AlertTriangle, ClipboardList, FileText, MapPin, Search, Sun, Sunset } from 'lucide-react';
import './ManifestPage.css';
import { AdminHeader } from './AdminHeader.jsx';
import { Avatar } from '../../components/Avatar.jsx';
import { DietaryBadges } from '../../components/DietaryBadges.jsx';
import { Modal } from '../../components/Modal.jsx';
import {
  IconChevronRight,
  IconCopy,
  IconWhatsApp,
} from '../../components/Icons.jsx';
import { PREVIEW_TODAY_ISO, nowWibMinutes, todayWibIso } from '../../lib/wib.js';

const STATUS_OPTIONS = [
  { value: 'SCHEDULED', label: 'Dimasak', hint: 'Masuk daftar masak & antar' },
  { value: 'DELIVERED', label: 'Terkirim', hint: 'Sudah diterima pelanggan' },
  { value: 'SKIPPED', label: 'Skip', hint: 'Dilewati, diganti di akhir jadwal' },
  { value: 'CANCELLED', label: 'Batal', hint: 'Dibatalkan manual oleh admin' },
];

const STATUS_LABELS = {
  SCHEDULED: 'Dimasak',
  DELIVERED: 'Terkirim',
  SKIPPED: 'Skip',
  CANCELLED: 'Batal',
};

const SOURCE_LABELS = {
  SYSTEM: 'Sistem',
  WEB_PORTAL: 'Portal Mahasiswa',
  HITL_WA: 'Antrean WhatsApp',
  ADMIN_MANUAL: 'Ubah manual Admin',
};

function defaultSessionForNow() {
  return nowWibMinutes() < 10 * 60 ? 'morning' : 'afternoon';
}

function formatCompactDate(dateIso) {
  if (!dateIso) return 'Tgl';
  const parsed = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

function formatShortDate(dateIso) {
  if (!dateIso) return 'Pilih tanggal';
  const parsed = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

function shiftIsoDate(dateIso, deltaDays) {
  const base = dateIso || todayWibIso();
  const parsed = new Date(`${base}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return base;
  parsed.setUTCDate(parsed.getUTCDate() + deltaDays);
  return parsed.toISOString().slice(0, 10);
}

function hasSpecialNote(row) {
  return (row.allergens?.length || 0) > 0 || Boolean(row.dietary_notes?.trim());
}

function formatDietarySummary(row) {
  const parts = [];
  if (row.allergens?.length) parts.push(`Alergi: ${row.allergens.join(', ')}`);
  if (row.dietary_notes?.trim()) parts.push(row.dietary_notes.trim());
  return parts.join(', ');
}

function buildShareText(date, session, rows) {
  const sessionLabel = session === 'morning' ? 'PAGI' : 'SORE';
  const lines = [
    `*DAFTAR MASAK NAMIRIMS (${date})*`,
    `Sesi: ${sessionLabel}, Total Dimasak: ${rows.length} porsi`,
    '',
  ];
  rows.forEach((r, idx) => {
    const notes = [
      r.allergens?.length ? `ALERGI: ${r.allergens.join(', ')}` : '',
      r.dietary_notes?.trim() || '',
    ]
      .filter(Boolean)
      .join(', ');
    lines.push(`${idx + 1}. ${r.full_name} (${r.room_detail})${notes ? ` — [${notes}]` : ''}`);
  });
  return lines.join('\n').trim();
}

function IconChevronLeft({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

function IconChevronDown({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function ManifestPage({
  date,
  deliveries,
  isPreviewMode,
  uiState = 'ready',
  dayState = 'ready',
  onBack,
  onRetryLoad,
  onChangeDate,
  onChangeDeliveryStatus,
  onFinalizeSession,
}) {
  const [session, setSession] = useState(defaultSessionForNow);
  const [clusterFilter, setClusterFilter] = useState('ALL');
  const [query, setQuery] = useState('');
  const [selectedRowId, setSelectedRowId] = useState(null);
  const [pendingStatus, setPendingStatus] = useState(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalizeError, setFinalizeError] = useState('');
  const [copied, setCopied] = useState(false);
  const [showDelivered, setShowDelivered] = useState(false);
  const [showNotCooked, setShowNotCooked] = useState(false);

  const todayRef = isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso();
  const sessionLabel = session === 'morning' ? 'Pagi' : 'Sore';

  const sessionDeliveries = useMemo(
    () =>
      deliveries.filter(
        (d) => d.session === session && (!d.delivery_date || d.delivery_date === date),
      ),
    [deliveries, session, date],
  );

  const selectedRow = useMemo(
    () => sessionDeliveries.find((r) => r.id === selectedRowId) || null,
    [sessionDeliveries, selectedRowId],
  );

  const scheduledRows = useMemo(
    () => sessionDeliveries.filter((d) => d.status === 'SCHEDULED'),
    [sessionDeliveries],
  );
  const deliveredRows = useMemo(
    () => sessionDeliveries.filter((d) => d.status === 'DELIVERED'),
    [sessionDeliveries],
  );
  const skippedRows = useMemo(
    () => sessionDeliveries.filter((d) => d.status === 'SKIPPED'),
    [sessionDeliveries],
  );
  const cancelledRows = useMemo(
    () => sessionDeliveries.filter((d) => d.status === 'CANCELLED'),
    [sessionDeliveries],
  );
  const notCookedRows = useMemo(
    () => [...skippedRows, ...cancelledRows],
    [skippedRows, cancelledRows],
  );
  const activeSafetyRows = useMemo(
    () => scheduledRows.filter(hasSpecialNote),
    [scheduledRows],
  );
  const allergenOrderCount = useMemo(
    () => scheduledRows.filter((row) => (row.allergens?.length || 0) > 0).length,
    [scheduledRows],
  );

  const buildingStats = useMemo(() => {
    const map = new Map();
    scheduledRows.forEach((d) => {
      const name = d.dorm_cluster?.trim() || 'Tanpa gedung';
      const cur = map.get(name) || { name, count: 0, skipped: 0, hasAllergen: false };
      cur.count += 1;
      if ((d.allergens?.length || 0) > 0) cur.hasAllergen = true;
      map.set(name, cur);
    });
    skippedRows.forEach((d) => {
      const name = d.dorm_cluster?.trim() || 'Tanpa gedung';
      if (!map.has(name)) return;
      map.get(name).skipped += 1;
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'id', { numeric: true }));
  }, [scheduledRows, skippedRows]);

  const showMobileSearch = scheduledRows.length >= 6 || Boolean(query.trim());

  const visibleScheduled = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scheduledRows
      .filter((row) => {
        if (clusterFilter !== 'ALL' && (row.dorm_cluster?.trim() || 'Tanpa gedung') !== clusterFilter) {
          return false;
        }
        if (!q) return true;
        const hay = [
          row.full_name,
          row.room_detail,
          row.dorm_cluster,
          row.dietary_notes,
          ...(row.allergens || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const clusterCmp = String(a.dorm_cluster || '').localeCompare(
          String(b.dorm_cluster || ''),
          'id',
          { numeric: true },
        );
        if (clusterCmp !== 0) return clusterCmp;
        const roomCmp = String(a.room_detail || '').localeCompare(
          String(b.room_detail || ''),
          'id',
          { numeric: true },
        );
        if (roomCmp !== 0) return roomCmp;
        return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'id');
      });
  }, [scheduledRows, clusterFilter, query]);

  const shareText = useMemo(
    () => buildShareText(date, session, visibleScheduled),
    [date, session, visibleScheduled],
  );
  const shareWaHref = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const sessionCompleted = scheduledRows.length === 0 && deliveredRows.length > 0;
  const isWrongDate = date !== todayRef;
  const isBeforeAfternoonCutoff =
    session === 'afternoon' && date === todayRef && nowWibMinutes() < 12 * 60;

  function openRowSheet(rowId) {
    const row = sessionDeliveries.find((r) => r.id === rowId);
    setStatusError('');
    setPendingStatus(row?.status || null);
    setSelectedRowId(rowId);
  }

  function closeRowSheet() {
    if (updatingStatus) return;
    setSelectedRowId(null);
    setPendingStatus(null);
    setStatusError('');
  }

  function handleSwitchSession(next) {
    setSession(next);
    setClusterFilter('ALL');
    setQuery('');
    setSelectedRowId(null);
    setPendingStatus(null);
  }

  function handleSessionKeyDown(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = session === 'morning' ? 'afternoon' : 'morning';
    handleSwitchSession(next);
    const tabs = Array.from(e.currentTarget.querySelectorAll('[role="tab"]'));
    const nextTab = tabs[next === 'morning' ? 0 : 1];
    nextTab?.focus();
  }

  function handleDateChange(nextDate) {
    if (!nextDate) return;
    onChangeDate?.(nextDate);
    setClusterFilter('ALL');
    setQuery('');
    setSelectedRowId(null);
    setPendingStatus(null);
  }

  async function handleConfirmStatus() {
    if (!selectedRow || !pendingStatus || updatingStatus) return;
    if (pendingStatus === selectedRow.status) {
      closeRowSheet();
      return;
    }
    setUpdatingStatus(true);
    setStatusError('');
    try {
      await onChangeDeliveryStatus(selectedRow.id, pendingStatus);
      setSelectedRowId(null);
      setPendingStatus(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Gagal mengubah status porsi.');
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleFinalize() {
    setFinalizing(true);
    setFinalizeError('');
    try {
      await onFinalizeSession(date, session);
      setConfirmOpen(false);
    } catch (err) {
      setFinalizeError(err.message);
    } finally {
      setFinalizing(false);
    }
  }

  async function handleCopyManifest() {
    if (visibleScheduled.length === 0) return;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  if (uiState === 'loading') {
    return (
      <div className="space-y-4" aria-busy="true" role="status">
        <div className="h-12 w-48 bg-[#eaeaea] rounded-2xl animate-pulse" />
        <div className="h-12 w-full bg-[#eaeaea] rounded-2xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-[2fr_3fr] gap-5">
          <div className="h-56 bg-[#d8d8d8] rounded-[22px] animate-pulse" />
          <div className="h-72 bg-white border border-[#e5e5e5] rounded-[22px] animate-pulse" />
        </div>
        <p className="text-xs text-[#755347]">Memuat daftar masak...</p>
      </div>
    );
  }

  const loadError = (
    <div className="surface-card p-6 space-y-3" role="alert">
      <h2 className="text-lg font-semibold text-[#361413]">Daftar masak gagal dimuat</h2>
      <p className="text-sm text-[#755347]">
        Gagal mengambil daftar porsi dari server. Periksa koneksi lalu coba muat ulang.
      </p>
      {onRetryLoad && (
        <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
          Muat Ulang
        </button>
      )}
    </div>
  );
  if (uiState === 'error') return loadError;

  const notCookedMeta = [
    skippedRows.length > 0 ? `${skippedRows.length} skip` : '',
    cancelledRows.length > 0 ? `${cancelledRows.length} batal` : '',
  ]
    .filter(Boolean)
    .join(', ');

  const activeMeta =
    clusterFilter !== 'ALL' || query.trim()
      ? `${visibleScheduled.length} porsi`
      : `${scheduledRows.length} porsi, ${buildingStats.length} gedung`;

  const statusChanged = selectedRow && pendingStatus && pendingStatus !== selectedRow.status;
  const noteOnlyCount = activeSafetyRows.length - allergenOrderCount;
  const sessionIcon = session === 'morning'
    ? <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
    : <Sunset className="w-4 h-4 shrink-0" aria-hidden="true" />;

  function renderUrgentCard() {
    if (activeSafetyRows.length === 0) return null;
    const primary = activeSafetyRows[0];
    const safetyBuildingCount = new Set(
      activeSafetyRows.map((r) => r.dorm_cluster?.trim() || 'Tanpa gedung'),
    ).size;
    const title = activeSafetyRows.length === 1
      ? formatDietarySummary(primary)
      : `${activeSafetyRows.length} porsi perlu perhatian`;
    const desc = activeSafetyRows.length === 1
      ? `${primary.full_name} (${primary.room_detail}) — pastikan bahan terpisah saat memasak.`
      : activeSafetyRows
          .slice(0, 2)
          .map((r) => `${r.full_name} (${r.room_detail}): ${formatDietarySummary(r)}`)
          .join(' · ')
          + (activeSafetyRows.length > 2 ? ` +${activeSafetyRows.length - 2} lainnya` : '');

    return (
      <section className="manifest-urgent-tray" aria-label="Perhatian alergi dan pantangan">
        <div className="manifest-urgent-card">
          <p className="manifest-urgent-title">{title}</p>
          <p className="manifest-urgent-desc">{desc}</p>
          <div className="manifest-urgent-foot-inner">
            <div className="manifest-avatar-stack">
              {activeSafetyRows.slice(0, 4).map((row) => (
                <Avatar key={row.id} name={row.full_name} size="sm" />
              ))}
            </div>
            <button
              type="button"
              onClick={() => openRowSheet(primary.id)}
              className="manifest-urgent-btn"
            >
              <span>{allergenOrderCount > 0 ? 'Wajib cek' : 'Lihat'}</span>
              <IconChevronRight className="w-3.5 h-3.5 text-[#7c534c]" />
            </button>
          </div>
        </div>
        <div className="manifest-urgent-meta">
          <span className="manifest-urgent-counters">
            <span className="manifest-urgent-counter" title={`${allergenOrderCount} alergi`}>
              <AlertTriangle className="w-3.5 h-3.5 text-[#b42318]" aria-hidden="true" />
              {allergenOrderCount}
            </span>
            <span className="manifest-urgent-counter" title={`${Math.max(0, noteOnlyCount)} catatan`}>
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              {Math.max(0, noteOnlyCount)}
            </span>
            <span className="manifest-urgent-counter" title={`${safetyBuildingCount} gedung`}>
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
              {safetyBuildingCount}
            </span>
          </span>
          <span>{formatCompactDate(date)}</span>
        </div>
      </section>
    );
  }

  return (
    <div className="manifest-page">
      <div className="manifest-top">
        <AdminHeader
          onBack={onBack}
          preview={isPreviewMode}
          subtitle={
            <span className="inline-flex flex-wrap items-center gap-x-1.5">
              <span>
                {session === 'morning'
                  ? 'Batas skip sesi Pagi, 00.00 WIB (H-1)'
                  : 'Batas skip sesi Sore, 12.00 WIB'}
              </span>
              {date !== todayRef && (
                <button
                  type="button"
                  onClick={() => handleDateChange(todayRef)}
                  className="manifest-today-link"
                >
                  Kembali ke hari ini
                </button>
              )}
            </span>
          }
        >
          Daftar Masak
        </AdminHeader>

        {/* Group 1: Unified Shift & Count Card (mobile) / clean top-right bar (desktop) */}
        <div className="manifest-shift-box">
          <div className="manifest-controls" role="region" aria-label="Tanggal dan sesi masak">
            <div className="manifest-date-bar">
              <button
                type="button"
                onClick={() => handleDateChange(shiftIsoDate(date, -1))}
                aria-label="Tanggal sebelumnya"
                className="manifest-date-step"
              >
                <IconChevronLeft />
              </button>
              <label className="hitl-date manifest-date-trigger">
                <span className="sm:hidden">{formatCompactDate(date)}</span>
                <span className="hidden sm:inline">{formatShortDate(date)}</span>
                <IconChevronDown className="w-3.5 h-3.5 text-[#755347] shrink-0" />
                <input
                  id="manifest-date-picker"
                  type="date"
                  aria-label="Pilih tanggal daftar masak"
                  value={date}
                  onChange={(e) => handleDateChange(e.target.value)}
                />
              </label>
              <button
                type="button"
                onClick={() => handleDateChange(shiftIsoDate(date, 1))}
                aria-label="Tanggal berikutnya"
                className="manifest-date-step"
              >
                <IconChevronRight />
              </button>
            </div>

            <div
              className="manifest-session-tabs"
              role="tablist"
              aria-label="Pilih sesi makan"
              onKeyDown={handleSessionKeyDown}
            >
              {[
                { id: 'morning', label: 'Pagi' },
                { id: 'afternoon', label: 'Sore' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={session === tab.id}
                  tabIndex={session === tab.id ? 0 : -1}
                  onClick={() => handleSwitchSession(tab.id)}
                  className="manifest-session-tab"
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="manifest-shift-foot" aria-label={`Ringkasan sesi ${sessionLabel}`}>
            <span className="manifest-shift-total inline-flex items-center gap-1.5">
              {sessionIcon}
              <span>
                {sessionCompleted
                  ? `${deliveredRows.length} porsi selesai`
                  : `${scheduledRows.length} porsi dimasak`}
              </span>
            </span>
            <span className="manifest-shift-meta">
              {skippedRows.length} skip · {deliveredRows.length} kirim
              {cancelledRows.length > 0 ? ` · ${cancelledRows.length} batal` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Never present an unknown day as a day without cooking. */}
      {dayState === 'error' ? loadError : dayState === 'loading' ? (
        <p className="surface-card p-6 text-sm text-[#755347]" role="status">Memuat daftar masak...</p>
      ) : <div className="manifest-workspace">
        {/* LEFT COLUMN (Primary workspace): Group 2 Safety Strip (mobile) + Group 3 Visitly Packing List */}
        <div className="manifest-main-col manifest-enter">
          {/* Group 2 (Mobile): Expanded 2-layer glassy red-tinted allergen card (matches desktop rail) */}
          {activeSafetyRows.length > 0 && (
            <div className="manifest-urgent-mobile">
              {renderUrgentCard()}
            </div>
          )}

          {/* Group 3: Visitly Recessed Matte Tray Packing List (Search + Building Chips INSIDE tray!) */}
          <section className="manifest-tray" aria-label="Daftar pengantaran">
            <div className="manifest-tray-head">
              <h2 className="manifest-tray-heading">
                <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {clusterFilter === 'ALL' ? 'Daftar Pengantaran' : `Gedung ${clusterFilter}`}
                </span>
              </h2>
              <span className="manifest-tray-meta">
                {!sessionCompleted && scheduledRows.length > 0 && <span>{activeMeta}</span>}
                {(clusterFilter !== 'ALL' || query.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setClusterFilter('ALL');
                      setQuery('');
                    }}
                    className="manifest-reset-link"
                  >
                    Reset
                  </button>
                )}
              </span>
            </div>

            {scheduledRows.length > 0 && (
              <div className={showMobileSearch ? 'relative' : 'relative hidden md:block'}>
                <label htmlFor="manifest-search" className="sr-only">
                  Cari nama, kamar, atau alergi
                </label>
                <Search
                  className="w-4 h-4 text-[#826f65] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="manifest-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama, kamar, atau alergi..."
                  className="manifest-search"
                />
              </div>
            )}

            {buildingStats.length > 1 && (
              <div className="manifest-cluster-strip" role="group" aria-label="Filter gedung">
                <button
                  type="button"
                  aria-pressed={clusterFilter === 'ALL'}
                  onClick={() => setClusterFilter('ALL')}
                  className="manifest-cluster-pill"
                >
                  Semua ({scheduledRows.length})
                </button>
                {buildingStats.map(({ name, count }) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={clusterFilter === name}
                    onClick={() => setClusterFilter(clusterFilter === name ? 'ALL' : name)}
                    className="manifest-cluster-pill"
                  >
                    {name} ({count})
                  </button>
                ))}
              </div>
            )}

            <div className="manifest-tray-inner">
              {sessionCompleted ? (
                <div className="manifest-state-card">
                  <h3>Sesi {sessionLabel} selesai</h3>
                  <p>
                    Semua {deliveredRows.length} porsi telah ditandai terkirim. Buka daftar di bawah jika perlu koreksi.
                  </p>
                </div>
              ) : visibleScheduled.length === 0 ? (
                <div className="manifest-state-card">
                  <h3>
                    {scheduledRows.length === 0
                      ? `Belum ada porsi sesi ${sessionLabel}`
                      : 'Tidak ada hasil sesuai filter'}
                  </h3>
                  <p>
                    {scheduledRows.length === 0
                      ? 'Pilih sesi atau tanggal lain untuk melihat jadwal pengantaran.'
                      : 'Hapus kata kunci atau pilih gedung lain.'}
                  </p>
                  {(clusterFilter !== 'ALL' || query.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setClusterFilter('ALL');
                        setQuery('');
                      }}
                      className="manifest-reset-link mt-1 mx-auto"
                    >
                      Tampilkan semua
                    </button>
                  )}
                </div>
              ) : (
                <ul className="manifest-visit-list">
                  {visibleScheduled.map((row) => {
                    const hasAllergen = (row.allergens?.length || 0) > 0;
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          data-allergen={hasAllergen ? 'true' : undefined}
                          onClick={() => openRowSheet(row.id)}
                          className="manifest-visit-row"
                        >
                          <span className="manifest-visit-room">{row.room_detail}</span>
                          <Avatar name={row.full_name} size="sm" />
                          <span className="manifest-visit-body">
                            <span className="manifest-visit-name">{row.full_name}</span>
                            {hasSpecialNote(row) && (
                              <DietaryBadges
                                allergens={row.allergens}
                                dietaryNotes={row.dietary_notes}
                                className="mt-0.5"
                              />
                            )}
                          </span>
                          <IconChevronRight className="w-4 h-4 shrink-0 text-[#9a877c]" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* Collapsible Delivered Tray */}
          {deliveredRows.length > 0 && (
            <section className="manifest-tray" aria-label="Porsi selesai diantar">
              <button
                type="button"
                aria-expanded={showDelivered}
                onClick={() => setShowDelivered((v) => !v)}
                className="manifest-collapse-trigger"
              >
                <span className="manifest-tray-heading">Selesai Diantar</span>
                <span className="manifest-tray-meta">
                  <span>{deliveredRows.length} terkirim</span>
                  <IconChevronDown
                    className={`w-4 h-4 transition-transform ${showDelivered ? 'rotate-180' : ''}`}
                  />
                </span>
              </button>
              {showDelivered && (
                <div className="manifest-tray-inner">
                  <ul className="manifest-visit-list">
                    {deliveredRows.map((row) => (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => openRowSheet(row.id)}
                          className="manifest-visit-row"
                        >
                          <span className="manifest-visit-room">{row.room_detail}</span>
                          <Avatar name={row.full_name} size="sm" />
                          <span className="manifest-visit-body">
                            <span className="manifest-visit-name">{row.full_name}</span>
                            <span className="manifest-visit-sub">{row.dorm_cluster || 'Terkirim'}</span>
                          </span>
                          <span className="manifest-visit-tag" data-tone="delivered">Terkirim</span>
                          <IconChevronRight className="w-4 h-4 shrink-0 text-[#9a877c]" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Collapsible Not Cooked Tray */}
          {notCookedRows.length > 0 && (
            <section className="manifest-tray" aria-label="Porsi tidak dimasak">
              <button
                type="button"
                aria-expanded={showNotCooked}
                onClick={() => setShowNotCooked((v) => !v)}
                className="manifest-collapse-trigger"
              >
                <span className="manifest-tray-heading">Tidak Dimasak</span>
                <span className="manifest-tray-meta">
                  <span>{notCookedMeta}</span>
                  <IconChevronDown
                    className={`w-4 h-4 transition-transform ${showNotCooked ? 'rotate-180' : ''}`}
                  />
                </span>
              </button>
              {showNotCooked && (
                <div className="manifest-tray-inner">
                  <ul className="manifest-visit-list">
                    {notCookedRows.map((row) => (
                      <li key={row.id}>
                        <button
                          type="button"
                          data-muted="true"
                          onClick={() => openRowSheet(row.id)}
                          className="manifest-visit-row"
                        >
                          <span className="manifest-visit-room">{row.room_detail}</span>
                          <Avatar name={row.full_name} size="sm" className="opacity-60" />
                          <span className="manifest-visit-body">
                            <span className="manifest-visit-name">{row.full_name}</span>
                            <span className="manifest-visit-sub">{row.dorm_cluster || 'Dilewati'}</span>
                          </span>
                          <span
                            className="manifest-visit-tag"
                            data-tone={row.status === 'SKIPPED' ? 'skipped' : 'cancelled'}
                          >
                            {STATUS_LABELS[row.status]}
                          </span>
                          <IconChevronRight className="w-4 h-4 shrink-0 text-[#9a877c]" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Mobile hand-off & closeout bar (hidden on lg: where sticky right rail takes over) */}
          <div className="manifest-actions-mobile">
            <div className="manifest-actions-pair">
              <a
                href={visibleScheduled.length === 0 ? undefined : shareWaHref}
                target={visibleScheduled.length === 0 ? undefined : '_blank'}
                rel={visibleScheduled.length === 0 ? undefined : 'noreferrer'}
                aria-disabled={visibleScheduled.length === 0 ? 'true' : undefined}
                onClick={(e) => {
                  if (visibleScheduled.length === 0) e.preventDefault();
                }}
                className="btn-dark-pill no-underline text-sm"
              >
                <IconWhatsApp className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">Kirim ke WA</span>
              </a>

              <button
                type="button"
                disabled={finalizing || scheduledRows.length === 0}
                onClick={() => { setFinalizeError(''); setConfirmOpen(true); }}
                className="btn-primary-blue text-sm"
              >
                <span className="truncate">
                  {finalizing
                    ? 'Memproses...'
                    : sessionCompleted
                      ? 'Selesai'
                      : 'Selesaikan'}
                </span>
              </button>
            </div>

            {visibleScheduled.length > 0 && (
              <button type="button" onClick={handleCopyManifest} className="manifest-copy-link">
                <IconCopy className="w-4 h-4 shrink-0" />
                <span>{copied ? 'Teks daftar masak tersalin' : 'Salin daftar masak'}</span>
              </button>
            )}
          </div>
        </div>
        {/* RIGHT STICKY RAIL (Desktop >= 1024px): Urgent Allergen Card + HIDDENFOLK Receipt & Overlapping Action Dock */}
        <aside className="manifest-rail-col manifest-enter" aria-label="Ringkasan dan tindakan dapur">
          {renderUrgentCard()}

          <div className="manifest-receipt-tray">
            <div className="manifest-receipt-slip">
              <div className="manifest-receipt-brand">
                <strong>NAMIRIMS DAPUR</strong>
                <span>
                  Sesi {sessionLabel} · {formatShortDate(date)}
                </span>
              </div>
              <div className="manifest-receipt-rule" />
              {buildingStats.length > 0 ? (
                <div className="manifest-leader-list" role="group" aria-label="Filter gedung">
                  {buildingStats.map(({ name, count, hasAllergen }) => {
                    const active = clusterFilter === name;
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setClusterFilter(active ? 'ALL' : name)}
                        className="manifest-leader-row"
                      >
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          <span>Gedung {name}</span>
                          {hasAllergen && (
                            <span
                              className="manifest-leader-dot"
                              title="Ada alergi"
                              aria-label="Ada alergi"
                            />
                          )}
                        </span>
                        <span className="manifest-leader-dots" aria-hidden="true" />
                        <strong>{count}</strong>
                      </button>
                    );
                  })}
                  {skippedRows.length > 0 && (
                    <div className="manifest-leader-row text-[#8a4b08]">
                      <span>Skip</span>
                      <span className="manifest-leader-dots" aria-hidden="true" />
                      <strong>{skippedRows.length}</strong>
                    </div>
                  )}
                  {allergenOrderCount > 0 && (
                    <div className="manifest-leader-row text-[#9e1c14]">
                      <span>Perhatian alergi</span>
                      <span className="manifest-leader-dots" aria-hidden="true" />
                      <strong>{allergenOrderCount}</strong>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#826f65] text-center m-0">
                  Tidak ada porsi tersisa untuk dimasak.
                </p>
              )}
              <div className="manifest-receipt-rule" />
              <div className="manifest-receipt-total">
                <span>Total dimasak</span>
                <span>{scheduledRows.length} porsi</span>
              </div>
              {visibleScheduled.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyManifest}
                  className="manifest-receipt-copy"
                >
                  <IconCopy className="w-3.5 h-3.5 shrink-0" />
                  <span>{copied ? 'Teks tersalin' : 'Salin daftar'}</span>
                </button>
              )}
            </div>

            <div className="manifest-receipt-actions">
              <a
                href={visibleScheduled.length === 0 ? undefined : shareWaHref}
                target={visibleScheduled.length === 0 ? undefined : '_blank'}
                rel={visibleScheduled.length === 0 ? undefined : 'noreferrer'}
                aria-disabled={visibleScheduled.length === 0 ? 'true' : undefined}
                onClick={(e) => {
                  if (visibleScheduled.length === 0) e.preventDefault();
                }}
                className="btn-dark-pill no-underline text-xs min-h-[42px] px-3"
              >
                <IconWhatsApp className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">Kirim ke WA</span>
              </a>

              <button
                type="button"
                disabled={finalizing || scheduledRows.length === 0}
                onClick={() => setConfirmOpen(true)}
                className="btn-primary-blue text-xs min-h-[42px] px-3"
              >
                <span className="truncate">
                  {finalizing
                    ? 'Memproses...'
                    : sessionCompleted
                      ? 'Selesai'
                      : 'Selesaikan'}
                </span>
              </button>
            </div>
          </div>
        </aside>
      </div>}

      {/* Status Override Sheet */}
      <Modal
        open={Boolean(selectedRow)}
        onClose={closeRowSheet}
        title="Ubah status porsi"
        subtitle={selectedRow ? `${formatShortDate(date)}, Sesi ${sessionLabel}` : ''}
      >
        {selectedRow && (
          <div className="space-y-4">
            <div className="manifest-sheet-profile">
              <Avatar name={selectedRow.full_name} size="md" />
              <div className="min-w-0 space-y-1">
                <p className="text-[15px] font-semibold text-[#361413]">
                  {selectedRow.full_name}
                </p>
                <p className="text-xs text-[#755347] tabular-nums">{selectedRow.room_detail}</p>
                {hasSpecialNote(selectedRow) && (
                  <DietaryBadges
                    allergens={selectedRow.allergens}
                    dietaryNotes={selectedRow.dietary_notes}
                  />
                )}
              </div>
            </div>

            <div className="manifest-sheet-options" role="radiogroup" aria-label="Pilih status pengantaran">
              {STATUS_OPTIONS.map((opt) => {
                const selected = pendingStatus === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    disabled={updatingStatus}
                    aria-checked={selected}
                    data-danger={opt.value === 'CANCELLED' ? 'true' : undefined}
                    onClick={() => {
                      setPendingStatus(opt.value);
                      setStatusError('');
                    }}
                    className="manifest-status-option"
                  >
                    <strong>{opt.label}</strong>
                    <span>{opt.hint}</span>
                  </button>
                );
              })}
            </div>

            {statusChanged && (selectedRow.allergens?.length || 0) > 0 && (
              <div
                className="rounded-xl border border-[#f5c2be] bg-[#fef2f2] p-3 text-xs text-[#b42318] flex items-start gap-2"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2.3} aria-hidden="true" />
                <span>
                  Pesanan ini punya alergi (<strong>{selectedRow.allergens.join(', ')}</strong>).
                  Pastikan dapur sudah diinfokan sebelum menyimpan perubahan status.
                </span>
              </div>
            )}

            {selectedRow.source && (
              <p className="text-xs text-[#755347] m-0">
                Sumber terakhir: {SOURCE_LABELS[selectedRow.source] || selectedRow.source}
              </p>
            )}

            {statusError && (
              <p className="text-xs font-semibold text-[#b42318] m-0" role="alert">
                {statusError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={updatingStatus}
                onClick={closeRowSheet}
                className="btn-ghost min-h-[44px]"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={updatingStatus || !statusChanged}
                onClick={handleConfirmStatus}
                className="btn-primary-blue text-sm min-h-[44px]"
              >
                {updatingStatus ? 'Menyimpan...' : 'Simpan Status'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Finalize Session Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => !finalizing && setConfirmOpen(false)}
        title={`Selesaikan ${scheduledRows.length} porsi?`}
        subtitle={`Sesi ${sessionLabel} · ${formatShortDate(date)}`}
      >
        <div className="space-y-4">
          {(isWrongDate || isBeforeAfternoonCutoff) && (
            <p
              className={`rounded-[12px] px-3.5 py-2.5 text-xs font-medium m-0 flex items-start gap-2 ${
                isWrongDate
                  ? 'bg-[#fae9e7] text-[#9e1c14]'
                  : 'bg-[#fbf1dd] text-[#8a4b08]'
              }`}
              role="alert"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {isWrongDate
                  ? `Tanggal dipilih (${formatShortDate(date)}) bukan hari ini.`
                  : 'Batas skip sesi Sore (12.00 WIB) belum lewat. Pastikan semua perubahan sudah masuk.'}
              </span>
            </p>
          )}

          <p className="text-sm text-[#563127] m-0 tabular-nums leading-relaxed">
            <strong>{scheduledRows.length} dimasak</strong>
            {skippedRows.length > 0 ? ` · ${skippedRows.length} skip` : ''}
            {allergenOrderCount > 0 ? ` · ${allergenOrderCount} alergi` : ''}
            . Semua porsi akan ditandai <strong>Terkirim</strong> dan langganan sisa 0 otomatis ditutup.
          </p>
          {finalizeError && <p role="alert" className="text-sm font-semibold text-[#C42424]">{finalizeError}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={finalizing}
              onClick={() => setConfirmOpen(false)}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={finalizing}
              onClick={handleFinalize}
              className="btn-primary-blue text-sm min-h-[44px]"
            >
              {finalizing ? 'Memproses...' : 'Ya, Selesaikan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
