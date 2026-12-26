import React, { useState } from 'react';
import { Modal } from '../../components/Modal.jsx';
import { extractApiError } from '../../lib/api.js';

export function CancelOrder({ order, disabled, onCancelOrder, onSuccess, onError }) {
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  async function handleCancelOrder() {
    if (cancelling) return;
    setCancelling(true);
    try {
      await onCancelOrder(order.id);
      onSuccess('Pesanan berhasil dibatalkan.');
    } catch (err) {
      onError({ text: extractApiError(err, 'Gagal membatalkan pesanan.'), error: true });
    } finally {
      setOpen(false);
      setCancelling(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn-ghost order-cancel"
        aria-label="Batalkan pesanan"
        title="Batalkan pesanan"
        disabled={disabled || cancelling}
        onClick={() => setOpen(true)}
      >
        Batalkan
      </button>
      <Modal open={open} onClose={() => { if (!cancelling) setOpen(false); }}
        title="Batalkan pesanan ini?" tone="danger"
        subtitle="Pesanan akan ditutup. Jika sudah transfer, hubungi admin untuk menindaklanjuti pembayaran."
        footer={(
          <>
            <button type="button" className="btn-ghost" disabled={cancelling} onClick={() => setOpen(false)}>
              Kembali
            </button>
            <button type="button" className="btn-primary-red" disabled={cancelling} onClick={handleCancelOrder}>
              {cancelling ? 'Membatalkan…' : 'Ya, Batalkan Pesanan'}
            </button>
          </>
        )}>
        <p>Pesanan <strong>{order.package_name}</strong> ({order.reference_code || 'menunggu kode'}) belum memiliki jadwal makan aktif.</p>
      </Modal>
    </>
  );
}
