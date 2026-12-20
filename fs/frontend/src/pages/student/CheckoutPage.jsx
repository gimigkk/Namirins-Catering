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
import { DietaryEditor } from '../../components/DietaryEditor.jsx';
import {
  AddressFields,
  isAddressComplete,
  parseAddressState,
  serializeAddressState,
} from '../../components/AddressFields.jsx';
import {
  MenuPreferencePicker,
  resolveMenuTitles,
} from '../../components/MenuPreferencePicker.jsx';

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
  onGoSchedule,
  onSaveProfile,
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

  // Delivery & kitchen details editable directly on Checkout (synced to users profile)
  const [fullName, setFullName] = useState('');
  const [address, setAddress] = useState(() => parseAddressState(studentData.profile));
  const [dietaryNotes, setDietaryNotes] = useState('');
  const [allergens, setAllergens] = useState([]);
  const [menuPreferences, setMenuPreferences] = useState([]);
  const [menuOptions, setMenuOptions] = useState(studentData.menu_options || []);
  const [todayMenu, setTodayMenu] = useState(studentData.today_menu || { morning: '', afternoon: '' });
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsSavedAt, setDetailsSavedAt] = useState('');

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
  const nameInputRef = useRef(null);
  const clusterInputRef = useRef(null);
  const customClusterRef = useRef(null);
  const detailInputRef = useRef(null);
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
          customer_dietary_notes: snap.studentData.profile.dietary_notes || '',
          customer_allergens: snap.studentData.profile.allergens || [],
        });
        setFullName(snap.studentData.profile.full_name || '');
        setAddress(parseAddressState(snap.studentData.profile));
        setDietaryNotes(snap.studentData.profile.dietary_notes || '');
        setAllergens(snap.studentData.profile.allergens || []);
        setMenuPreferences(Array.isArray(found.menu_preferences) ? found.menu_preferences : []);
        setMenuOptions(Array.isArray(snap.studentData.menu_options) ? snap.studentData.menu_options : []);
        setTodayMenu(snap.studentData.today_menu || { morning: '', afternoon: '' });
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
        const loaded = res.data.checkout;
        setCheckout(loaded);
        setPaymentInfo(res.data.payment_info);
        setNote(loaded.customer_note || '');
        setStartDate(loaded.start_date || todayIso);
        setFullName(loaded.customer_name || '');
        setAddress(parseAddressState(loaded));
        setDietaryNotes(loaded.customer_dietary_notes || '');
        setAllergens(Array.isArray(loaded.customer_allergens) ? loaded.customer_allergens : []);
        setMenuPreferences(Array.isArray(loaded.menu_preferences) ? loaded.menu_preferences : []);
        setMenuOptions(Array.isArray(res.data.menu_options) ? res.data.menu_options : []);
        setTodayMenu(res.data.today_menu || { morning: '', afternoon: '' });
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

  function buildProfilePatch() {
    const serialized = serializeAddressState(address);
    return {
      full_name: fullName.trim(),
      dorm_cluster: serialized.dorm_cluster,
      room_detail: serialized.room_detail,
      dietary_notes: dietaryNotes.trim(),
      allergens,
    };
  }

  function validateDetails(patch) {
    if (!patch.full_name) {
      nameInputRef.current?.focus();
      setFeedback({ text: 'Nama lengkap wajib diisi.', error: true });
      return false;
    }
    if (!isAddressComplete(patch)) {
      if (!address.clusterChoice) clusterInputRef.current?.focus();
      else if (address.clusterChoice === '__OTHER__' && !address.customCluster.trim()) customClusterRef.current?.focus();
      else detailInputRef.current?.focus();
      setFeedback({
        text: 'Lengkapi klaster pengantaran dan detail lokasi / alamat lengkap sebelum mengirim bukti bayar.',
        error: true,
      });
      return false;
    }
    return true;
  }

  function hasProfileChanges(patch) {
    if (!checkout) return true;
    const prevAllergens = Array.isArray(checkout.customer_allergens) ? checkout.customer_allergens : [];
    return (
      patch.full_name !== (checkout.customer_name || '')
      || patch.dorm_cluster !== (checkout.dorm_cluster || '')
      || patch.room_detail !== (checkout.room_detail || '')
      || patch.dietary_notes !== (checkout.customer_dietary_notes || '')
      || JSON.stringify(patch.allergens) !== JSON.stringify(prevAllergens)
    );
  }

  function hasMenuPrefChanges() {
    const prev = Array.isArray(checkout?.menu_preferences) ? checkout.menu_preferences : [];
    return JSON.stringify(menuPreferences) !== JSON.stringify(prev);
  }

  async function saveDetailsIfNeeded(patch, { forceFeedback = false } = {}) {
    const profileChanged = hasProfileChanges(patch);
    const menuChanged = hasMenuPrefChanges();
    if (!profileChanged && !menuChanged) {
      if (forceFeedback) setFeedback({ text: 'Detail pengantaran & menu sudah tersimpan.', error: false });
      return true;
    }
    setSavingDetails(true);
    try {
      if (profileChanged) {
        await onSaveProfile?.(patch);
      }
      if (menuChanged) {
        if (isPreviewMode) {
          const updated = {
            ...checkout,
            menu_preferences: menuPreferences,
            menu_preference_labels: resolveMenuTitles(menuPreferences, menuOptions),
          };
          onPreviewUpdate?.(updated);
        } else {
          await api.updateStudentCheckout(checkout.id, {
            menu_preferences: menuPreferences,
          });
        }
      }
      setCheckout((prev) => (prev ? {
        ...prev,
        customer_name: patch.full_name,
        dorm_cluster: patch.dorm_cluster,
        room_detail: patch.room_detail,
        customer_dietary_notes: patch.dietary_notes,
        customer_allergens: patch.allergens,
        menu_preferences: menuPreferences,
        menu_preference_labels: resolveMenuTitles(menuPreferences, menuOptions),
      } : prev));
      setDetailsSavedAt(new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }));
      if (forceFeedback) {
        setFeedback({ text: 'Detail pengantaran, menu & catatan dapur berhasil disimpan.', error: false });
      }
      return true;
    } catch (err) {
      setFeedback({ text: extractApiError(err, 'Gagal menyimpan detail pengantaran.'), error: true });
      return false;
    } finally {
      setSavingDetails(false);
    }
  }

  async function handleSaveDetails() {
    setFeedback(null);
    const patch = buildProfilePatch();
    if (!validateDetails(patch)) return;
    await saveDetailsIfNeeded(patch, { forceFeedback: true });
  }

  async function handleSubmitProof(event) {
    event.preventDefault();
    if (!checkout || !selectedFile || uploading) return;
    setFeedback(null);

    const patch = buildProfilePatch();
    if (!validateDetails(patch)) return;

    setUploading(true);
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const saved = await saveDetailsIfNeeded(patch);
      if (!saved) return;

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
        customer_name: patch.full_name,
        dorm_cluster: patch.dorm_cluster,
        room_detail: patch.room_detail,
        customer_dietary_notes: patch.dietary_notes,
        customer_allergens: patch.allergens,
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

  const selectedMenuTitles = useMemo(
    () => resolveMenuTitles(menuPreferences, menuOptions),
    [menuPreferences, menuOptions],
  );

  const waHref = useMemo(() => {
    if (!checkout || !paymentInfo?.whatsapp_phone) return null;
    const addr = serializeAddressState(address);
    const addrLine = addr.dorm_cluster && addr.room_detail ? `${addr.dorm_cluster} — ${addr.room_detail}` : '';
    const text = [
      'Halo Admin Namirims, saya ingin kirim bukti pembayaran:',
      `Kode pesanan: ${checkout.reference_code || checkout.id}`,
      `Paket: ${checkout.package_name}`,
      `Nominal: ${formatRupiah(checkout.amount_idr)}`,
      `Tanggal mulai: ${startDate || checkout.start_date}`,
      `Opsi menu: ${selectedMenuTitles.length ? selectedMenuTitles.join(', ') : 'Pilihan dapur (bergantian)'}`,
      addrLine ? `Alamat: ${addrLine}` : '',
      dietaryNotes.trim() ? `Catatan dapur: ${dietaryNotes.trim()}` : '',
      allergens.length ? `Alergi: ${allergens.join(', ')}` : '',
      note.trim() ? `Catatan bayar: ${note.trim()}` : '',
    ].filter(Boolean).join('\n');
    return `https://wa.me/${paymentInfo.whatsapp_phone}?text=${encodeURIComponent(text)}`;
  }, [checkout, paymentInfo, startDate, selectedMenuTitles, address, dietaryNotes, allergens, note]);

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
  const addressReady = isAddressComplete(serializeAddressState(address));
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
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_auto_1fr] gap-5 lg:gap-6 items-start">
          {/* Standalone big QRIS panel (third on mobile, sticky left column on desktop) */}
          <div className="order-3 lg:col-start-1 lg:row-start-1 lg:row-span-3 lg:sticky lg:top-6 space-y-3 w-full max-w-[380px] lg:max-w-none mx-auto">
            <a
              href={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
              target="_blank"
              rel="noreferrer"
              className="block bg-white border border-[#e7d9ca] rounded-2xl overflow-hidden shadow-[0_4px_16px_rgba(53,21,19,0.06)]"
              aria-label="Buka QRIS Namirims ukuran penuh"
            >
              <img
                src={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
                alt={`QRIS resmi ${paymentInfo?.merchant_name || 'Namirims'}`}
                className="block w-full h-auto"
              />
            </a>
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs">
              <a
                href={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
                download="QRIS-Namirims.jpg"
                className="inline-flex items-center gap-1.5 font-bold text-[#741422] underline underline-offset-4 hover:text-[#560f19]"
              >
                <Download className="w-3.5 h-3.5" />
                Simpan QRIS
              </a>
              <a
                href={paymentInfo?.qris_image_url || '/qris-namirims.jpg'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#56332a] underline underline-offset-4 hover:text-[#741422]"
              >
                <ExternalLink className="w-3 h-3" />
                Perbesar
              </a>
            </div>
            {paymentInfo?.is_placeholder && (
              <p className="text-xs text-[#7c2d12] border-l-2 border-[#b45309] pl-3 leading-relaxed">
                {paymentInfo.instructions || 'CONTOH QRIS — ganti gambar sebelum dipakai untuk pembayaran asli.'}
              </p>
            )}
          </div>

          {/* Order summary & exact payment amount (first on mobile, top-right on desktop) */}
          <aside className="surface-card overflow-hidden order-1 lg:col-start-2 lg:row-start-1">
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-4">
                <img
                  className="w-20 h-20 object-contain shrink-0 rounded-xl bg-[#490c14] p-1.5"
                  {...photo(packagePhoto(matchedPkg || checkout), '120px')}
                  alt=""
                />
                <div className="min-w-0">
                  <h2 className="text-xl font-extrabold text-[#351513] leading-snug">
                    {checkout.package_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6a483c]">
                    {checkout.total_meals} porsi{sessionsLabel ? `, Sesi ${sessionsLabel}` : ''},{' '}
                    {deliveryDays(checkout.delivery_days ?? [1, 2, 3, 4, 5, 6])}
                  </p>
                </div>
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

                <div className="py-3 flex flex-wrap items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-[#73554a]">Opsi menu</span>
                  <span className="text-xs font-bold text-[#351513] text-right max-w-[240px]">
                    {selectedMenuTitles.length ? selectedMenuTitles.join(', ') : 'Pilihan dapur (bergantian)'}
                  </span>
                </div>

                <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#73554a]">Scan ke merchant</p>
                    <p className="text-xs font-bold text-[#351513] mt-0.5">
                      {paymentInfo?.merchant_name || 'Namirims'}
                      {paymentInfo?.nmid ? <span className="font-mono font-normal text-[#6a483c]"> · {paymentInfo.nmid}</span> : null}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy('amount', checkout.amount_idr)}
                    className="btn-ghost text-xs shrink-0"
                  >
                    {copiedField === 'amount' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedField === 'amount' ? 'Tersalin' : 'Salin nominal'}
                  </button>
                </div>

                <div className="pt-3 flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[#73554a]">Total tagihan</span>
                  <div className="text-right">
                    <p className="text-2xl font-extrabold text-[#741422] tabular-nums leading-tight">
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

              <div className="pt-3 border-t border-[#ebd4b9] flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="text-[#56332a]">
                  Catatan transfer: <span className="font-mono font-bold text-[#351513] whitespace-nowrap">{checkout.reference_code || 'pesanan'}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="inline-flex items-center gap-1.5 font-semibold text-[#73554a] hover:text-[#991b1b] underline underline-offset-4 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Batalkan pesanan
                </button>
              </div>
            </div>
          </aside>

          {/* Delivery, kitchen notes & allergen details directly inside Checkout */}
          <section className="surface-card p-5 sm:p-6 space-y-4 order-2 lg:col-start-2 lg:row-start-2" aria-labelledby="step-delivery">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="step-delivery" className="text-lg font-extrabold text-[#351513]">
                Detail pengantaran & dapur
              </h2>
              {detailsSavedAt && (
                <span className="text-xs font-semibold text-[#0f766e]">Tersimpan {detailsSavedAt}</span>
              )}
            </div>

            <div>
              <label htmlFor="chk-name" className="block text-xs font-bold text-[#56332a] mb-1">
                Nama Lengkap <span className="text-[#741422]">*</span>
              </label>
              <input
                ref={nameInputRef}
                id="chk-name"
                type="text"
                autoComplete="name"
                maxLength={120}
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
            </div>

            <AddressFields
              idPrefix="chk"
              value={address}
              onChange={setAddress}
              required
              clusterRef={clusterInputRef}
              customClusterRef={customClusterRef}
              detailRef={detailInputRef}
            />

            <MenuPreferencePicker
              options={menuOptions}
              todayMenu={todayMenu}
              selectedIds={menuPreferences}
              onChange={setMenuPreferences}
              disabled={uploading}
            />

            <DietaryEditor
              notes={dietaryNotes}
              allergens={allergens}
              onNotes={setDietaryNotes}
              onAllergens={setAllergens}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-[#73554a]">
                Data otomatis disinkronkan ke profil & daftar masak dapur.
              </p>
              <button
                type="button"
                disabled={savingDetails || uploading}
                onClick={handleSaveDetails}
                className="btn-ghost text-xs shrink-0"
              >
                {savingDetails ? 'Menyimpan…' : 'Simpan Detail'}
              </button>
            </div>
          </section>

          {/* Upload proof panel (fourth on mobile, bottom-right on desktop) */}
          <section className="surface-card p-5 sm:p-6 space-y-4 order-4 lg:col-start-2 lg:row-start-3" aria-labelledby="step-proof">
            <h2 id="step-proof" className="text-lg font-extrabold text-[#351513]">
              Kirim bukti pembayaran
            </h2>

              {!addressReady && (
                <p
                  role="alert"
                  className="border-l-2 border-[#741422] pl-3 py-1 text-xs text-[#56332a] leading-relaxed"
                >
                  Lengkapi klaster pengantaran dan detail lokasi / alamat lengkap di atas sebelum mengirim bukti bayar.
                </p>
              )}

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
                      disabled={!selectedFile || !addressReady || compressing || uploading || savingDetails}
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
