import React, { useEffect, useState } from 'react';
import { Panel } from '../../../components/Panel.jsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/Select.jsx';
import {
  DEFAULT_SKIP_CUTOFFS,
  formatSkipCutoffLabel,
  isValidSkipCutoffs,
  normalizeSkipCutoffs,
} from '../../../student/skip-cutoff.mjs';

const DAY_OFFSET_OPTIONS = [
  { value: '-1', label: 'H-1 (sehari sebelumnya)' },
  { value: '0', label: 'Hari H (hari makan)' },
];

export function CutoffPanel({ config, onUpdateConfig }) {
  const [draft, setDraft] = useState(() => normalizeSkipCutoffs(config?.skip_cutoffs));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (dirty) return;
    setDraft(normalizeSkipCutoffs(config?.skip_cutoffs));
  }, [
    config?.skip_cutoffs?.morning_time,
    config?.skip_cutoffs?.morning_day_offset,
    config?.skip_cutoffs?.afternoon_time,
    config?.skip_cutoffs?.afternoon_day_offset,
    dirty,
  ]);

  function updateField(field, value) {
    setDraft((prev) => ({ ...prev, [field]: value }));
    setDirty(true);
    setSaved(false);
    setError('');
  }

  async function handleSave(e) {
    e.preventDefault();
    const candidate = {
      morning_time: draft.morning_time,
      morning_day_offset: Number(draft.morning_day_offset),
      afternoon_time: draft.afternoon_time,
      afternoon_day_offset: Number(draft.afternoon_day_offset),
    };
    if (!isValidSkipCutoffs(candidate)) {
      setError('Batas Makan Pagi harus lebih awal dari batas Makan Sore.');
      return;
    }
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      await onUpdateConfig({ skip_cutoffs: candidate });
      setDirty(false);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch {
      setError('Batas waktu skip belum tersimpan. Periksa koneksi lalu coba lagi.');
    } finally {
      setSaving(false);
    }
  }

  const morningPreview = formatSkipCutoffLabel(draft, 'morning', { dot: true });
  const afternoonPreview = formatSkipCutoffLabel(draft, 'afternoon', { dot: true });

  return (
    <Panel
      headingId="skip-cutoff-heading"
      title="Batas Waktu Skip"
      meta={dirty ? 'Belum disimpan' : saved ? 'Tersimpan' : 'Berlaku global'}
      metaTone={dirty ? 'warn' : saved ? 'ok' : undefined}
    >
      <form onSubmit={handleSave} className="settings-tray-card-body">
        <div className="settings-field-row">
          <div>
            <label htmlFor="cutoff-morning-offset" className="settings-field-label">
              Hari Batas Makan Pagi
            </label>
            <Select
              value={String(draft.morning_day_offset)}
              onValueChange={(val) => updateField('morning_day_offset', Number(val))}
            >
              <SelectTrigger id="cutoff-morning-offset" aria-label="Hari batas skip makan pagi" className="w-full min-h-[44px]">
                <SelectValue placeholder="Pilih hari" />
              </SelectTrigger>
              <SelectContent>
                {DAY_OFFSET_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="cutoff-morning-time" className="settings-field-label">
              Jam Batas Makan Pagi (WIB)
            </label>
            <input
              id="cutoff-morning-time"
              type="time"
              value={draft.morning_time}
              onChange={(e) => updateField('morning_time', e.target.value)}
              className="settings-input"
              required
            />
          </div>
        </div>

        <div className="settings-field-row">
          <div>
            <label htmlFor="cutoff-afternoon-offset" className="settings-field-label">
              Hari Batas Makan Sore
            </label>
            <Select
              value={String(draft.afternoon_day_offset)}
              onValueChange={(val) => updateField('afternoon_day_offset', Number(val))}
            >
              <SelectTrigger id="cutoff-afternoon-offset" aria-label="Hari batas skip makan sore" className="w-full min-h-[44px]">
                <SelectValue placeholder="Pilih hari" />
              </SelectTrigger>
              <SelectContent>
                {DAY_OFFSET_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label htmlFor="cutoff-afternoon-time" className="settings-field-label">
              Jam Batas Makan Sore (WIB)
            </label>
            <input
              id="cutoff-afternoon-time"
              type="time"
              value={draft.afternoon_time}
              onChange={(e) => updateField('afternoon_time', e.target.value)}
              className="settings-input"
              required
            />
          </div>
        </div>

        <p className="text-xs text-[#65524b] leading-relaxed">
          Berlaku untuk Portal Pelanggan, verifikasi HITL, dan balasan bot: Pagi sebelum{' '}
          <strong>{morningPreview}</strong>, Sore sebelum <strong>{afternoonPreview}</strong>.
          {draft.morning_day_offset === DEFAULT_SKIP_CUTOFFS.morning_day_offset &&
            draft.morning_time === DEFAULT_SKIP_CUTOFFS.morning_time &&
            ' (Contoh: untuk Selasa pagi, skip sebelum Senin 21.00 WIB.)'}
        </p>

        {error && (
          <p role="alert" className="text-xs font-bold text-[#b42318]">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-3">
          {saved && !dirty && (
            <span className="text-xs font-bold text-[#2f6849]" role="status">
              Tersimpan
            </span>
          )}
          <button
            type="submit"
            disabled={saving || !dirty}
            className="btn-primary-blue text-sm min-h-[44px] px-5"
          >
            {saving ? 'Menyimpan…' : 'Simpan Batas Waktu'}
          </button>
        </div>
      </form>
    </Panel>
  );
}
