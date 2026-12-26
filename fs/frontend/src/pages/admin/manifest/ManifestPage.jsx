import React, { useMemo, useState } from 'react';
import { ChevronDown, ClipboardList, FileText, MapPin, Search, Sun, Sunset } from 'lucide-react';
import './ManifestPage.css';
import { AdminHeader } from '../AdminHeader.jsx';
import { Avatar } from '../../../components/Avatar.jsx';
import { DietaryBadges } from '../../../components/DietaryBadges.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import { IconChevronRight, IconCopy, IconWhatsApp } from '../../../components/Icons.jsx';
import { PREVIEW_TODAY_ISO, nowWibMinutes, todayWibIso } from '../../../lib/wib.js';
import {
  STATUS_LABELS,
  buildShareText,
  defaultSessionForNow,
  formatCompactDate,
  formatDietarySummary,
  formatShortDate,
  hasSpecialNote,
  shiftIsoDate,
} from './manifestUtils.js';
import { UrgentAllergenCard } from './UrgentAllergenCard.jsx';
import { ManifestRail } from './ManifestRail.jsx';
import { ManifestModals } from './ManifestModals.jsx';

function IconChevronLeft({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 6l-6 6 6 6" />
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
    <Panel nested={false} role="alert" className="space-y-3">
      <h2 className="text-lg font-semibold text-[#361413]">Daftar masak gagal dimuat</h2>
      <p className="text-sm text-[#755347]">
        Gagal mengambil daftar porsi dari server. Periksa koneksi lalu coba muat ulang.
      </p>
      {onRetryLoad && (
        <div>
          <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
            Muat Ulang
          </button>
        </div>
      )}
    </Panel>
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
                <ChevronDown className="w-3.5 h-3.5 text-[#755347] shrink-0" aria-hidden="true" />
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

            <SegmentedControl
              mode="tabs"
              ariaLabel="Pilih sesi makan"
              value={session}
              onChange={handleSwitchSession}
              onKeyDown={handleSessionKeyDown}
              options={[
                { id: 'morning', label: 'Pagi' },
                { id: 'afternoon', label: 'Sore' },
              ]}
            />
          </div>

          <div className="manifest-shift-foot" role="region" aria-label={`Ringkasan sesi ${sessionLabel}`}>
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
        <Panel nested={false} role="status">
          <p className="text-sm text-[#755347] m-0">Memuat daftar masak...</p>
        </Panel>
      ) : <div className="manifest-workspace">
        {/* LEFT COLUMN (Primary workspace): Group 2 Safety Strip (mobile) + Group 3 Visitly Packing List */}
        <div className="manifest-main-col manifest-enter">
          {/* Group 2 (Mobile): Expanded 2-layer glassy red-tinted allergen card (matches desktop rail) */}
          {activeSafetyRows.length > 0 && (
            <div className="manifest-urgent-mobile">
              <UrgentAllergenCard activeSafetyRows={activeSafetyRows} allergenOrderCount={allergenOrderCount} noteOnlyCount={noteOnlyCount} date={date} onOpenRow={openRowSheet} />
            </div>
          )}

          {/* Group 3: Shared Panel Packing List (Search + Building Chips in toolbar slot) */}
          <Panel
            ariaLabel="Daftar pengantaran"
            icon={<ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            title={clusterFilter === 'ALL' ? 'Daftar Pengantaran' : `Gedung ${clusterFilter}`}
            meta={
              <>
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
              </>
            }
            toolbar={
              scheduledRows.length > 0 || buildingStats.length > 1 ? (
                <>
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
                    <div className="manifest-cluster-strip">
                      <SegmentedControl
                        mode="group"
                        size="sm"
                        ariaLabel="Filter gedung"
                        value={clusterFilter}
                        onChange={setClusterFilter}
                        options={[
                          { id: 'ALL', label: `Semua (${scheduledRows.length})` },
                          ...buildingStats.map(({ name, count }) => ({
                            id: name,
                            label: `${name} (${count})`,
                          })),
                        ]}
                      />
                    </div>
                  )}
                </>
              ) : null
            }
          >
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
          </Panel>

          {/* Collapsible Delivered Tray */}
          {deliveredRows.length > 0 && (
            <Panel
              ariaLabel="Porsi selesai diantar"
              title="Selesai Diantar"
              meta={`${deliveredRows.length} terkirim`}
              collapsible
              collapseMode="always"
              open={showDelivered}
              onToggle={() => setShowDelivered((v) => !v)}
            >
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
            </Panel>
          )}

          {/* Collapsible Not Cooked Tray */}
          {notCookedRows.length > 0 && (
            <Panel
              ariaLabel="Porsi tidak dimasak"
              title="Tidak Dimasak"
              meta={notCookedMeta}
              collapsible
              collapseMode="always"
              open={showNotCooked}
              onToggle={() => setShowNotCooked((v) => !v)}
            >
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
            </Panel>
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
        <ManifestRail
          activeSafetyRows={activeSafetyRows}
          allergenOrderCount={allergenOrderCount}
          noteOnlyCount={noteOnlyCount}
          onOpenRow={openRowSheet}
          visibleScheduled={visibleScheduled}
          scheduledRows={scheduledRows}
          skippedRows={skippedRows}
          shareWaHref={shareWaHref}
          sessionLabel={sessionLabel}
          date={date}
          finalizing={finalizing}
          sessionCompleted={sessionCompleted}
          buildingStats={buildingStats}
          clusterFilter={clusterFilter}
          setClusterFilter={setClusterFilter}
          copied={copied}
          onCopyManifest={handleCopyManifest}
          onRequestFinalize={() => setConfirmOpen(true)}
        />
      </div>}

      <ManifestModals
        date={date}
        sessionLabel={sessionLabel}
        selectedRow={selectedRow}
        onCloseRowSheet={closeRowSheet}
        pendingStatus={pendingStatus}
        setPendingStatus={setPendingStatus}
        statusChanged={statusChanged}
        statusError={statusError}
        setStatusError={setStatusError}
        updatingStatus={updatingStatus}
        onConfirmStatus={handleConfirmStatus}
        confirmOpen={confirmOpen}
        onCloseFinalize={() => setConfirmOpen(false)}
        finalizing={finalizing}
        finalizeError={finalizeError}
        onFinalize={handleFinalize}
        scheduledRows={scheduledRows}
        skippedRows={skippedRows}
        allergenOrderCount={allergenOrderCount}
        isWrongDate={isWrongDate}
        isBeforeAfternoonCutoff={isBeforeAfternoonCutoff}
      />
    </div>
  );
}
