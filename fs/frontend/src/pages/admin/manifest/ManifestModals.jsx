import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '../../../components/Modal.jsx';
import { DietaryBadges } from '../../../components/DietaryBadges.jsx';
import { Avatar } from '../../../components/Avatar.jsx';
import { SOURCE_LABELS, STATUS_OPTIONS, formatShortDate, hasSpecialNote } from './manifestUtils.js';

export function ManifestModals({
  date,
  sessionLabel,
  selectedRow,
  onCloseRowSheet,
  pendingStatus,
  setPendingStatus,
  statusChanged,
  statusError,
  setStatusError,
  updatingStatus,
  onConfirmStatus,
  confirmOpen,
  onCloseFinalize,
  finalizing,
  finalizeError,
  onFinalize,
  scheduledRows,
  skippedRows,
  allergenOrderCount,
  isWrongDate,
  isBeforeAfternoonCutoff,
}) {
  return (
    <>
      {/* Status Override Sheet */}
      <Modal
        open={Boolean(selectedRow)}
        onClose={onCloseRowSheet}
        title="Ubah status porsi"
        subtitle={selectedRow ? `${formatShortDate(date)}, Sesi ${sessionLabel}` : ''}
        footer={selectedRow && (
          <>
            <button
              type="button"
              disabled={updatingStatus}
              onClick={onCloseRowSheet}
              className="btn-ghost min-h-[44px]"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={updatingStatus || !statusChanged}
              onClick={onConfirmStatus}
              className="btn-primary-blue text-sm min-h-[44px]"
            >
              {updatingStatus ? 'Menyimpan...' : 'Simpan Status'}
            </button>
          </>
        )}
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
          </div>
        )}
      </Modal>

      {/* Finalize Session Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => !finalizing && onCloseFinalize()}
        tone={isWrongDate ? 'danger' : 'default'}
        title={`Selesaikan ${scheduledRows.length} porsi?`}
        subtitle={`Sesi ${sessionLabel} · ${formatShortDate(date)}`}
        footer={(
          <>
            <button
              type="button"
              disabled={finalizing}
              onClick={onCloseFinalize}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={finalizing}
              onClick={onFinalize}
              className={`${isWrongDate ? 'btn-primary-red' : 'btn-primary-blue'} text-sm min-h-[44px]`}
            >
              {finalizing ? 'Memproses...' : 'Ya, Selesaikan'}
            </button>
          </>
        )}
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
        </div>
      </Modal>

    </>
  );
}
