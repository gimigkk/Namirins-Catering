import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CircleAlert, CircleCheck, X } from 'lucide-react';
import { api, extractApiError } from '../../lib/api.js';
import { todayWibIso } from '../../lib/wib.js';
import { CancelOrder } from './CancelOrder.jsx';
import { Panel } from '../../components/Panel.jsx';
import { serializeAddressState } from '../../components/AddressFields.jsx';
import { DeliveryPanel, useDeliveryDetails } from './DeliveryPanel.jsx';
import { OrderSummary, PaymentPanel, formatRupiah } from './PaymentPanel.jsx';
import { ProofPanel } from './ProofPanel.jsx';
import './Student.css';

function addDaysIso(baseIso, days) {
  const date = new Date(`${baseIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function previewOrder(checkoutId, studentData, packages) {
  const found = studentData.pending_subscriptions?.find(row => row.id === checkoutId);
  if (!found) return null;
  const pkg = packages.find(p => p.id === found.package_id);
  const profile = studentData.profile;
  return {
    checkout: {
      ...found,
      package_code: pkg?.code || found.package_code,
      sessions_allowed: pkg?.sessions_allowed || found.sessions_allowed || ['morning', 'afternoon'],
      delivery_days: pkg?.delivery_days || found.delivery_days || [1, 2, 3, 4, 5, 6, 7],
      customer_name: profile.full_name,
      dorm_cluster: profile.dorm_cluster,
      room_detail: profile.room_detail,
      customer_dietary_notes: profile.dietary_notes || '',
      customer_allergens: profile.allergens || [],
    },
    payment_info: studentData.payment_info || {
      merchant_name: 'Namirims',
      nmid: 'ID1025382308589',
      qris_image_url: '/qris-namirims.jpg',
      is_placeholder: false,
      instructions: 'Scan QRIS resmi Namirims (A01) lalu bayar sesuai nominal tagihan.',
      whatsapp_phone: null,
    },
    menu_options: studentData.menu_options,
    today_menu: studentData.today_menu,
  };
}

// App keys this page by checkout ID. Keep the initial snapshot stable during profile refreshes.
export function CheckoutPage(props) {
  const { isPreviewMode, checkoutId, studentData, packages, onBack } = props;
  const [data, setData] = useState(() => isPreviewMode ? previewOrder(checkoutId, studentData, packages) : null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (isPreviewMode) return;
    const controller = new AbortController();
    api.getStudentCheckout(checkoutId, controller.signal).then(res => {
      if (!controller.signal.aborted) setData(res.data);
    }).catch(err => {
      if (!controller.signal.aborted) setError(extractApiError(err, 'Detail pesanan gagal dimuat.'));
    });
    return () => controller.abort();
  }, [checkoutId, isPreviewMode, retry]);

  if (data?.checkout) return <Checkout {...props} data={data} />;
  const failed = error || isPreviewMode;
  return (
    <div className="student">
      <button className="student-link" onClick={() => onBack()}><ArrowLeft size={18} />Kembali ke Paket</button>
      <Panel nested={false} role={failed ? 'alert' : 'status'}>
        <h1>{failed ? 'Checkout tidak dapat dibuka' : 'Memuat detail pembayaran…'}</h1>
        {failed && (
          <>
            <p>{error || 'Pesanan tidak ditemukan atau sudah dibatalkan.'}</p>
            <div className="student-actions">
              {!isPreviewMode && <button className="btn-ghost" onClick={() => { setError(''); setRetry(retry + 1); }}>Coba lagi</button>}
              <button className="btn-primary-blue" onClick={() => onBack()}>Pilih Paket Lain</button>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

function Checkout({
  data, packages, isPreviewMode, onBack, onGoSchedule, onSaveProfile,
  onPreviewUpdate, onCancelOrder, onRefreshDashboard,
}) {
  const paymentInfo = data.payment_info;
  const [checkout, setCheckout] = useState(data.checkout);
  const [note, setNote] = useState(checkout.customer_note || '');
  const todayIso = todayWibIso();
  const maxStartIso = addDaysIso(todayIso, 30);
  const [startDate, setStartDate] = useState(checkout.start_date || todayIso);
  const [savingDate, setSavingDate] = useState(false);
  const [proofVersion, setProofVersion] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const uploadAbortRef = useRef(null);
  const headingRef = useRef(null);
  const details = useDeliveryDetails(checkout, setCheckout, onSaveProfile, setFeedback);
  const { buildProfilePatch, validateDetails, saveDetailsIfNeeded, addressReady } = details;
  const { address, dietaryNotes, allergens } = details.fields;
  const busy = savingDate || details.savingDetails || uploading;

  useEffect(() => {
    if (!proofVersion) return;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [proofVersion]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!feedback) return undefined;
    const timer = window.setTimeout(() => setFeedback(null), feedback.error ? 8000 : 4000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  async function handleStartDateChange(nextDate) {
    if (!nextDate || nextDate === startDate || savingDate) return;
    if (isPreviewMode && (nextDate < todayIso || nextDate > maxStartIso)) {
      setFeedback({ text: 'Tanggal mulai harus antara hari ini dan 30 hari ke depan.', error: true });
      return;
    }
    setStartDate(nextDate);
    if (isPreviewMode) {
      const next = { ...checkout, start_date: nextDate };
      setCheckout(next);
      onPreviewUpdate?.(next);
      setFeedback({ text: 'Tanggal mulai diperbarui.', error: false });
      return;
    }
    setSavingDate(true);
    try {
      const res = await api.updateStudentCheckout(checkout.id, { start_date: nextDate });
      setCheckout(prev => ({ ...prev, ...res.data.checkout }));
      setFeedback({ text: 'Tanggal mulai diperbarui.', error: false });
    } catch (err) {
      setStartDate(checkout.start_date);
      setFeedback({ text: extractApiError(err, 'Gagal mengubah tanggal mulai.'), error: true });
    } finally {
      setSavingDate(false);
    }
  }

  async function handleSubmitProof(selectedFile) {
    if (uploadAbortRef.current) return false;
    setFeedback(null);

    const patch = buildProfilePatch();
    if (!validateDetails(patch)) return;

    setUploading(true);
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const saved = await saveDetailsIfNeeded(patch);
      if (!saved || controller.signal.aborted) return false;

      const trimmedNote = note.trim();
      if (isPreviewMode) {
        const updated = {
          ...checkout,
          customer_name: patch.full_name,
          dorm_cluster: patch.dorm_cluster,
          room_detail: patch.room_detail,
          customer_dietary_notes: patch.dietary_notes,
          customer_allergens: patch.allergens,
          customer_note: trimmedNote,
          payment_status: 'SUBMITTED',
          has_proof: true,
          proof_size: selectedFile.size,
          proof_mime: selectedFile.mime,
          proof_uploaded_at: new Date().toISOString(),
          reject_reason: null,
          preview_proof: selectedFile.blob,
        };
        setCheckout(updated);
        setProofVersion(v => v + 1);
        onPreviewUpdate?.(updated);
        setFeedback({ text: 'Bukti pembayaran tersimpan (simulasi pratinjau).', error: false });
        return true;
      }

      if (trimmedNote !== (checkout.customer_note || '')) {
        await api.updateStudentCheckout(checkout.id, {
          customer_note: trimmedNote,
          payment_method: 'QRIS',
        });
      }

      if (controller.signal.aborted) return false;
      const res = await api.uploadPaymentProof(
        checkout.id,
        selectedFile.blob,
        selectedFile.mime,
        controller.signal,
      );
      setCheckout((prev) => ({
        ...prev,
        ...res.data.payment,
        id: prev.id,
        customer_name: patch.full_name,
        dorm_cluster: patch.dorm_cluster,
        room_detail: patch.room_detail,
        customer_dietary_notes: patch.dietary_notes,
        customer_allergens: patch.allergens,
        customer_note: trimmedNote,
      }));
      setProofVersion((v) => v + 1);
      setFeedback({ text: 'Bukti tersimpan dan masuk antrean verifikasi admin.', error: false });
      try {
        await onRefreshDashboard?.();
      } catch {
        setFeedback({ text: 'Bukti sudah tersimpan. Muat ulang untuk melihat status terbaru.', error: false });
      }
      return true;
    } catch (err) {
      if (err?.code === 'ERR_CANCELED') return;
      setFeedback({ text: extractApiError(err, 'Gagal mengunggah bukti pembayaran.'), error: true });
    } finally {
      uploadAbortRef.current = null;
      setUploading(false);
    }
  }

  const waHref = useMemo(() => {
    if (!checkout || !paymentInfo?.whatsapp_phone) return null;
    const addr = serializeAddressState(address);
    const addrLine = addr.dorm_cluster && addr.room_detail ? `${addr.dorm_cluster}, ${addr.room_detail}` : '';
    const text = [
      'Halo Admin Namirims, saya ingin kirim bukti pembayaran:',
      `Kode pesanan: ${checkout.reference_code || checkout.id}`,
      `Paket: ${checkout.package_name}`,
      `Nominal: ${formatRupiah(checkout.amount_idr)}`,
      `Tanggal mulai: ${startDate || checkout.start_date}`,
      'Menu: Mengikuti jadwal harian dapur',
      addrLine ? `Alamat: ${addrLine}` : '',
      dietaryNotes.trim() ? `Catatan dapur: ${dietaryNotes.trim()}` : '',
      allergens.length ? `Alergi: ${allergens.join(', ')}` : '',
      note.trim() ? `Catatan bayar: ${note.trim()}` : '',
    ].filter(Boolean).join('\n');
    return `https://wa.me/${paymentInfo.whatsapp_phone}?text=${encodeURIComponent(text)}`;
  }, [checkout, paymentInfo, startDate, address, dietaryNotes, allergens, note]);

  const active = checkout.status === 'ACTIVE';
  const cancelled = checkout.status === 'CANCELLED';
  const submitted = checkout.payment_status === 'SUBMITTED';
  const rejected = checkout.payment_status === 'REJECTED';
  const proofPanel = (
    <ProofPanel
      {...{ checkout, paymentInfo, isPreviewMode, proofVersion, note, setNote, addressReady, busy, uploading,
        onGoSchedule, waHref }}
      onSubmit={handleSubmitProof}
      onError={setFeedback}
      cancelControl={(
        <CancelOrder
          order={checkout}
          disabled={busy}
          onCancelOrder={onCancelOrder}
          onSuccess={onBack}
          onError={setFeedback}
        />
      )}
    />
  );
  const heading = active ? 'Pembayaran sudah diverifikasi' : cancelled ? 'Pesanan ini telah dibatalkan'
    : submitted ? 'Menunggu verifikasi admin' : rejected ? 'Perlu unggah ulang bukti' : 'Selesaikan pembayaran';

  return (
    <div className="student">
      <header className="student-header admin-heading">
        <div className="student-heading">
          <p>Checkout{isPreviewMode && ' (Pratinjau)'}</p>
          <h1 ref={headingRef} tabIndex={-1}>{heading}</h1>
        </div>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => onBack()}
          aria-label="Kembali ke Paket" title="Kembali ke Paket">
          <ArrowLeft size={18} /><span>Kembali ke Paket</span>
        </button>
      </header>
      {feedback && (
        <div className="student-feedback flex items-center gap-3 rounded-2xl border text-sm font-bold"
          role={feedback.error ? 'alert' : 'status'}>
          {feedback.error ? <CircleAlert size={20} /> : <CircleCheck size={20} />}
          <span className="flex-1">{feedback.text}</span>
          <button type="button" aria-label="Tutup pesan" onClick={() => setFeedback(null)}><X size={18} /></button>
        </div>
      )}
      {active || cancelled ? (
        <Panel tone={active ? 'ok' : 'default'} bodyPad="md" bodyClassName="student-fields">
          <p>{active
            ? `Langganan ${checkout.package_name} (${checkout.total_meals} porsi) sudah aktif dan jadwal makan telah dibuat.`
            : checkout.reject_reason || 'Kamu dapat memilih paket baru kapan saja dari katalog.'}</p>
          <button type="button" className="btn-primary-blue" onClick={active ? onGoSchedule : () => onBack()}>
            {active ? 'Lihat Jadwal Makan' : 'Pilih Paket Lain'}
          </button>
        </Panel>
      ) : (
        <div className="checkout-layout">
          <div className="checkout-main">
            <OrderSummary {...{ checkout, packages, startDate, todayIso, maxStartIso, busy }}
              onDate={handleStartDateChange} onError={setFeedback} />
            <DeliveryPanel details={details} data={data} busy={busy} />
          </div>
          <div className="checkout-side">
            {!submitted && <PaymentPanel paymentInfo={paymentInfo} />}
            {proofPanel}
          </div>
        </div>
      )}
    </div>
  );
}
