import React, { useMemo, useState } from 'react';
import { AlertTriangle, Search } from 'lucide-react';
import './ManifestPage.css';
import { AdminHeader } from './AdminHeader.jsx';
import { Avatar } from '../../components/Avatar.jsx';
import { DietaryBadges } from '../../components/DietaryBadges.jsx';
import { Modal } from '../../components/Modal.jsx';
import {
  IconCheckCircle,
  IconChevronRight,
  IconCopy,
  IconWhatsApp,
} from '../../components/Icons.jsx';
import { PREVIEW_TODAY_ISO, nowWibMinutes, todayWibIso } from '../../lib/wib.js';

const STATUS_OPTIONS = [
  { value: 'SCHEDULED', label: 'Dimasak', hint: 'Masuk daftar masak & antar' },
  { value: 'DELIVERED', label: 'Terkirim', hint: 'Sudah diterima pelanggan (kuota terpakai)' },
  { value: 'SKIPPED', label: 'Skip', hint: 'Dilewati sesi ini (+1 porsi pengganti otomatis)' },
  { value: 'CANCELLED', label: 'Batal', hint: 'Dibatalkan manual (tanpa porsi pengganti)' },
];

const STATUS_LABELS = {
  SCHEDULED: 'Dimasak',
  DELIVERED: 'Terkirim',
  SKIPPED: 'Skip',
  CANCELLED: 'Batal',
};

const SOURCE_LABELS = {
  WEB_PORTAL: 'Portal Mahasiswa',
  HITL_APPROVED: 'Antrean WhatsApp',
  ADMIN_MANUAL: 'Ubah manual Admin',
  SYSTEM_CRON: 'Otomatis sistem',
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
      map.set(name, (map.get(name) || 0) + 1);
    });
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'id', { numeric: true }))
      .map(([name, count]) => ({ name, count }));
  }, [scheduledRows]);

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
    try {
      await onFinalizeSession(date, session);
      setConfirmOpen(false);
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
        <div className="h-12 w-48 bg-[#efe5d8] rounded-2xl animate-pulse" />
        <div className="h-12 w-full bg-[#efe5d8] rounded-2xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-[2fr_3fr] gap-5">
          <div className="h-56 bg-[#e9d9c8] rounded-[22px] animate-pulse" />
          <div className="h-72 bg-white border border-[#e8ddd0] rounded-[22px] animate-pulse" />
        </div>
        <p className="text-xs text-[#755347]">Memuat daftar masak...</p>
      </div>
    );
  }

  if (uiState === 'error') {
    return (
      <div className="surface-card p-6 space-y-3" role="alert">
        <h1 className="text-lg font-semibold text-[#361413]">Daftar masak gagal dimuat</h1>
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
  }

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

        {/* Level 1: Shift Context Controls */}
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
      </div>

      <div className="manifest-workspace">
        {/* Level 2: Maroon Summary Hero & Allergen Safety */}
        <div className="manifest-summary-col">
          <section
            className="manifest-hero manifest-enter"
            aria-label={`Ringkasan sesi ${sessionLabel}`}
          >
            <div className="manifest-hero-overview">
              <div>
                <h2>
                  {sessionCompleted
                    ? `Selesai diantar, ${sessionLabel}`
                    : `Perlu dimasak, ${sessionLabel}`}
                </h2>
                <p className="manifest-hero-total">
                  {sessionCompleted ? deliveredRows.length : scheduledRows.length} porsi
                </p>
              </div>
              <dl className="manifest-hero-breakdown">
                <dt>Skip</dt>
                <dd>{skippedRows.length}</dd>
                <dt>{sessionCompleted ? 'Dimasak' : 'Terkirim'}</dt>
                <dd>{sessionCompleted ? 0 : deliveredRows.length}</dd>
                {cancelledRows.length > 0 && (
                  <>
                    <dt>Batal</dt>
                    <dd>{cancelledRows.length}</dd>
                  </>
                )}
              </dl>
            </div>

            {buildingStats.length > 0 && (
              <div className="manifest-hero-buildings" aria-label="Porsi per gedung">
                <div className="manifest-hero-buildings-head" aria-hidden="true">
                  <span>Gedung</span>
                  <span>Porsi</span>
                </div>
                {buildingStats.map(({ name, count }) => {
                  const active = clusterFilter === name;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setClusterFilter(active ? 'ALL' : name)}
                      className="manifest-hero-building-btn"
                    >
                      <span>{name}</span>
                      <span>{count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {activeSafetyRows.length > 0 && (
            <section
              className="manifest-safety-card manifest-enter"
              aria-label="Perhatian alergi dan pantangan"
            >
              <div className="manifest-safety-head">
                <span className="manifest-safety-pill inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2.4} aria-hidden="true" />
                  Perhatian alergi
                </span>
                <span className="manifest-safety-count">{activeSafetyRows.length} porsi</span>
              </div>
              <ul className="manifest-safety-list">
                {activeSafetyRows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => openRowSheet(row.id)}
                      className="manifest-safety-item"
                    >
                      <span className="min-w-0">
                        <strong className="font-semibold inline-flex items-center gap-1.5">
                          {(row.allergens?.length || 0) > 0 && (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#ffcf7d]" strokeWidth={2.5} aria-hidden="true" />
                          )}
                          <span>{formatDietarySummary(row)}</span>
                        </strong>
                        <span className="block text-xs text-white/90 mt-0.5 truncate">
                          {row.full_name}, {row.room_detail}
                        </span>
                      </span>
                      <IconChevronRight className="w-4 h-4 shrink-0 text-white/90" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Level 3 & 4: Highgrown KDS Table (desktop) + Packing List (mobile) + Closeout */}
        <div className="manifest-list-col manifest-enter">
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

          <section className="manifest-section" aria-label="Daftar pengantaran">
            <div className="manifest-section-head">
              <h2 className="panel-heading">
                {clusterFilter === 'ALL' ? 'DAFTAR PENGANTARAN' : `GEDUNG ${clusterFilter}`}
              </h2>
              <span className="manifest-section-meta panel-meta">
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
                    Tampilkan semua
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
                  className="w-4 h-4 text-[#755347] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="manifest-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama, kamar, atau alergi..."
                  className="manifest-search pl-10"
                />
              </div>
            )}

            {sessionCompleted ? (
              <div className="surface-card manifest-state-card">
                <h3>Sesi {sessionLabel} selesai</h3>
                <p>
                  Semua {deliveredRows.length} porsi telah diselesaikan. Buka daftar di bawah
                  jika perlu koreksi.
                </p>
              </div>
            ) : visibleScheduled.length === 0 ? (
              <div className="surface-card manifest-state-card">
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
                    className="manifest-reset-link mt-1"
                  >
                    Reset filter
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop: Clean Highgrown-style KDS Table + Integrated Action Footer */}
                <div className="hidden md:block surface-card overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="manifest-kds-table">
                      <thead>
                        <tr>
                          <th scope="col">Pelanggan</th>
                          <th scope="col">Asrama</th>
                          <th scope="col">Catatan &amp; Alergi</th>
                          <th scope="col" className="text-right w-14"><span className="sr-only">Ubah status</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleScheduled.map((row) => {
                          const hasAllergen = (row.allergens?.length || 0) > 0;
                          return (
                            <tr
                              key={row.id}
                              data-allergen={hasAllergen ? 'true' : undefined}
                              onClick={() => openRowSheet(row.id)}
                              className="manifest-kds-row group"
                            >
                              <td>
                                <div className="flex items-center gap-3 min-w-0">
                                  <Avatar name={row.full_name} size="sm" />
                                  <span className="font-medium text-[#361413] truncate">
                                    {row.full_name}
                                  </span>
                                </div>
                              </td>
                              <td className="tabular-nums text-[#563127] whitespace-nowrap">
                                {row.room_detail}
                              </td>
                              <td>
                                {hasSpecialNote(row) ? (
                                  <DietaryBadges
                                    allergens={row.allergens}
                                    dietaryNotes={row.dietary_notes}
                                  />
                                ) : (
                                  <span className="text-xs text-[#b5a396]">—</span>
                                )}
                              </td>
                              <td className="text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  aria-label={`Ubah status ${row.full_name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openRowSheet(row.id);
                                  }}
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-full text-[#8c786d] group-hover:text-[#361413] group-hover:bg-[#f4eee5] transition-colors"
                                >
                                  <IconChevronRight className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="border-t border-[#efe9e0] bg-[#faf7f2] px-4 py-3 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleCopyManifest}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-[10px] text-xs font-semibold text-[#6d594e] hover:text-[#361413] hover:bg-[#f0e9df] transition-colors"
                    >
                      <IconCopy className="w-3.5 h-3.5 shrink-0" />
                      <span>{copied ? 'Teks tersalin' : 'Salin daftar'}</span>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={shareWaHref}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-dark-pill no-underline text-xs min-h-[40px] px-4"
                      >
                        <IconWhatsApp className="w-4 h-4 shrink-0" />
                        <span>Kirim ke WA</span>
                      </a>
                      <button
                        type="button"
                        disabled={finalizing || scheduledRows.length === 0}
                        onClick={() => setConfirmOpen(true)}
                        className="btn-primary-blue text-xs min-h-[40px] px-4"
                      >
                        <IconCheckCircle className="w-4 h-4 shrink-0" />
                        <span>
                          {finalizing
                            ? 'Memproses...'
                            : sessionCompleted
                              ? 'Sesi Selesai'
                              : 'Selesaikan Sesi'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Mobile: Wet-hand Friendly Hairline Packing Cards */}
                <ul className="md:hidden surface-card manifest-list-card manifest-rows">
                  {visibleScheduled.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => openRowSheet(row.id)}
                        className="manifest-row-btn"
                      >
                        <span className="manifest-row-main">
                          <Avatar name={row.full_name} size="md" />
                          <span className="manifest-row-text">
                            <span className="block manifest-row-name">{row.full_name}</span>
                            <span className="block manifest-row-sub">{row.room_detail}</span>
                            {hasSpecialNote(row) && (
                              <DietaryBadges
                                allergens={row.allergens}
                                dietaryNotes={row.dietary_notes}
                                className="mt-1.5"
                              />
                            )}
                          </span>
                        </span>
                        <span className="manifest-row-right">
                          <IconChevronRight className="w-4 h-4 text-[#755347]" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {deliveredRows.length > 0 && (
            <section className="manifest-section" aria-label="Porsi selesai diantar">
              <button
                type="button"
                aria-expanded={showDelivered}
                onClick={() => setShowDelivered((v) => !v)}
                className="manifest-collapse-trigger"
              >
                <span className="panel-heading">SELESAI DIANTAR</span>
                <span className="manifest-section-meta panel-meta">
                  <span>{deliveredRows.length} terkirim</span>
                  <IconChevronDown
                    className={`w-4 h-4 transition-transform ${showDelivered ? 'rotate-180' : ''}`}
                  />
                </span>
              </button>

              {showDelivered && (
                <ul className="surface-card manifest-list-card manifest-rows">
                  {deliveredRows.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => openRowSheet(row.id)}
                        className="manifest-row-btn"
                      >
                        <span className="manifest-row-main">
                          <Avatar name={row.full_name} size="md" />
                          <span className="manifest-row-text">
                            <span className="block manifest-row-name">{row.full_name}</span>
                            <span className="block manifest-row-sub">{row.room_detail}</span>
                          </span>
                        </span>
                        <span className="manifest-row-right">
                          <span className="manifest-row-tag" data-tone="delivered">
                            Terkirim
                          </span>
                          <IconChevronRight className="w-4 h-4 text-[#755347]" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {notCookedRows.length > 0 && (
            <section className="manifest-section" aria-label="Porsi tidak dimasak">
              <button
                type="button"
                aria-expanded={showNotCooked}
                onClick={() => setShowNotCooked((v) => !v)}
                className="manifest-collapse-trigger"
              >
                <span className="panel-heading">TIDAK DIMASAK</span>
                <span className="manifest-section-meta panel-meta">
                  <span>{notCookedMeta}</span>
                  <IconChevronDown
                    className={`w-4 h-4 transition-transform ${showNotCooked ? 'rotate-180' : ''}`}
                  />
                </span>
              </button>

              {showNotCooked && (
                <ul className="surface-card manifest-list-card manifest-rows">
                  {notCookedRows.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        data-muted="true"
                        onClick={() => openRowSheet(row.id)}
                        className="manifest-row-btn"
                      >
                        <span className="manifest-row-main">
                          <Avatar name={row.full_name} size="md" className="opacity-60" />
                          <span className="manifest-row-text">
                            <span className="block manifest-row-name">{row.full_name}</span>
                            <span className="block manifest-row-sub">{row.room_detail}</span>
                          </span>
                        </span>
                        <span className="manifest-row-right">
                          <span
                            className="manifest-row-tag"
                            data-tone={row.status === 'SKIPPED' ? 'skipped' : 'cancelled'}
                          >
                            {STATUS_LABELS[row.status]}
                          </span>
                          <IconChevronRight className="w-4 h-4 text-[#755347]" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Level 4: Mobile thumb-friendly hand-off & closeout bar (desktop uses integrated table footer above) */}
          <div className={visibleScheduled.length > 0 && !sessionCompleted ? 'manifest-actions manifest-actions--mobile-only' : 'manifest-actions'}>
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
                <IconWhatsApp className="w-5 h-5 shrink-0" />
                <span className="truncate">Kirim ke WA</span>
              </a>

              <button
                type="button"
                disabled={finalizing || scheduledRows.length === 0}
                onClick={() => setConfirmOpen(true)}
                className="btn-primary-blue text-sm"
              >
                <IconCheckCircle className="w-5 h-5 shrink-0" />
                <span className="truncate">
                  {finalizing
                    ? 'Memproses...'
                    : sessionCompleted
                      ? 'Sesi Selesai'
                      : 'Selesaikan Sesi'}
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
      </div>

      {/* Safe Status Override Sheet (W2-4) */}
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

      {/* Tactile Kitchen-Receipt Finalize Modal (W2-12) */}
      <Modal
        open={confirmOpen}
        onClose={() => !finalizing && setConfirmOpen(false)}
        title={`Selesaikan Sesi ${sessionLabel}?`}
        subtitle="Periksa tiket ringkasan sebelum mengubah status massal."
      >
        <div className="space-y-4">
          {(isWrongDate || isBeforeAfternoonCutoff) && (
            <div
              className={`rounded-xl border p-3 text-xs flex items-start gap-2 ${
                isWrongDate
                  ? 'border-[#f5c2be] bg-[#fef2f2] text-[#b42318]'
                  : 'border-[#ebd4b9] bg-[#fef6e4] text-[#8a4b08]'
              }`}
              role="alert"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2.3} aria-hidden="true" />
              <span>
                {isWrongDate
                  ? `Perhatian: tanggal yang dipilih (${formatShortDate(date)}) bukan hari ini!`
                  : 'Batas skip sesi Sore (12.00 WIB) belum lewat. Pastikan semua perubahan sudah masuk.'}
              </span>
            </div>
          )}

          <div className="rounded-2xl border border-[#e8ddd0] bg-[#faf6f0] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#755347]">
                Tiket Sesi {sessionLabel}
              </span>
              <span className="text-xs font-semibold text-[#361413] tabular-nums">
                {formatShortDate(date)}
              </span>
            </div>
            <div className="border-t border-dashed border-[#d8c4b0]" />
            <div className="grid grid-cols-3 divide-x divide-[#e8ddd0] bg-white">
              <div className="p-3 text-center">
                <span className="block text-[11px] font-semibold text-[#755347]">Dimasak</span>
                <span className="kpi-serif block text-2xl font-bold text-[#361413] mt-0.5">
                  {scheduledRows.length}
                </span>
              </div>
              <div className="p-3 text-center">
                <span className="block text-[11px] font-semibold text-[#755347]">Skip</span>
                <span className="kpi-serif block text-2xl font-bold text-[#8a4b08] mt-0.5">
                  {skippedRows.length}
                </span>
              </div>
              <div className="p-3 text-center">
                <span className="block text-[11px] font-semibold text-[#755347]">Alergi</span>
                <span
                  className={`kpi-serif block text-2xl font-bold mt-0.5 ${
                    allergenOrderCount > 0 ? 'text-[#b42318]' : 'text-[#361413]'
                  }`}
                >
                  {allergenOrderCount}
                </span>
              </div>
            </div>
            <div className="border-t border-dashed border-[#d8c4b0] px-4 py-2.5 text-xs text-[#563127]">
              Semua <strong>{scheduledRows.length} porsi</strong> akan ditandai <strong>Terkirim</strong>.
              Langganan dengan sisa 0 porsi otomatis ditutup.
            </div>
          </div>

          <div className="flex justify-end gap-2">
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
              {finalizing ? 'Memproses...' : 'Ya, Selesaikan Sesi'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
