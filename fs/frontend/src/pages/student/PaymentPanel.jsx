import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { deliveryDays, packagePhoto } from '../../lib/catalog.js';
import { photo } from '../../lib/foodAssets';
import { Panel } from '../../components/Panel.jsx';

export function formatRupiah(amount) {
  return `Rp${Number(amount || 0).toLocaleString('id-ID')}`;
}

export function CopyButton({ label, value, onError }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onError({ text: 'Tidak dapat menyalin otomatis. Salin teks secara manual.', error: true });
    }
  }

  return (
    <button type="button" className="student-link" onClick={copy} aria-live="polite">
      {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Tersalin' : label}
    </button>
  );
}

export function OrderSummary({ checkout, packages, startDate, todayIso, maxStartIso, busy, onDate, onError, children }) {
  const pkg = packages.find(p => p.id === checkout.package_id) || checkout;
  const canEdit = checkout.status === 'PENDING_PAYMENT' && ['UNPAID', 'REJECTED'].includes(checkout.payment_status);
  const sessions = (checkout.sessions_allowed || []).map(s => s === 'morning' ? 'Pagi' : 'Sore').join(' & ');
  return (
    <Panel title="Pesanan" bodyClassName="order-summary" bodyPad="sm">
      <div className="package-overview">
        {pkg.sessions_allowed?.length > 0 && <img {...photo(packagePhoto(pkg), '72px')} alt="" />}
        <div>
          <h3>{checkout.package_name}</h3>
          <p>{checkout.total_meals} porsi · {sessions}</p>
          <strong>{formatRupiah(checkout.amount_idr)} total</strong>
          <p>{deliveryDays(checkout.delivery_days ?? [1, 2, 3, 4, 5, 6, 7])}</p>
        </div>
      </div>
      <p className="mt-3">Satu porsi per sesi. Menu berganti sesuai jadwal dapur.
        Jadwal aktif setelah pembayaran diverifikasi.</p>
      <div className="order-line">
        <div>
          <p>Kode pesanan</p>
          <strong>{checkout.reference_code || 'Menunggu kode'}</strong>
        </div>
        {checkout.reference_code && <CopyButton label="Salin" value={checkout.reference_code} onError={onError} />}
      </div>
      <div className="order-line">
        {canEdit ? (
          <>
            <label htmlFor="checkout-start-date">Tanggal mulai</label>
            <input id="checkout-start-date" type="date" min={todayIso} max={maxStartIso}
              value={startDate} disabled={busy} onChange={e => onDate(e.target.value)} />
          </>
        ) : (
          <>
            <span>Tanggal mulai</span>
            <strong>{checkout.start_date && new Date(checkout.start_date + 'T00:00:00+07:00')
              .toLocaleDateString('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' })}</strong>
          </>
        )}
      </div>
      {children && <div className="order-line order-controls">{children}</div>}
    </Panel>
  );
}

export function PaymentPanel({ paymentInfo }) {
  const qr = paymentInfo?.qris_image_url || '/qris-namirims.jpg';
  const merchant = paymentInfo?.merchant_name || 'Namirims';
  return (
    <Panel
      title="Pembayaran QRIS"
      className="order-payment"
      bodyPad="none"
      bodyClassName="order-qr-body"
      footer={(
        <a
          className="btn-ghost w-full justify-center order-qr-save"
          href={qr}
          download="QRIS-Namirims.jpg"
        >
          <Download size={16} />
          <span>Simpan QRIS</span>
        </a>
      )}
    >
      <a
        className="order-qr"
        href={qr}
        target="_blank"
        rel="noreferrer"
        aria-label="Buka QRIS Namirims ukuran penuh"
      >
        <img src={qr} alt={`QRIS resmi ${merchant}`} />
      </a>
    </Panel>
  );
}
