import React from 'react';
import { Modal } from '../../../components/Modal.jsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/Select.jsx';
import { TimeWindowRuler } from './TimeWindowRuler.jsx';
import { DAYS, formatDaysIndonesian, formatWibClock } from './scheduleUtils.js';

export function ScheduleModals({
  addRuleOpen,
  onCloseRuleModal,
  editingRuleId,
  editingRule,
  newLabel,
  setNewLabel,
  newStart,
  setNewStart,
  newEnd,
  setNewEnd,
  newDays,
  onToggleNewDay,
  ruleError,
  ruleSaving,
  onSaveRule,
  onRequestDeleteRule,
  deleteTarget,
  onCloseDelete,
  onConfirmDeleteRule,
  confirmAlwaysOnOpen,
  onCloseAlwaysOn,
  onConfirmAlwaysOn,
}) {
  return (
    <>
      {/* Add / Edit Schedule Rule Modal */}
      <Modal
        open={addRuleOpen}
        onClose={onCloseRuleModal}
        title={editingRuleId ? 'Ubah Jadwal Bot' : 'Tambah Jadwal Bot'}
        subtitle="Tentukan jam aktif balasan otomatis dalam zona waktu WIB."
      >
        <form onSubmit={onSaveRule} className="space-y-4">
          <div>
            <label htmlFor="rule-label" className="settings-field-label">
              Nama Jadwal
            </label>
            <input
              id="rule-label"
              type="text"
              required
              placeholder="Contoh: Shift Sore Dapur"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              className="settings-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              { id: 'rule-start', label: 'Mulai (WIB)', value: newStart, setValue: setNewStart },
              { id: 'rule-end', label: 'Selesai (WIB)', value: newEnd, setValue: setNewEnd },
            ].map((field) => {
              const [hh = '00', mm = '00'] = String(field.value || '00:00').split(':');
              const minuteOpts = [...new Set(['00', '15', '30', '45', mm])].sort();
              return (
                <div key={field.id}>
                  <label htmlFor={`${field.id}-h`} className="settings-field-label">
                    {field.label}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Select
                      value={hh.padStart(2, '0')}
                      onValueChange={(next) => field.setValue(`${next}:${mm.padStart(2, '0')}`)}
                    >
                      <SelectTrigger
                        id={`${field.id}-h`}
                        aria-label={`${field.label} jam`}
                        className="flex-1 tabular-nums"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Array.from({ length: 24 }, (_, h) => {
                          const v = String(h).padStart(2, '0');
                          return <SelectItem key={v} value={v}>{v}</SelectItem>;
                        })}
                      </SelectContent>
                    </Select>
                    <span className="text-sm font-semibold text-[#826f65]" aria-hidden="true">.</span>
                    <Select
                      value={mm.padStart(2, '0')}
                      onValueChange={(next) => field.setValue(`${hh.padStart(2, '0')}:${next}`)}
                    >
                      <SelectTrigger
                        id={`${field.id}-m`}
                        aria-label={`${field.label} menit`}
                        className="flex-1 tabular-nums"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {minuteOpts.map((m) => (
                          <SelectItem key={m} value={m}>{m}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              );
            })}
          </div>

          <TimeWindowRuler start={newStart} end={newEnd} />

          <div>
            <span className="settings-field-label">Hari Berlaku</span>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5" role="group" aria-label="Hari berlaku">
              {DAYS.map((d) => {
                const active = newDays.includes(d.key);
                return (
                  <button
                    key={d.key}
                    type="button"
                    aria-pressed={active}
                    aria-label={d.full}
                    onClick={() => onToggleNewDay(d.key)}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors ${
                      active
                        ? 'border-[#361413] bg-[#361413] text-white'
                        : 'border-[#e5e5e5] bg-white text-[#563127] hover:bg-[#f5f5f5]'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          {ruleError && (
            <p className="text-xs font-bold text-[#b42318]" role="alert">
              {ruleError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#eaeaea]">
            {editingRule ? (
              <button
                type="button"
                onClick={() => onRequestDeleteRule(editingRule)}
                className="min-h-[44px] px-3 rounded-xl border border-[#f5c2be] bg-[#fef2f2] text-xs font-bold text-[#b42318] hover:bg-[#fde2df] inline-flex items-center gap-1.5 transition-colors"
              >
                <IconTrash className="w-4 h-4" />
                Hapus Jadwal
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onCloseRuleModal}
                className="btn-ghost min-h-[44px]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={ruleSaving || newDays.length === 0}
                className="btn-primary-blue min-h-[44px] px-5"
              >
                {ruleSaving ? 'Menyimpan…' : 'Simpan Jadwal'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Safe Delete Schedule Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={onCloseDelete}
        title={`Hapus jadwal "${deleteTarget?.label || ''}"?`}
        subtitle={
          deleteTarget
            ? `${formatWibClock(deleteTarget.start)} – ${formatWibClock(deleteTarget.end)} WIB · ${formatDaysIndonesian(deleteTarget.days)}`
            : ''
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127]">
            Pada jam ini, balasan otomatis akan berhenti dan Admin perlu membalas manual.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCloseDelete} className="btn-ghost min-h-[44px]">
              Batal
            </button>
            <button
              type="button"
              onClick={onConfirmDeleteRule}
              className="btn-primary-red text-sm min-h-[44px]"
            >
              Ya, Hapus Jadwal
            </button>
          </div>
        </div>
      </Modal>

      {/* Confirm 24/7 Selalu Mode Modal */}
      <Modal
        open={confirmAlwaysOnOpen}
        onClose={onCloseAlwaysOn}
        title="Aktifkan Balasan Otomatis 24 Jam?"
        subtitle="Mode Selalu mengabaikan jadwal mingguan."
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127]">
            Bot akan membalas seluruh pesan pelanggan sepanjang hari tanpa menunggu jam aktif.
            Admin tetap bisa mengambil alih chat atau kembali ke mode Manual kapan saja.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onCloseAlwaysOn}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={onConfirmAlwaysOn}
              className="btn-primary-blue text-sm min-h-[44px]"
            >
              Ya, Aktifkan Selalu
            </button>
          </div>
        </div>
      </Modal>

    </>
  );
}
