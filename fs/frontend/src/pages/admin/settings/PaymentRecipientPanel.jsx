import React, { useState } from 'react';
import { normalizePhone } from '../../../lib/api.js';
import { Panel } from '../../../components/Panel.jsx';

export function PaymentRecipientPanel({ saved, onSave, botPhone, open, onToggle }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const value = draft ?? saved ?? '';
  const raw = value.trim();
  const phone = normalizePhone(raw);
  const valid = !raw || (
    raw.length <= 32
    && /^\+?[0-9][0-9 -]*$/.test(raw)
    && !raw.startsWith('+0')
    && /^628\d{7,12}$/.test(phone)
  );
  const unavailable = typeof saved !== 'string';

  async function submit(event) {
    event.preventDefault();
    if (saving || unavailable || !valid || saved === phone) return;
    setSaving(true);
    setError('');
    try {
      await onSave({ payment_notification_phone: phone });
      setDraft(null);
    } catch (err) {
      setError(err.message || 'Nomor belum tersimpan. Coba lagi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel
      headingId="payment-heading"
      title="Notifikasi Bayar"
      collapsible
      open={open}
      onToggle={onToggle}
      meta={saved ? 'Terpasang' : 'Bawaan'}
      metaTone={saved ? 'ok' : undefined}
    >
      <form className="settings-tray-card-body" onSubmit={submit}>
        <div>
          <label htmlFor="payment-phone" className="settings-field-label">
            WhatsApp penerima bukti bayar
          </label>
          <div className="settings-inline-form">
            <input
              id="payment-phone"
              type="tel"
              autoComplete="off"
              value={value}
              placeholder="0812 3456 7890"
              aria-invalid={!valid}
              aria-describedby="payment-hint"
              disabled={saving || unavailable}
              onChange={(e) => {
                setDraft(e.target.value);
                setError('');
              }}
              className="settings-input"
            />
            <button
              type="submit"
              className="btn-primary-blue settings-save-compact text-xs"
              disabled={saving || unavailable || !valid || phone === saved}
            >
              {saving ? 'Menyimpan…' : !raw && saved ? 'Reset' : 'Simpan'}
            </button>
          </div>
          <p id="payment-hint" className="mt-2 text-xs text-[#735f54] leading-relaxed">
            {unavailable
              ? 'Pengaturan belum dimuat. Muat ulang halaman.'
              : !valid
                ? 'Gunakan nomor Indonesia awalan 08, 628, atau +628.'
                : phone && phone === normalizePhone(botPhone)
                  ? 'Nomor ini sama dengan bot. Pesan akan masuk ke chat sendiri.'
                  : 'Kosongkan untuk memakai nomor bisnis bawaan. Bukti dikirim sebagai tautan privat admin.'}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-xs font-bold text-[#b42318]">
            {error}
          </p>
        )}
      </form>
    </Panel>
  );
}
