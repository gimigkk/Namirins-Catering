import React, { useMemo, useState } from 'react';
import './ManifestPage.css';
import { AdminHeader } from './AdminHeader.jsx';
import { Avatar } from '../../components/Avatar.jsx';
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

  const showSearch = sessionDeliveries.length >= 12;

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

  function openRowSheet(rowId) {
    setStatusError('');
    setSelectedRowId(rowId);
  }

  function closeRowSheet() {
    if (updatingStatus) return;
    setSelectedRowId(null);
    setStatusError('');
  }

  function handleSwitchSession(next) {
    setSession(next);
    setClusterFilter('ALL');
    setQuery('');
    setSelectedRowId(null);
  }

  function handleDateChange(nextDate) {
    if (!nextDate) return;
    onChangeDate?.(nextDate);
    setClusterFilter('ALL');
    setQuery('');
    setSelectedRowId(null);
  }

  async function handleSelectStatus(nextStatus) {
    if (!selectedRow || updatingStatus) return;
    if (nextStatus === selectedRow.status) {
      closeRowSheet();
      return;
    }
    setUpdatingStatus(true);
    setStatusError('');
    try {
      await onChangeDeliveryStatus(selectedRow.id, nextStatus);
      setSelectedRowId(null);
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
        <div className="h-12 w-48 bg-[#E2E9F3] rounded-2xl animate-pulse" />
        <div className="h-12 w-full bg-[#E2E9F3] rounded-2xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-[2fr_3fr] gap-5">
          <div className="h-56 bg-[#D8E5F8] rounded-[22px] animate-pulse" />
          <div className="h-72 bg-white border border-[#E5E7EC] rounded-[22px] animate-pulse" />
        </div>
        <p className="text-xs text-[#73554a]">Memuat daftar masak...</p>
      </div>
    );
  }

  const loadError = (
    <div className="surface-card p-6 space-y-3" role="alert">
      <h2 className="text-lg font-semibold text-[#351513]">Daftar masak gagal dimuat</h2>
      <p className="text-sm text-[#73554a]">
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
    clusterFilter !== 'ALL'
      ? `${visibleScheduled.length} porsi`
      : `${scheduledRows.length} porsi, ${buildingStats.length} gedung`;

  return (
    <div className="manifest-page">
      <div className="manifest-top">
        <AdminHeader
          onBack={onBack}
          preview={isPreviewMode}
          subtitle={
            <>
              {session === 'morning'
                ? 'Batas skip sesi Pagi, 00.00 WIB (H-1)'
                : 'Batas skip sesi Sore, 12.00 WIB'}
              {date !== todayRef && (
                <>
                  {', '}
                  <button
                    type="button"
                    onClick={() => handleDateChange(todayRef)}
                    className="manifest-today-link"
                  >
                    Hari ini
                  </button>
                </>
              )}
            </>
          }
        >
          Daftar Masak
        </AdminHeader>

        {/* Level 1: Shift Context Controls (unified date pill + binary session toggle) */}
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
              <IconChevronDown className="w-3.5 h-3.5 text-[#73554a] shrink-0" />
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

          <div className="manifest-session-tabs" role="tablist" aria-label="Pilih sesi makan">
            {[
              { id: 'morning', label: 'Pagi' },
              { id: 'afternoon', label: 'Sore' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={session === tab.id}
                onClick={() => handleSwitchSession(tab.id)}
                className="manifest-session-tab"
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Never present an unknown day as a day without cooking. */}
      {dayState === 'error' ? loadError : dayState === 'loading' ? (
        <p className="surface-card p-6 text-sm text-[#73554a]" role="status">Memuat daftar masak...</p>
      ) : <div className="manifest-workspace">
        {/* Level 2: Prep Summary & Allergen Safety */}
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
                <span className="manifest-safety-pill">Perhatian alergi</span>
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
                        <strong className="font-semibold">{formatDietarySummary(row)}</strong>
                        <span className="block text-xs text-white/85 mt-0.5 truncate">
                          {row.full_name}, {row.room_detail}
                        </span>
                      </span>
                      <IconChevronRight className="w-4 h-4 shrink-0 text-white/85" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Level 3 & Level 4: Unified Packing List + Action Pair */}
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
                {clusterFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setClusterFilter('ALL')}
                    className="manifest-reset-link"
                  >
                    Tampilkan semua
                  </button>
                )}
              </span>
            </div>

            {showSearch && (
              <div>
                <label htmlFor="manifest-search" className="sr-only">
                  Cari nama, kamar, atau alergi
                </label>
                <input
                  id="manifest-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama, kamar, atau alergi"
                  className="manifest-search"
                />
              </div>
            )}

            {sessionCompleted ? (
              <div className="surface-card manifest-state-card">
                <h3>Sesi {sessionLabel} selesai</h3>
                <p>
                  Semua {deliveredRows.length} porsi telah ditandai terkirim. Buka daftar di bawah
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
              <ul className="surface-card manifest-list-card manifest-rows">
                {visibleScheduled.map((row) => {
                  const dietText = formatDietarySummary(row);
                  return (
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
                            <span className="block manifest-row-sub">
                              {row.room_detail}
                              {dietText && (
                                <>
                                  {', '}
                                  <span className="manifest-row-diet">{dietText}</span>
                                </>
                              )}
                            </span>
                          </span>
                        </span>
                        <span className="manifest-row-right">
                          <IconChevronRight className="w-4 h-4 text-[#8392A5]" />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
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
                          <IconChevronRight className="w-4 h-4 text-[#8392A5]" />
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
                          <IconChevronRight className="w-4 h-4 text-[#8392A5]" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Level 4: Hand-off & Closeout Action Pair */}
          <div className="manifest-actions">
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
                onClick={() => { setFinalizeError(''); setConfirmOpen(true); }}
                className="btn-primary-blue text-sm"
              >
                <IconCheckCircle className="w-5 h-5 shrink-0" />
                <span className="truncate">
                  {finalizing
                    ? 'Memproses...'
                    : sessionCompleted
                      ? 'Sesi Selesai'
                      : 'Tandai Terkirim'}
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
      </div>}

      {/* Row Status Override Modal */}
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
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-[#351513] truncate">
                  {selectedRow.full_name}
                </p>
                <p className="text-xs text-[#73554a] truncate">{selectedRow.room_detail}</p>
                {hasSpecialNote(selectedRow) && (
                  <p className="text-xs font-semibold text-[#ba1c10] mt-1">
                    {formatDietarySummary(selectedRow)}
                  </p>
                )}
              </div>
            </div>

            <div className="manifest-sheet-options" role="group" aria-label="Pilih status pengantaran">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={updatingStatus}
                  aria-pressed={selectedRow.status === opt.value}
                  onClick={() => handleSelectStatus(opt.value)}
                  className="manifest-status-option"
                >
                  <strong>{opt.label}</strong>
                  <span>{opt.hint}</span>
                </button>
              ))}
            </div>

            {selectedRow.source && (
              <p className="text-xs text-[#73554a] m-0">
                Sumber terakhir: {SOURCE_LABELS[selectedRow.source] || selectedRow.source}
              </p>
            )}

            {statusError && (
              <p className="text-xs font-semibold text-[#C42424] m-0" role="alert">
                {statusError}
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Session Finalize Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => !finalizing && setConfirmOpen(false)}
        title={`Tandai Sesi ${sessionLabel} Terkirim?`}
        subtitle={`${formatShortDate(date)}, ${scheduledRows.length} porsi berstatus Dimasak`}
      >
        <div className="space-y-4">
          <p className="text-sm text-[#56332a]">
            Semua {scheduledRows.length} porsi pada sesi ini akan diubah menjadi{' '}
            <strong>Terkirim</strong> dan langganan yang kuotanya habis otomatis ditandai selesai.
            Aksi ini tidak bisa dibatalkan sekaligus.
          </p>
          {finalizeError && <p role="alert" className="text-sm font-semibold text-[#C42424]">{finalizeError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={finalizing}
              onClick={() => setConfirmOpen(false)}
              className="btn-ghost"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={finalizing}
              onClick={handleFinalize}
              className="btn-primary-blue text-sm"
            >
              {finalizing ? 'Memfinalisasi...' : 'Ya, Tandai Terkirim'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
