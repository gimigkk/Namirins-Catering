import React from 'react';
import { Panel } from '../../../components/Panel.jsx';
import { IconCopy, IconWhatsApp } from '../../../components/Icons.jsx';
import { UrgentAllergenCard } from './UrgentAllergenCard.jsx';
import { formatShortDate } from './manifestUtils.js';

export function ManifestRail({
  activeSafetyRows,
  allergenOrderCount,
  noteOnlyCount,
  onOpenRow,
  visibleScheduled,
  scheduledRows,
  skippedRows,
  shareWaHref,
  sessionLabel,
  date,
  finalizing,
  sessionCompleted,
  buildingStats,
  clusterFilter,
  setClusterFilter,
  copied,
  onCopyManifest,
  onRequestFinalize,
}) {
  return (
        <aside className="manifest-rail-col manifest-enter" aria-label="Ringkasan dan tindakan dapur">
          <UrgentAllergenCard activeSafetyRows={activeSafetyRows} allergenOrderCount={allergenOrderCount} noteOnlyCount={noteOnlyCount} date={date} onOpenRow={onOpenRow} />

          <Panel
            as="div"
            ariaLabel="Ringkasan porsi dapur"
            bodyClassName="manifest-receipt-slip"
            footer={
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
                  onClick={onRequestFinalize}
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
            }
          >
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
                  onClick={onCopyManifest}
                  className="manifest-receipt-copy"
                >
                  <IconCopy className="w-3.5 h-3.5 shrink-0" />
                  <span>{copied ? 'Teks tersalin' : 'Salin daftar'}</span>
                </button>
              )}
          </Panel>
        </aside>
  );
}
