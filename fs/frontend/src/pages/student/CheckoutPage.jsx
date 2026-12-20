import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  MessageCircle,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import namirimsLogo from '../../generated/namirims-logo-216.avif';
import { photo } from '../../lib/foodAssets';
import { deliveryDays, packagePhoto } from '../../lib/catalog.js';
import { api, extractApiError } from '../../lib/api.js';
import { compressPaymentProof, formatBytes } from '../../lib/imageCompress.js';
import { todayWibIso } from '../../lib/wib.js';
import { IconArrowLeft, IconCheckCircle } from '../../components/Icons.jsx';
import { Modal } from '../../components/Modal.jsx';

const STATUS_META = {
  UNPAID: { dot: '#b45309', text: 'Menunggu pembayaran', ink: '#7c2d12' },
  SUBMITTED: { dot: '#0f766e', text: 'Bukti terkirim, menunggu verifikasi admin', ink: '#115e59' },
  REJECTED: { dot: '#991b1b', text: 'Perlu unggah ulang bukti', ink: '#7f1d1d' },
  VERIFIED: { dot: '#0f766e', text: 'Terverifikasi', ink: '#115e59' },
};

function addDaysIso(baseIso, days) {
  const date = new Date(`${baseIso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatRupiah(amount) {
  return `Rp${Number(amount || 0).toLocaleString('id-ID')}`;
}

function formatDateId(iso) {
  if (!iso) return '-';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatTimestampId(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB';
}

export function CheckoutPage({
  checkoutId,
  packages,
  studentData,
  isPreviewMode,
  onBack,
  onGoProfile,
  onGoSchedule,
  onPreviewUpdate,
  onPreviewCancel,
  onRefreshDashboard,
}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [checkout, setCheckout] = useState(null);
  const [paymentInfo, setPaymentInfo] = useState(studentData.payment_info || null);
  const [note, setNote] = useState('');
  const [startDate, setStartDate] = useState('');
  const [savingDate, setSavingDate] = useState(false);

  const [selectedFile, setSelectedFile] = useState(null); // { blob, mime, size, previewUrl, name }
  const [previewProofUrl, setPreviewProofUrl] = useState(null);
  const [proofVersion, setProofVersion] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const [feedback, setFeedback] = useState(null);
  const [copiedField, setCopiedField] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const uploadAbortRef = useRef(null);
  const previewSnapshotRef = useRef({ studentData, packages });
  previewSnapshotRef.current = { studentData, packages };
  const todayIso = useMemo(() => todayWibIso(), []);
  const maxStartIso = useMemo(() => addDaysIso(todayIso, 30), [todayIso]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (selectedFile?.previewUrl) URL.revokeObjectURL(selectedFile.previewUrl);
    };
  }, [selectedFile]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setLoadError('');
      if (isPreviewMode) {
        const snap = previewSnapshotRef.current;
        const found = (snap.studentData.pending_subscriptions || []).find((row) => row.id === checkoutId);
        if (!found) {
          setLoadError('Pesanan tidak ditemukan atau sudah dibatalkan.');
          setLoading(false);
          return;
        }
        const pkg = snap.packages.find((p) => p.id === found.package_id);
        setCheckout({
          ...found,
          package_code: pkg?.code || found.package_code,
          sessions_allowed: pkg?.sessions_allowed || found.sessions_allowed || ['morning', 'afternoon'],
          delivery_days: pkg?.delivery_days || found.delivery_days || [1, 2, 3, 4, 5, 6],
          customer_name: snap.studentData.profile.full_name,
          dorm_cluster: snap.studentData.profile.dorm_cluster,
          room_detail: snap.studentData.profile.room_detail,
        });
        setPaymentInfo(snap.studentData.payment_info || {
          merchant_name: 'Namirims',
          nmid: 'ID1025382308589',
          qris_image_url: '/qris-namirims.jpg',
          is_placeholder: false,
          instructions: 'Scan QRIS resmi Namirims (A01) lalu bayar sesuai nominal tagihan.',
          whatsapp_phone: null,
        });
        setNote(found.customer_note || '');
        setStartDate(found.start_date || todayIso);
        if (found.preview_proof_url) setPreviewProofUrl(found.preview_proof_url);
        setLoading(false);
        return;
      }

      try {
        const res = await api.getStudentCheckout(checkoutId, controller.signal);
        if (!active) return;
        setCheckout(res.data.checkout);
        setPaymentInfo(res.data.payment_info);
        setNote(res.data.checkout.customer_note || '');
        setStartDate(res.data.checkout.start_date || todayIso);
      } catch (err) {
        if (!active || err?.code === 'ERR_CANCELED') return;
        setLoadError(extractApiError(err, 'Detail pesanan gagal dimuat.'));
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [checkoutId, isPreviewMode, todayIso]);

  useEffect(() => {
    if (!feedback) return undefined;
    const timer = window.setTimeout(() => setFeedback(null), feedback.error ? 8000 : 4000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const matchedPkg = useMemo(() => {
    if (!checkout) return null;
    return (
      packages.find((p) => p.id === checkout.package_id)
      || (checkout.package_code ? { code: checkout.package_code, name: checkout.package_name, sessions_allowed: checkout.sessions_allowed } : null)
    );
  }, [checkout, packages]);

  async function handleCopy(label, value) {
    try {
      await navigator.clipboard.writeText(String(value));
      setCopiedField(label);
      window.setTimeout(() => setCopiedField(''), 1800);
    } catch {
      setFeedback({ text: 'Tidak dapat menyalin otomatis. Salin teks secara manual.', error: true });
    }
  }

  async function handleFileSelect(file) {
    if (!file) return;
    setFeedback(null);
    setCompressing(true);
    try {
      const compressed = await compressPaymentProof(file);
      const previewUrl = URL.createObjectURL(compressed.blob);
      setSelectedFile({
        ...compressed,
        name: file.name,
        previewUrl,
      });
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : 'Gagal membaca foto bukti.', error: true });
    } finally {
      setCompressing(false);
    }
  }

  async function handleStartDateChange(nextDate) {
    if (!checkout || !nextDate || nextDate === startDate) return;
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
      setCheckout(res.data.checkout);
      setFeedback({ text: 'Tanggal mulai diperbarui.', error: false });
    } catch (err) {
      setStartDate(checkout.start_date);
      setFeedback({ text: extractApiError(err, 'Gagal mengubah tanggal mulai.'), error: true });
    } finally {
      setSavingDate(false);
    }
  }

  async function handleSubmitProof(event) {
    event.preventDefault();
    if (!checkout || !selectedFile || uploading) return;
    setUploading(true);
    setFeedback(null);
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const trimmedNote = note.trim();
      if (isPreviewMode) {
        const updated = {
          ...checkout,
          customer_note: trimmedNote,
          payment_status: 'SUBMITTED',
          has_proof: true,
          proof_size: selectedFile.size,
          proof_mime: selectedFile.mime,
          proof_uploaded_at: new Date().toISOString(),
          reject_reason: null,
          preview_proof_url: selectedFile.previewUrl,
        };
        setCheckout(updated);
        setPreviewProofUrl(selectedFile.previewUrl);
        setReplacing(false);
        onPreviewUpdate?.(updated);
        setFeedback({ text: 'Bukti pembayaran tersimpan (simulasi pratinjau).', error: false });
        return;
      }

      if (trimmedNote !== (checkout.customer_note || '')) {
        await api.updateStudentCheckout(checkout.id, {
          customer_note: trimmedNote,
          payment_method: 'QRIS',
        });
      }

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
        customer_note: trimmedNote,
      }));
      setProofVersion((v) => v + 1);
      setSelectedFile(null);
      setReplacing(false);
      await onRefreshDashboard?.();
      setFeedback({ text: 'Bukti pembayaran berhasil dikirim. Admin akan segera memverifikasi.', error: false });
    } catch (err) {
      if (err?.code === 'ERR_CANCELED') return;
      setFeedback({ text: extractApiError(err, 'Gagal mengunggah bukti pembayaran.'), error: true });
    } finally {
      uploadAbortRef.current = null;
      setUploading(false);
    }
  }

  async function handleCancelOrder() {
    if (!checkout || cancelling) return;
    setCancelling(true);
    try {
      if (isPreviewMode) {
        onPreviewCancel?.(checkout.id);
      } else {
        await api.cancelStudentSubscription(checkout.id);
        await onRefreshDashboard?.();
      }
      setCancelOpen(false);
      onBack?.('Pesanan berhasil dibatalkan.');
    } catch (err) {
      setCancelOpen(false);
      setFeedback({ text: extractApiError(err, 'Gagal membatalkan pesanan.'), error: true });
    } finally {
      setCancelling(false);
    }
  }

  const waHref = useMemo(() => {
    if (!checkout || !paymentInfo?.whatsapp_phone) return null;
    const text = [
      'Halo Admin Namirims, saya ingin kirim bukti pembayaran:',
      `Kode pesanan: ${checkout.reference_code || checkout.id}`,
      `Paket: ${checkout.package_name}`,
      `Nominal: ${formatRupiah(checkout.amount_idr)}`,
      `Tanggal mulai: ${startDate || checkout.start_date}`,
      note.trim() ? `Catatan: ${note.trim()}` : '',
    ].filter(Boolean).join('\n');
    return `https://wa.me/${paymentInfo.whatsapp_phone}?text=${encodeURIComponent(text)}`;
  }, [checkout, paymentInfo, startDate, note]);

  if (loading) {
    return (
      <div className="student space-y-5">
        <button type="button" onClick={() => onBack?.()} className="btn-ghost text-xs">
          <IconArrowLeft className="w-4 h-4" />
          Kembali ke Paket
        </button>
        <div className="surface-card p-6 text-sm text-[#6a483c]" role="status">
          Memuat detail pembayaran…
        </div>
      </div>
    );
  }

  if (loadError || !checkout) {
    return (
      <div className="student space-y-5">
        <button type="button" onClick={() => onBack?.()} className="btn-ghost text-xs">
          <IconArrowLeft className="w-4 h-4" />
          Kembali ke Paket
        </button>
        <div className="surface-card p-6 space-y-3" role="alert">
          <h1 className="text-xl font-extrabold text-[#351513]">Checkout tidak dapat dibuka</h1>
          <p className="text-sm text-[#6a483c]">{loadError || 'Pesanan tidak ditemukan.'}</p>
          <button type="button" onClick={() => onBack?.()} className="btn-primary-blue text-sm">
            Pilih Paket Lain
          </button>
        </div>
      </div>
    );
  }

  const isPending = checkout.status === 'PENDING_PAYMENT';
  const isActive = checkout.status === 'ACTIVE';
  const isCancelled = checkout.status === 'CANCELLED';
  const statusInfo = isActive
    ? { dot: '#0f766e', text: 'Pembayaran terverifikasi — jadwal makan aktif', ink: '#115e59' }
    : isCancelled
      ? { dot: '#6b7280', text: 'Pesanan dibatalkan', ink: '#4b5563' }
      : STATUS_META[checkout.payment_status] || STATUS_META.UNPAID;

  const showSavedProof = isPending && checkout.payment_status === 'SUBMITTED' && checkout.has_proof && !replacing;
  const savedProofSrc = isPreviewMode
    ? previewProofUrl
    : `/api/v1/student/subscriptions/${checkout.id}/proof?v=${proofVersion}`;
  const canEditStartDate = isPending && (checkout.payment_status === 'UNPAID' || checkout.payment_status === 'REJECTED');
  const sessionsLabel = (checkout.sessions_allowed || [])
    .map((s) => (s === 'morning' ? 'Pagi' : 'Sore'))
    .join(' & ');
  const perMeal = checkout.total_meals > 0 ? Math.round(Number(checkout.amount_idr) / checkout.total_meals) : 0;

  return (
    <div className="student space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-3">
          <img
            src={namirimsLogo}
            alt="Logo Namirims Catering"
            width={40}
            height={40}
            className="w-10 h-10 object-contain shrink-0 select-none"
          />
          <div>
            <p className="text-xs font-semibold text-[#73554a]">
              Checkout{isPreviewMode ? ' (Pratinjau)' : ''}
            </p>
            <h1 className="text-2xl font-extrabold text-[#351513] leading-tight">
              Selesaikan pembayaran
            </h1>
          </div>
        </div>
        <button type="button" onClick={() => onBack?.()} className="btn-ghost text-xs">
          <IconArrowLeft className="w-4 h-4" />
          Kembali ke Paket
        </button>
      </header>

      {/* Order identifier & calm status line */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e7d9ca] pb-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-xs font-semibold text-[#73554a]">Kode pesanan</span>
          <span className="font-mono text-sm font-bold text-[#351513] tabular-nums">
            {checkout.reference_code || 'Menunggu kode'}
          </span>
          {checkout.reference_code && (
            <button
              type="button"
              onClick={() => handleCopy('ref', checkout.reference_code)}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#741422] underline underline-offset-4 hover:text-[#560f19]"
            >
              {copiedField === 'ref' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedField === 'ref' ? 'Tersalin' : 'Salin'}
            </button>
          )}
        </div>
        <p className="inline-flex items-center gap-2 text-xs font-bold" style={{ color: statusInfo.ink }}>
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: statusInfo.dot }}
            aria-hidden="true"
          />
          {statusInfo.text}
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.error ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
            feedback.error
              ? 'bg-[#fff1ea] border-[#c8796e] text-[#801729]'
              : 'bg-[#eff9ef] border-[#8cb69d] text-[#174e39]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {isActive ? (
        <section className="surface-card p-6 space-y-4">
          <h2 className="text-xl font-extrabold text-[#351513]">Pembayaran sudah diverifikasi</h2>
          <p className="text-sm text-[#56332a] leading-relaxed">
            Langganan <strong>{checkout.package_name}</strong> ({checkout.total_meals} porsi) sudah aktif dan jadwal makan telah dibuat.
          </p>
          <button type="button" onClick={onGoSchedule} className="btn-primary-blue text-sm">
            <IconCheckCircle className="w-4 h-4" />
            Lihat Jadwal Makan
          </button>
        </section>
      ) : isCancelled ? (
        <section className="surface-card p-6 space-y-4">
          <h2 className="text-xl font-extrabold text-[#351513]">Pesanan ini telah dibatalkan</h2>
          <p className="text-sm text-[#56332a]">
            {checkout.reject_reason || 'Kamu dapat memilih paket baru kapan saja dari katalog.'}
          </p>
          <button type="button" onClick={() => onBack?.()} className="btn-primary-blue text-sm">
            Pilih Paket Lain
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[7fr_5fr] gap-6 items-start">
          {/* Order summary first on mobile, sticky right column on desktop */}
          <aside className="surface-card overflow-hidden order-1 lg:order-2 lg:sticky lg:top-6">
            <div className="package-photo-frame">
              <img
                className="package-photo checkout-photo"
                {...photo(packagePhoto(matchedPkg || checkout), '(max-width: 1023px) 92vw, 360px')}
                alt=""
              />
            </div>
            <div className="p-5 space-y-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#351513] leading-snug">
                  {checkout.package_name}
                </h2>
                <p className="mt-1 text-xs text-[#6a483c]">
                  {checkout.total_meals} porsi{sessionsLabel ? `, Sesi ${sessionsLabel}` : ''},{' '}
                  {deliveryDays(checkout.delivery_days ?? [1, 2, 3, 4, 5, 6])}
                </p>
              </div>

              <div className="divide-y divide-[#ebd4b9] border-t border-[#ebd4b9] text-sm">
                <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="checkout-start-date" className="text-xs font-semibold text-[#73554a]">
                    Tanggal mulai
                  </label>
                  {canEditStartDate ? (
                    <input
                      id="checkout-start-date"
                      type="date"
                      min={todayIso}
                      max={maxStartIso}
                      value={startDate}
                      disabled={savingDate}
                      onChange={(e) => handleStartDateChange(e.target.value)}
                      className="min-h-[38px] px-2.5 rounded-lg border border-[#d7b99e] text-xs font-semibold text-[#351513] tabular-nums"
                    />
                  ) : (
                    <span className="text-xs font-bold text-[#351513] tabular-nums">
                      {formatDateId(checkout.start_date)}
                    </span>
                  )}
                </div>

                <div className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#73554a]">Alamat antar</span>
                    <button
                      type="button"
                      onClick={onGoProfile}
                      className="text-xs font-bold text-[#741422] underline underline-offset-4 hover:text-[#560f19]"
                    >
                      Ubah di Profil
                    </button>
                  </div>
                  <p className="text-xs font-bold text-[#351513]">
                    {checkout.dorm_cluster && checkout.dorm_cluster !== 'UNASSIGNED'
                      ? checkout.dorm_cluster
                      : 'Klaster belum diisi'}
                    {checkout.room_detail ? ` · ${checkout.room_detail}` : ''}
                  </p>
                </div>

                <div className="pt-3 flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[#73554a]">Total tagihan</span>
                  <div className="text-right">
                    <p className="text-xl font-extrabold text-[#741422] tabular-nums">
                      {formatRupiah(checkout.amount_idr)}
                    </p>
                    {perMeal > 0 && (
                      <p className="text-[11px] text-[#6a483c] tabular-nums whitespace-nowrap">
                        ({formatRupiah(perMeal)}/porsi)
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#ebd4b9]">
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#73554a] hover:text-[#991b1b] underline underline-offset-4"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Batalkan pesanan
                </button>
              </div>
            </div>
          </aside>

          {/* Two clear steps on the left */}
          <div className="space-y-5 order-2 lg:order-1">
            {/* Step 1: QRIS */}
            <section className="surface-card p-5 sm:p-6 space-y-4" aria-labelledby="step-qris">
              <div className="flex items-baseline gap-2.5">
                <span className="text-xs font-extrabold text-[#741422] tabular-nums shrink-0 whitespace-nowrap">01</span>
                <h2 id="step-qris" className="text-lg font-extrabold text-[#351513]">
                  Scan QRIS & bayar sesuai nominal
                </h2>
              </div>

              <div className="flex flex-col sm:flex-row gap-5 items-center sm:items-start">
                <div className="shrink-0 space-y-2 text-center w-full max-w-[240px] sm:w-56">
                  <a
                    href={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
                    target="_blank"
                    rel="noreferrer"
                    className="block bg-white border border-[#e7d9ca] rounded-2xl p-2 overflow-hidden"
                    aria-label="Buka gambar QRIS ukuran penuh"
                  >
                    <img
                      src={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
                      alt={`QRIS ${paymentInfo?.merchant_name || 'Namirims'}`}
                      className="w-full h-auto rounded-lg"
                    />
                  </a>
                  <div className="flex items-center justify-center gap-4">
                    <a
                      href={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
                      download="QRIS-Namirims.jpg"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#741422] underline underline-offset-4 hover:text-[#560f19]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Simpan QRIS
                    </a>
                    <a
                      href={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#56332a] underline underline-offset-4 hover:text-[#741422]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Perbesar
                    </a>
                  </div>
                </div>

                <div className="flex-1 min-w-0 space-y-3 w-full">
                  <div className="border-b border-[#ebd4b9] pb-3">
                    <p className="text-xs text-[#73554a]">Merchant</p>
                    <p className="text-sm font-extrabold text-[#351513]">
                      {paymentInfo?.merchant_name || 'Namirims'}
                    </p>
                    {paymentInfo?.nmid && (
                      <p className="text-xs text-[#6a483c] font-mono mt-0.5">NMID: {paymentInfo.nmid}</p>
                    )}
                  </div>

                  <div className="border-b border-[#ebd4b9] pb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs text-[#73554a]">Nominal persis</p>
                      <p className="text-2xl font-extrabold text-[#741422] tabular-nums leading-tight">
                        {formatRupiah(checkout.amount_idr)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('amount', checkout.amount_idr)}
                      className="btn-ghost text-xs"
                    >
                      {copiedField === 'amount' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedField === 'amount' ? 'Tersalin' : 'Salin nominal'}
                    </button>
                  </div>

                  <p className="text-xs text-[#56332a] leading-relaxed">
                    Gunakan nominal persis sesuai tagihan. Jika aplikasi bank meminta catatan transfer, cantumkan kode{' '}
                    <span className="font-mono font-bold text-[#351513] whitespace-nowrap">{checkout.reference_code || 'pesanan'}</span>.
                  </p>
                  {paymentInfo?.is_placeholder && (
                    <p className="text-xs text-[#7c2d12] border-l-2 border-[#b45309] pl-3 leading-relaxed">
                      {paymentInfo.instructions || 'CONTOH QRIS — ganti gambar sebelum dipakai untuk pembayaran asli.'}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Step 2: Upload proof */}
            <section className="surface-card p-5 sm:p-6 space-y-4" aria-labelledby="step-proof">
              <div className="flex items-baseline gap-2.5">
                <span className="text-xs font-extrabold text-[#741422] tabular-nums shrink-0 whitespace-nowrap">02</span>
                <h2 id="step-proof" className="text-lg font-extrabold text-[#351513]">
                  Kirim bukti pembayaran
                </h2>
              </div>

              {checkout.payment_status === 'REJECTED' && checkout.reject_reason && (
                <div
                  role="alert"
                  className="border-l-2 border-[#991b1b] pl-3 py-1 text-xs text-[#7f1d1d] leading-relaxed"
                >
                  <p className="font-bold">Catatan admin dapur</p>
                  <p>{checkout.reject_reason}</p>
                </div>
              )}

              {showSavedProof ? (
                <div className="space-y-4">
                  <div className="border-y border-[#ebd4b9] py-4 flex flex-col sm:flex-row gap-4 items-start">
                    {savedProofSrc && (
                      <a
                        href={savedProofSrc}
                        target="_blank"
                        rel="noreferrer"
                        className="block shrink-0 rounded-xl overflow-hidden border border-[#e7d9ca] bg-white"
                      >
                        <img
                          src={savedProofSrc}
                          alt="Bukti pembayaran yang diunggah"
                          className="w-32 h-32 object-cover"
                        />
                      </a>
                    )}
                    <div className="space-y-1.5 min-w-0 text-sm">
                      <p className="font-extrabold text-[#115e59] inline-flex items-center gap-1.5">
                        <IconCheckCircle className="w-4 h-4" />
                        Bukti pembayaran diterima
                      </p>
                      {checkout.proof_uploaded_at && (
                        <p className="text-xs text-[#6a483c]">
                          Diunggah {formatTimestampId(checkout.proof_uploaded_at)}
                          {checkout.proof_size ? ` · ${formatBytes(checkout.proof_size)}` : ''}
                        </p>
                      )}
                      {checkout.customer_note && (
                        <p className="text-xs text-[#56332a]">Catatan: {checkout.customer_note}</p>
                      )}
                      <p className="text-xs text-[#56332a] leading-relaxed pt-1">
                        Admin dapur akan memeriksa pembayaranmu dan mengaktifkan jadwal makan secara otomatis setelah disetujui.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={onGoSchedule} className="btn-primary-blue text-sm">
                      Lihat Jadwal
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplacing(true)}
                      className="btn-ghost text-sm"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Ganti Bukti
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitProof} className="space-y-4">
                  <label
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      handleFileSelect(e.dataTransfer.files?.[0]);
                    }}
                    className={`block rounded-2xl border border-dashed p-5 text-center cursor-pointer transition-colors ${
                      dragActive
                        ? 'border-[#741422] bg-[#faecdc]'
                        : 'border-[#d7b99e] bg-[#fffdf8] hover:border-[#741422]'
                    }`}
                  >
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      disabled={compressing || uploading}
                      onChange={(e) => {
                        handleFileSelect(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    {selectedFile ? (
                      <div className="flex flex-col sm:flex-row items-center gap-4 text-left">
                        <img
                          src={selectedFile.previewUrl}
                          alt="Pratinjau bukti pembayaran"
                          className="w-24 h-24 rounded-xl object-cover border border-[#e7d9ca] shrink-0 bg-white"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-bold text-[#351513] truncate">{selectedFile.name}</p>
                          <p className="text-xs text-[#6a483c] tabular-nums">
                            Siap dikirim · {formatBytes(selectedFile.size)}
                          </p>
                          <p className="text-xs font-bold text-[#741422] underline underline-offset-4">
                            Ganti foto
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5 py-2">
                        <ImagePlus className="w-7 h-7 mx-auto text-[#741422]" aria-hidden="true" />
                        <p className="text-sm font-bold text-[#351513]">
                          {compressing ? 'Memproses gambar…' : 'Pilih foto atau screenshot bukti bayar'}
                        </p>
                        <p className="text-xs text-[#6a483c]">
                          JPG, PNG, atau WebP · otomatis dikompres (maks 3 MB)
                        </p>
                      </div>
                    )}
                  </label>

                  <div>
                    <label htmlFor="checkout-note" className="block text-xs font-bold text-[#56332a] mb-1">
                      Catatan untuk admin (opsional)
                    </label>
                    <input
                      id="checkout-note"
                      type="text"
                      maxLength={300}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Contoh: A.n. Budi, bayar via GoPay"
                      className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={!selectedFile || compressing || uploading}
                      className="btn-primary-blue text-sm"
                    >
                      <Upload className="w-4 h-4" />
                      {uploading ? 'Mengunggah…' : 'Kirim Bukti Pembayaran'}
                    </button>
                    {replacing && (
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => {
                          setSelectedFile(null);
                          setReplacing(false);
                        }}
                        className="btn-ghost text-sm"
                      >
                        Batal ganti
                      </button>
                    )}
                  </div>
                </form>
              )}

              {waHref && (
                <div className="pt-3 border-t border-[#ebd4b9]">
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-start gap-1.5 text-xs font-semibold text-[#56332a] hover:text-[#741422] underline underline-offset-4 leading-relaxed"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      Kesulitan unggah? Kirim bukti via WhatsApp admin{' '}
                      <ExternalLink className="w-3 h-3 inline align-[-1px]" />
                    </span>
                  </a>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      <Modal
        open={cancelOpen}
        onClose={() => { if (!cancelling) setCancelOpen(false); }}
        title="Batalkan pesanan ini?"
        subtitle="Pesanan akan ditutup dan kamu dapat memilih paket lain kapan saja."
      >
        <div className="student-confirm space-y-4">
          <p className="text-sm text-[#56332a]">
            Pesanan <strong>{checkout.package_name}</strong> ({checkout.reference_code || 'menunggu kode'}) belum memiliki jadwal makan aktif.
          </p>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              className="btn-ghost text-sm"
              disabled={cancelling}
              onClick={() => setCancelOpen(false)}
            >
              Kembali
            </button>
            <button
              type="button"
              className="btn-primary-blue text-sm"
              disabled={cancelling}
              onClick={handleCancelOrder}
            >
              {cancelling ? 'Membatalkan…' : 'Ya, Batalkan Pesanan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
