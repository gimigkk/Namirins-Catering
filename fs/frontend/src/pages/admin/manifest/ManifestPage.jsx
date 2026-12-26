import React, { useMemo, useState } from 'react';
import { ClipboardList, FileText, MapPin, Search } from 'lucide-react';
import './ManifestPage.css';
import { AdminHeader } from '../AdminHeader.jsx';
import { Avatar } from '../../../components/Avatar.jsx';
import { DietaryBadges } from '../../../components/DietaryBadges.jsx';
import { DateStepper } from '../../../components/DateStepper.jsx';
import { MenuThumb } from '../../../components/MenuThumb.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import { IconChevronRight, IconCopy, IconWhatsApp } from '../../../components/Icons.jsx';
import { PREVIEW_TODAY_ISO, nowWibMinutes, todayWibIso } from '../../../lib/wib.js';
import { shiftIsoDays, startOfIsoWeek } from '../../../lib/menuWeek.js';
import { formatSkipCutoffLabel } from '../../../student/skip-cutoff.mjs';
import { useMenuManagement } from '../../../hooks/useMenuManagement.js';
import { MenuScheduleTab } from './MenuScheduleTab.jsx';
import { MenuCatalogTab } from './MenuCatalogTab.jsx';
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

export function ManifestPage({
  date,
  initialView = 'today',
  skipCutoffs,
  deliveries,
  isPreviewMode,
  uiState = 'ready',
  dayState = 'ready',
  onBack,
  onRetryLoad,
  onChangeDate,
  onChangeView,
  onChangeDeliveryStatus,
  onFinalizeSession,
}) {
  const [view, setView] = useState(initialView || 'today');
  const [session, setSession] = useState(defaultSessionForNow);
  const [weekStart, setWeekStart] = useState(() => startOfIsoWeek(date || (isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso())));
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
  const menuState = useMenuManagement({ isPreviewMode, weekStart });
  const activeDayMenu = useMemo(() => {
    const match = menuState.scheduleSlots.find((s) => s.menu_date === date && s.session === session);
    return match?.menu_item || null;
  }, [menuState.scheduleSlots, date, session]);
  const filledWeekSlots = useMemo(() => {
    const weekEnd = shiftIsoDays(weekStart, 6);
    const seen = new Set();
    for (const s of menuState.scheduleSlots) {
      if (s.menu_date >= weekStart && s.menu_date <= weekEnd && s.menu_item) {
        seen.add(`${s.menu_date}|${s.session}`);
      }
    }
    return seen.size;
  }, [menuState.scheduleSlots, weekStart]);

  React.useEffect(() => {
    if (initialView && initialView !== view) setView(initialView);
  }, [initialView]);

  function handleViewChange(nextView) {
    setView(nextView);
    onChangeView?.(nextView);
  }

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

  return (
    <div className="manifest-page">
      <div className="manifest-top">
        <AdminHeader
          onBack={onBack}
          preview={isPreviewMode}
          subtitle={
            view === 'today'
              ? `Batas skip sesi ${sessionLabel}, ${formatSkipCutoffLabel(skipCutoffs, session, { dot: true })}`
              : view === 'schedule'
                ? menuState.scheduleLoading
                  ? 'Memuat jadwal minggu ini…'
                  : `${filledWeekSlots}/14 slot terisi · Senin–Minggu`
                : 'Kelola foto & daftar menu yang dipakai ulang'
          }
        >
          Daftar Masak
        </AdminHeader>

        {/* Sub-page tabs: Harian | Jadwal Menu | Katalog Menu */}
        <div className="manifest-top-tabs w-full sm:w-auto">
          <SegmentedControl
            mode="tabs"
            ariaLabel="Bagian daftar masak"
            className="manifest-view-tabs"
            value={view}
            onChange={handleViewChange}
            options={[
              { id: 'today', label: 'Harian' },
              { id: 'schedule', label: 'Jadwal Menu' },
              { id: 'catalog', label: 'Katalog Menu' },
            ]}
          />
        </div>
      </div>

      {view === 'schedule' ? (
        <MenuScheduleTab
          weekStart={weekStart}
          todayIso={todayRef}
          slots={menuState.scheduleSlots}
          catalogItems={menuState.catalogItems}
          loading={menuState.scheduleLoading}
          error={menuState.scheduleError}
          onRetry={() => menuState.loadSchedule(weekStart)}
          onChangeWeek={setWeekStart}
          onAssignSlot={menuState.assignSlot}
          onCopyWeek={menuState.copyWeek}
          onSaveCatalogItem={menuState.saveCatalogItem}
          onUploadPhoto={menuState.uploadPhoto}
          onDeletePhoto={menuState.deletePhoto}
        />
      ) : view === 'catalog' ? (
        <MenuCatalogTab
          items={menuState.catalogItems}
          loading={menuState.catalogLoading}
          error={menuState.catalogError}
          onRetry={menuState.loadCatalog}
          onSaveItem={menuState.saveCatalogItem}
          onUploadPhoto={menuState.uploadPhoto}
          onDeletePhoto={menuState.deletePhoto}
          onToggleArchive={menuState.toggleArchive}
        />
      ) : (
        <div className="flex flex-col gap-[var(--panel-gap)]">
          <div className="flex items-center justify-between gap-2" role="region" aria-label="Tanggal dan sesi masak">
            <div className="flex items-center gap-1.5 min-w-0">
              <DateStepper
                mode="day"
                value={date}
                todayIso={todayRef}
                label={formatShortDate(date)}
                mobileLabel={formatCompactDate(date)}
                onPrev={() => handleDateChange(shiftIsoDate(date, -1))}
                onNext={() => handleDateChange(shiftIsoDate(date, 1))}
                onSelect={handleDateChange}
              />
              {date !== todayRef && (
                <button
                  type="button"
                  className="date-stepper-today-pill shrink-0"
                  onClick={() => handleDateChange(todayRef)}
                >
                  Hari ini
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold text-[#65524b] hidden sm:inline tabular-nums">
                {sessionCompleted
                  ? `${deliveredRows.length} selesai`
                  : `${scheduledRows.length} dimasak`}
                {' · '}
                {skippedRows.length} skip
              </span>
              <SegmentedControl
                mode="tabs"
                size="sm"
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
          </div>
          {dayState === 'error' ? loadError : dayState === 'loading' ? (
            <Panel nested={false} role="status">
              <p className="text-sm text-[#755347] m-0">Memuat daftar masak...</p>
            </Panel>
          ) : (
          <div className="manifest-workspace">
        {/* LEFT COLUMN (Primary workspace): Today Menu Strip + Group 2 Safety Strip (mobile) + Group 3 Visitly Packing List */}
        <div className="manifest-main-col manifest-enter">
          <Panel nested={false} bodyPad="sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MenuThumb item={activeDayMenu} size="sm" sizes="80px" />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#65524b]">Menu {sessionLabel}</p>
                  <p className="text-sm font-bold text-[#202124] truncate">
                    {activeDayMenu ? activeDayMenu.name : 'Belum dijadwalkan'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="manifest-menu-edit-btn shrink-0"
                onClick={() => {
                  setWeekStart(startOfIsoWeek(date));
                  handleViewChange('schedule');
                }}
              >
                {activeDayMenu ? 'Ubah' : 'Atur Menu'}
              </button>
            </div>
          </Panel>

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
      </div>
          )}
        </div>
        )}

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
