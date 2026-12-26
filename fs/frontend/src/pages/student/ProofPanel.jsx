import React, { useEffect, useRef, useState } from 'react';
import { CircleCheck, ImagePlus, MessageCircle, Upload } from 'lucide-react';
import { Panel } from '../../components/Panel.jsx';
import { compressPaymentProof, formatBytes } from '../../lib/imageCompress.js';
import { CopyButton, formatRupiah } from './PaymentPanel.jsx';

function usePreview(blob) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const next = blob && URL.createObjectURL(blob);
    setUrl(next);
    return () => { if (next) URL.revokeObjectURL(next); };
  }, [blob]);
  return url;
}

const PROOF_FORM_ID = 'checkout-proof-form';

function triggerShake(el) {
  if (!el || typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.getAnimations().forEach((a) => {
    if (a.id === 'proof-shake') a.cancel();
  });
  el.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-6px)' },
      { transform: 'translateX(6px)' },
      { transform: 'translateX(-4px)' },
      { transform: 'translateX(4px)' },
      { transform: 'translateX(0)' },
    ],
    { id: 'proof-shake', duration: 360, easing: 'cubic-bezier(0.36, 0.07, 0.19, 0.97)' },
  );
}

function flashTarget(el) {
  if (!el) return;
  el.dataset.needsAction = 'true';
  el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  window.setTimeout(() => { delete el.dataset.needsAction; }, 900);
}

export function ProofPanel({
  checkout, paymentInfo, isPreviewMode, proofVersion, note, setNote, addressReady, busy, uploading,
  onSubmit, onError, onGoSchedule, waHref, cancelControl,
}) {
  const merchant = paymentInfo?.merchant_name || 'Namirims';
  const perMeal = checkout.total_meals > 0 ? Math.round(checkout.amount_idr / checkout.total_meals) : 0;
  const [selected, setSelected] = useState(null);
  const [replacing, setReplacing] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const processing = useRef(false);
  const submitBtnRef = useRef(null);
  const pickerRef = useRef(null);
  const hintRef = useRef(null);
  const preview = usePreview(selected?.blob);
  const savedPreview = usePreview(checkout.preview_proof);
  const savedProofSrc = isPreviewMode ? savedPreview :
    `/api/v1/student/subscriptions/${checkout.id}/proof?v=${proofVersion}`;
  const showSaved = checkout.payment_status === 'SUBMITTED' && checkout.has_proof && !replacing;

  async function selectFile(file) {
    if (!file || processing.current || busy) return;
    processing.current = true;
    onError(null);
    setSelected(null);
    setCompressing(true);
    try {
      const compressed = await compressPaymentProof(file);
      setSelected({ ...compressed, name: file.name });
    } catch (err) {
      onError({ text: err instanceof Error ? err.message : 'Gagal membaca foto bukti.', error: true });
    } finally {
      processing.current = false;
      setCompressing(false);
    }
  }

  const isBlocked = !selected || !addressReady;

  async function submit(event) {
    event.preventDefault();
    if (busy || compressing) return;
    if (!selected) {
      triggerShake(submitBtnRef.current);
      triggerShake(pickerRef.current);
      flashTarget(pickerRef.current);
      return;
    }
    if (!addressReady) {
      triggerShake(submitBtnRef.current);
      const target = hintRef.current;
      triggerShake(target);
      flashTarget(target);
      return;
    }
    if (await onSubmit(selected)) {
      setSelected(null);
      setReplacing(false);
    }
  }

  const panelFooter = showSaved ? (
    <div className="order-proof-footer">
      {cancelControl}
      <button type="button" className="btn-primary-blue order-proof-primary" onClick={onGoSchedule}>
        Lihat Jadwal
      </button>
    </div>
  ) : (
    <div className="order-proof-footer">
      {cancelControl}
      <button
        ref={submitBtnRef}
        type="submit"
        form={PROOF_FORM_ID}
        className="btn-primary-blue order-proof-primary"
        disabled={busy || compressing}
        aria-disabled={isBlocked ? 'true' : undefined}
        data-blocked={isBlocked ? 'true' : undefined}
      >
        <Upload size={17} />
        <span>{uploading ? 'Mengunggah…' : 'Kirim Bukti Pembayaran'}</span>
      </button>
    </div>
  );

  return (
    <Panel
      title={showSaved ? 'Bukti pembayaran' : 'Kirim bukti pembayaran'}
      className="order-proof"
      bodyPad="none"
      bodyClassName="order-proof-body"
      ariaBusy={uploading || compressing}
      footer={panelFooter}
    >
      {/* Section 1: Amount hero */}
      <div className="order-proof-section order-amount-row">
        <div className="min-w-0">
          <p className="order-kicker">Total tagihan</p>
          <div className="order-amount-line">
            <strong className="order-total">{formatRupiah(checkout.amount_idr)}</strong>
            {perMeal > 0 && <span className="order-per-meal">({formatRupiah(perMeal)}/porsi)</span>}
          </div>
        </div>
        <CopyButton label="Salin nominal" value={checkout.amount_idr} onError={onError} />
      </div>

      {/* Section 2: Scannable transfer details */}
      <dl className="order-proof-section order-transfer-grid">
        <div className="order-kv">
          <dt>Tujuan</dt>
          <dd>
            <strong>{merchant}</strong>
            {paymentInfo?.nmid && <span className="order-nmid">{paymentInfo.nmid}</span>}
          </dd>
        </div>
        <div className="order-kv">
          <dt>Catatan transfer</dt>
          <dd><strong className="order-ref-code">{checkout.reference_code || 'pesanan'}</strong></dd>
        </div>
        {paymentInfo?.is_placeholder && (
          <p className="order-placeholder-note" role="alert">
            {paymentInfo.instructions || 'Contoh QRIS. Jangan gunakan untuk pembayaran.'}
          </p>
        )}
      </dl>

      {/* Section 3: Proof upload / saved proof */}
      <div className="order-proof-section">
        {showSaved ? (
          <div className="student-fields">
            <div className="saved-proof">
              {savedProofSrc && (
                <a href={savedProofSrc} target="_blank" rel="noreferrer">
                  <img src={savedProofSrc} alt="Bukti pembayaran yang diunggah" />
                </a>
              )}
              <div>
                <strong className="flex items-center gap-2"><CircleCheck size={18} />Bukti pembayaran diterima</strong>
                {checkout.proof_uploaded_at && (
                  <p>Diunggah {new Date(checkout.proof_uploaded_at).toLocaleString('id-ID', {
                    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
                  })} WIB{checkout.proof_size ? ' · ' + formatBytes(checkout.proof_size) : ''}</p>
                )}
                {checkout.customer_note && <p>Catatan: {checkout.customer_note}</p>}
              </div>
            </div>
            <p className="text-xs text-[#5c473e]">Jadwal makan akan aktif setelah admin memverifikasi pembayaranmu.</p>
            <div>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => setReplacing(true)}>
                Ganti Bukti
              </button>
            </div>
          </div>
        ) : (
          <form id={PROOF_FORM_ID} onSubmit={submit} className="student-fields">
            {checkout.payment_status === 'REJECTED' && checkout.reject_reason && (
              <p role="alert"><strong>Catatan admin dapur</strong><br />{checkout.reject_reason}</p>
            )}
            {!addressReady && (
              <p ref={hintRef} className="order-address-hint">
                Lengkapi klaster pengantaran dan alamat sebelum mengirim bukti bayar.
              </p>
            )}
            <label ref={pickerRef} className="proof-picker" data-active={dragActive}
              onDragOver={e => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={e => { e.preventDefault(); setDragActive(false); selectFile(e.dataTransfer.files[0]); }}>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
                aria-label="Pilih bukti pembayaran" disabled={busy || compressing}
                onChange={e => { selectFile(e.target.files[0]); e.target.value = ''; }} />
              {selected ? (
                <>
                  {preview && <img src={preview} alt="Pratinjau bukti pembayaran" />}
                  <strong>{selected.name}</strong>
                  <span>Siap dikirim · {formatBytes(selected.size)}</span>
                  <strong>Ganti foto</strong>
                </>
              ) : (
                <>
                  <ImagePlus size={24} />
                  <strong>{compressing ? 'Memproses gambar…' : 'Pilih foto atau screenshot bukti bayar'}</strong>
                  <span>JPG, PNG, atau WebP · otomatis dikompres (maks 3 MB)</span>
                </>
              )}
            </label>
            <div>
              <label className="field-label" htmlFor="checkout-note">Catatan untuk admin (opsional)</label>
              <input id="checkout-note" type="text" maxLength={300} value={note} disabled={busy}
                onChange={e => setNote(e.target.value)} placeholder="Contoh: A.n. Budi, bayar via GoPay" />
            </div>
            {replacing && (
              <div>
                <button type="button" className="btn-ghost" disabled={busy || compressing}
                  onClick={() => { setSelected(null); setReplacing(false); }}>Batal ganti</button>
              </div>
            )}
          </form>
        )}

        {waHref && (
          <a href={waHref} target="_blank" rel="noreferrer" className="student-link mt-3">
            <MessageCircle size={17} />Kesulitan unggah? Kirim bukti via WhatsApp admin
          </a>
        )}
      </div>
    </Panel>
  );
}
