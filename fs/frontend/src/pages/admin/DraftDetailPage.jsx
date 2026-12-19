import React, { useEffect, useMemo, useState } from 'react';
import reviewIllustration from '../../assets/illustrations/review-call.png';
import urgentIllustration from '../../assets/illustrations/urgent-chess.png';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import {
  IconArrowLeft,
  IconCheckCircle,
  IconClose,
  IconDoubleCheck,
  IconMinus,
  IconPlus,
  IconWhatsApp,
} from '../../components/Icons.jsx';
import { CANONICAL_ALLERGENS } from '../../data/previewData.js';
import {
  PREVIEW_TODAY_ISO,
  getCutoffStatus,
  isSlotPastCutoff,
  nextWeekdayIso,
  todayWibIso,
} from '../../lib/wib.js';

const NORMAL_ACTION_OPTIONS = [
  { value: 'APPLY_SKIP', label: 'Cuti Makan (Skip)' },
  { value: 'CANCEL_SKIP', label: 'Batalkan Skip' },
  { value: 'UPDATE_DIETARY', label: 'Ubah Pantangan Alergi' },
  { value: 'RENEW_PACKAGE', label: 'Perpanjang Paket' },
  { value: 'QUERY_ONLY', label: 'Pertanyaan Saja (Tanpa Mutasi)' },
];

const URGENT_ACTION_OPTIONS = [
  { value: 'COMPENSATE_QUOTA', label: 'Kompensasi Kuota' },
  { value: 'CANCEL_PORTION_ONLY', label: 'Batalkan Porsi Tanpa Kompensasi' },
  { value: 'LOG_ESCALATION_ONLY', label: 'Catat Eskalasi Saja' },
];

function getHeaderPrefix(action) {
  if (action === 'ESCALATE_OWNER') return 'Kasus Darurat';
  if (action === 'APPLY_SKIP') return 'Skip makan';
  if (action === 'CANCEL_SKIP') return 'Batal skip';
  if (action === 'UPDATE_DIETARY') return 'Alergi';
  if (action === 'RENEW_PACKAGE') return 'Perpanjang';
  if (action === 'CUTOFF_REJECTED') return 'Lewat batas';
  return 'Tinjau pesan';
}

function expandSlotsToPayload(slotRows) {
  const expanded = [];
  slotRows.forEach((row) => {
    if (!row.date) return;
    if (row.session === 'both') {
      expanded.push({ date: row.date, session: 'morning' });
      expanded.push({ date: row.date, session: 'afternoon' });
    } else {
      expanded.push({ date: row.date, session: row.session });
    }
  });
  return expanded;
}

export function DraftDetailPage({
  draft,
  customer,
  packages,
  todayStats,
  isPreviewMode,
  onBack,
  onApprove,
  onReject,
  onLinkCustomer,
}) {
  const isUrgent = draft.ai_action === 'ESCALATE_OWNER';
  const isDegraded = draft.status === 'PROCESSING_DEGRADED';
  const referenceToday = isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso();

  const [selectedAction, setSelectedAction] = useState(
    isUrgent
      ? 'COMPENSATE_QUOTA'
      : NORMAL_ACTION_OPTIONS.some((o) => o.value === draft.ai_action)
        ? draft.ai_action
        : '',
  );

  const [slotRows, setSlotRows] = useState(() => {
    if (draft.target_slots?.length > 0) {
      return draft.target_slots.map((s, idx) => ({
        id: `slot-${idx}`,
        date: s.date,
        session: s.session,
      }));
    }
    return [{ id: 'slot-0', date: referenceToday, session: 'morning' }];
  });

  const [compensationQuota, setCompensationQuota] = useState(draft.compensation_quota ?? 2);
  const [dietaryNotes, setDietaryNotes] = useState(
    draft.dietary_notes ?? customer?.dietary_notes ?? '',
  );
  const [allergens, setAllergens] = useState(
    draft.allergens?.length ? draft.allergens : customer?.allergens ?? [],
  );
  const [packageId, setPackageId] = useState(
    draft.package_id || packages[0]?.id || '',
  );
  const [note, setNote] = useState(draft.note || '');
  const [sendReceipt, setSendReceipt] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false);
  const [linkPhone, setLinkPhone] = useState(
    String(draft.chat_key || '').includes('@lid') ? '' : draft.chat_key || '',
  );
  const [linkName, setLinkName] = useState('');

  // Keep version-synced fields updated on 409 reload without unmounting or wiping errorMsg
  useEffect(() => {
    if (draft.note) setNote(draft.note);
  }, [draft.version, draft.note]);

  const displayName = customer?.full_name || draft.chat_key;
  const firstName = displayName.split(' ')[0];
  const currentQuota = customer?.remaining_quota ?? 0;

  const cutoffStatus = useMemo(() => getCutoffStatus(), []);

  const pastCutoffSlots = useMemo(() => {
    if (selectedAction !== 'APPLY_SKIP' && selectedAction !== 'CANCEL_SKIP') return [];
    const now = new Date();
    return slotRows.filter((row) =>
      isSlotPastCutoff(row.date, row.session, now, isPreviewMode ? PREVIEW_TODAY_ISO : null),
    );
  }, [selectedAction, slotRows, isPreviewMode]);

  const allAllergenOptions = useMemo(() => {
    const extra = (allergens || []).filter((a) => !CANONICAL_ALLERGENS.includes(a));
    return [...CANONICAL_ALLERGENS, ...extra];
  }, [allergens]);

  // Live impact preview matching ADR-09 Meal Conservation + dynamic date/session
  const impact = useMemo(() => {
    if (isUrgent) {
      const cancelsMeal = selectedAction !== 'LOG_ESCALATION_ONLY';
      const addedQuota = selectedAction === 'COMPENSATE_QUOTA' ? compensationQuota : 0;
      const urgentSlot = draft.target_slots?.[0];
      const urgentIsAfternoon = urgentSlot?.session === 'afternoon';
      const urgentIsToday = !urgentSlot?.date || urgentSlot.date === referenceToday;
      const beforeCount = urgentIsAfternoon ? todayStats.afternoon : todayStats.morning;
      return {
        manifestLabel: urgentIsToday
          ? `Manifes ${urgentIsAfternoon ? 'Sore' : 'Pagi'} Hari Ini`
          : `Manifes ${urgentSlot?.date || ''}`,
        manifestBefore: beforeCount,
        manifestAfter: cancelsMeal && urgentIsToday ? Math.max(0, beforeCount - 1) : beforeCount,
        manifestDelta: cancelsMeal && urgentIsToday ? -1 : 0,
        morningDelta: cancelsMeal && urgentIsToday && !urgentIsAfternoon ? -1 : 0,
        afternoonDelta: cancelsMeal && urgentIsToday && urgentIsAfternoon ? -1 : 0,
        quotaLabel: `Kompensasi Kuota ${firstName}`,
        quotaBefore: currentQuota,
        quotaAfter: currentQuota + addedQuota,
        quotaDelta: addedQuota,
        disclaimer: cancelsMeal
          ? `Persetujuan akan membatalkan manifes dapur${addedQuota > 0 ? `, menambah ${addedQuota} kuota,` : ''} dan mengirim konfirmasi WhatsApp ke ${firstName}.`
          : `Persetujuan akan mencatat eskalasi dan mengirim konfirmasi WhatsApp ke ${firstName}.`,
      };
    }

    const expanded = expandSlotsToPayload(slotRows);
    const todayMorningCount = expanded.filter(
      (s) => s.date === referenceToday && s.session === 'morning',
    ).length;
    const todayAfternoonCount = expanded.filter(
      (s) => s.date === referenceToday && s.session === 'afternoon',
    ).length;
    const totalSlots = expanded.length;

    if (selectedAction === 'APPLY_SKIP' || selectedAction === 'CANCEL_SKIP') {
      const sign = selectedAction === 'APPLY_SKIP' ? -1 : 1;
      const morningDelta = sign * todayMorningCount;
      const afternoonDelta = sign * todayAfternoonCount;
      let manifestLabel = 'Jadwal Tanggal Lain';
      let manifestBefore = null;
      let manifestAfter = null;
      let manifestDelta = 0;
      let manifestText = `${totalSlots} slot dijadwalkan ulang`;

      if (todayMorningCount > 0 && todayAfternoonCount === 0) {
        manifestLabel = 'Manifes Pagi Hari Ini';
        manifestBefore = todayStats.morning;
        manifestAfter = Math.max(0, todayStats.morning + morningDelta);
        manifestDelta = morningDelta;
        manifestText = null;
      } else if (todayAfternoonCount > 0 && todayMorningCount === 0) {
        manifestLabel = 'Manifes Sore Hari Ini';
        manifestBefore = todayStats.afternoon;
        manifestAfter = Math.max(0, todayStats.afternoon + afternoonDelta);
        manifestDelta = afternoonDelta;
        manifestText = null;
      } else if (todayMorningCount > 0 && todayAfternoonCount > 0) {
        manifestLabel = 'Manifes Hari Ini (Pagi & Sore)';
        manifestBefore = todayStats.morning + todayStats.afternoon;
        manifestAfter = Math.max(0, manifestBefore + morningDelta + afternoonDelta);
        manifestDelta = morningDelta + afternoonDelta;
        manifestText = null;
      }

      return {
        manifestLabel,
        manifestBefore,
        manifestAfter,
        manifestDelta,
        manifestText,
        morningDelta,
        afternoonDelta,
        quotaLabel: `Sisa Kuota ${firstName}`,
        quotaBefore: currentQuota,
        quotaAfter: currentQuota,
        quotaDelta: 0,
        quotaText: `${currentQuota} porsi (tetap — ${totalSlots} slot ${selectedAction === 'APPLY_SKIP' ? 'digeser ke akhir' : 'dikembalikan'})`,
        disclaimer:
          selectedAction === 'APPLY_SKIP'
            ? `ADR-09: Skip menggeser +${totalSlots} slot pengganti ke akhir paket (total kuota ${firstName} tetap ${currentQuota} porsi).`
            : `ADR-09: Batal skip mengembalikan jadwal & menghapus ${totalSlots} slot terakhir (total kuota tetap ${currentQuota} porsi).`,
      };
    }

    if (selectedAction === 'RENEW_PACKAGE') {
      const pkg = packages.find((p) => p.id === packageId);
      const addMeals = pkg?.meals_included ?? 10;
      return {
        manifestLabel: 'Paket Dipilih',
        manifestText: pkg?.name || 'Paket Harian',
        quotaLabel: `Sisa Kuota ${firstName}`,
        quotaBefore: currentQuota,
        quotaAfter: currentQuota + addMeals,
        quotaDelta: addMeals,
        disclaimer: `Persetujuan akan mengaktifkan langganan baru (+${addMeals} porsi) dan mengirim konfirmasi WhatsApp ke ${firstName}.`,
      };
    }

    if (selectedAction === 'UPDATE_DIETARY') {
      return {
        manifestLabel: 'Pantangan Alergi',
        manifestText: allergens.length ? allergens.join(', ') : 'Tidak ada alergi',
        quotaLabel: `Sisa Kuota ${firstName}`,
        quotaBefore: currentQuota,
        quotaAfter: currentQuota,
        quotaDelta: 0,
        disclaimer: `Persetujuan akan memperbarui catatan alergi dapur dan mengirim konfirmasi WhatsApp ke ${firstName}.`,
      };
    }

    if (selectedAction === 'QUERY_ONLY') {
      return {
        manifestLabel: 'Manifes Dapur',
        manifestText: 'Tidak berubah',
        quotaLabel: `Sisa Kuota ${firstName}`,
        quotaBefore: currentQuota,
        quotaAfter: currentQuota,
        quotaDelta: 0,
        disclaimer: `Draf ditandai selesai tanpa mengubah porsi atau kuota ${firstName}.`,
      };
    }

    return {
      manifestLabel: 'Manifes Dapur',
      manifestText: 'Pilih tindakan di atas terlebih dahulu',
      quotaLabel: `Sisa Kuota ${firstName}`,
      quotaBefore: currentQuota,
      quotaAfter: currentQuota,
      quotaDelta: 0,
      disclaimer: 'Pilih tindakan manual pada formulir sebelum menyetujui atau tolak untuk mengarsipkan.',
    };
  }, [
    isUrgent,
    selectedAction,
    compensationQuota,
    slotRows,
    todayStats.morning,
    todayStats.afternoon,
    referenceToday,
    draft.target_slots,
    currentQuota,
    firstName,
    packages,
    packageId,
    allergens,
  ]);

  function updateSlot(id, patch) {
    setSlotRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function removeSlot(id) {
    setSlotRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev));
  }

  function addSlot() {
    setSlotRows((prev) => {
      const lastDate = prev[prev.length - 1]?.date || referenceToday;
      return [
        ...prev,
        { id: `slot-${Date.now()}`, date: nextWeekdayIso(lastDate), session: 'morning' },
      ];
    });
  }

  function toggleAllergen(item) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!selectedAction) {
      setErrorMsg('Pilih tindakan terlebih dahulu sebelum menyetujui.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      await onApprove(draft.id, {
        expected_version: draft.version,
        send_receipt: sendReceipt,
        override_payload: {
          action: isUrgent ? 'ESCALATE_OWNER' : selectedAction,
          urgent_resolution: isUrgent ? selectedAction : undefined,
          target_slots: expandSlotsToPayload(slotRows),
          compensation_quota: isUrgent && selectedAction === 'COMPENSATE_QUOTA' ? compensationQuota : 0,
          dietary_notes: selectedAction === 'UPDATE_DIETARY' ? dietaryNotes : undefined,
          allergens: selectedAction === 'UPDATE_DIETARY' ? allergens : undefined,
          package_id: selectedAction === 'RENEW_PACKAGE' ? packageId : undefined,
          note,
        },
        impact,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyetujui draf.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmReject() {
    setBusy(true);
    setErrorMsg('');
    try {
      await onReject(draft.id);
      setRejectConfirmOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menolak draf.');
      setRejectConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickLink(e) {
    e.preventDefault();
    if (!linkName.trim() || !linkPhone.trim()) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await onLinkCustomer(draft.id, { full_name: linkName.trim(), phone: linkPhone.trim() });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menautkan pelanggan.');
    } finally {
      setBusy(false);
    }
  }

  const rawPhoneDigits = customer?.phone
    ? String(customer.phone).replace(/\D/g, '')
    : String(draft.chat_key || '').includes('@lid')
      ? ''
      : String(draft.chat_key || '').replace(/\D/g, '');
  const waHref = rawPhoneDigits.length >= 9 ? `https://wa.me/${rawPhoneDigits}` : null;

  const urgentSlot = draft.target_slots?.[0];
  const urgentSlotLabel = urgentSlot
    ? `${urgentSlot.date} · ${urgentSlot.session === 'afternoon' ? 'Sore' : 'Pagi'}`
    : `${draft.date_label || referenceToday} · Pagi`;

  return (
    <div className="space-y-4 pb-24 lg:pb-0">
      {/* Compact Operate Header on mobile (<768px) */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke Antrean Chat"
            className="w-11 h-11 -ml-2.5 rounded-full hover:bg-white/80 text-[#111827] inline-flex items-center justify-center"
          >
            <IconArrowLeft className="w-5 h-5" />
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] sm:text-[32px] font-extrabold text-[#111827] leading-[1.1] tracking-[-0.025em]">
              {getHeaderPrefix(draft.ai_action)} · {isUrgent ? firstName : displayName}
            </h1>
            {isPreviewMode && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E6EDF6] text-[#334155] text-[11px] font-bold">
                Data Pratinjau
              </span>
            )}
          </div>
          {cutoffStatus && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="px-2.5 py-0.5 rounded-full bg-[#E8F0FE] text-[#0F47B5] text-[11px] font-bold tabular-nums">
                {cutoffStatus.morningRemainingLabel}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#E6F6F4] text-[#0F766E] text-[11px] font-bold tabular-nums">
                {cutoffStatus.afternoonRemainingLabel}
              </span>
            </div>
          )}
        </div>
        <img
          src={isUrgent ? urgentIllustration : reviewIllustration}
          alt=""
          width={108}
          height={isUrgent ? 82 : 102}
          fetchPriority="high"
          className="hidden md:block w-[108px] h-auto shrink-0 select-none pointer-events-none mt-1"
        />
      </header>

      {/* Degraded / Retraction / Cutoff Warnings (Never color-only: explicit icon + text) */}
      {isDegraded && (
        <div className="surface-card p-3.5 border-l-4 border-l-[#125CE0] text-sm text-[#111827]" role="status">
          <strong className="font-extrabold">Mode Manual (AI Tidak Tersedia):</strong> Mesin PaLiPi gagal mem-parsing otomatis. Admin tetap dapat menetapkan tindakan manual di formulir.
        </div>
      )}
      {draft.retraction_hint && (
        <div className="surface-card p-3.5 border-l-4 border-l-[#D97706] text-sm text-[#111827]" role="status">
          <strong className="font-extrabold">Indikasi Pembatalan Pesan:</strong> Pelanggan mengirim pesan lanjutan yang mungkin menarik permintaan sebelumnya.
        </div>
      )}
      {draft.rejected_slots?.length > 0 && (
        <div className="surface-card p-3.5 border-l-4 border-l-[#C42424] text-sm text-[#111827]" role="status">
          <strong className="font-extrabold">Slot Melewati Batas Cut-off:</strong>{' '}
          {draft.rejected_slots
            .map((s) => `${s.date} (${s.session === 'morning' ? 'Pagi' : 'Sore'})`)
            .join(', ')}
          . Porsi tetap dimasak kecuali Admin mengubah secara manual.
        </div>
      )}

      {/* Responsive Split-Screen on Desktop, Stacked on Mobile (375px) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Chat Transcript + Customer Dossier */}
        <div className="lg:col-span-5 space-y-4">
          <section
            aria-label="Rekaman percakapan WhatsApp"
            className={`${isUrgent ? 'chat-red-card' : 'chat-blue-card'} p-4 sm:p-5`}
          >
            <div className="flex items-center justify-between gap-2 pb-3.5">
              <h2 className="text-[15px] font-extrabold text-white">Rekaman percakapan</h2>
              <span className="text-xs font-semibold text-white/90 tabular-nums">
                {draft.date_label || '2 Nov 2026'}
              </span>
            </div>

            <div className="space-y-2.5">
              {(draft.messages || []).length === 0 ? (
                <p className="text-sm text-white/90">Belum ada pesan pada sesi ini.</p>
              ) : (
                draft.messages.map((msg) => {
                  const isUser = msg.sender_role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={isUser ? 'bubble-customer px-3.5 py-2.5' : 'bubble-staff px-3.5 py-2.5'}
                    >
                      <p className="text-[13.5px] leading-snug font-medium break-words">
                        {msg.body}
                      </p>
                      <div
                        className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-semibold tabular-nums ${
                          isUser ? 'text-[#526071]' : 'text-[#A8B6C8]'
                        }`}
                      >
                        {!isUser && msg.sender_role === 'bot' && <span>Bot ·</span>}
                        <span>{msg.time}</span>
                        {!isUser && <IconDoubleCheck className="w-3.5 h-3.5 text-[#CCF45B]" />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Customer Dossier Card */}
          <section aria-label="Profil pelanggan" className="surface-card p-4">
            {customer ? (
              <>
                <div className="flex items-center gap-3">
                  <Avatar name={customer.full_name} size="md" />
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-extrabold text-[#111827] truncate">
                      {customer.full_name}
                    </h2>
                    <p className="text-xs text-[#526071] font-medium truncate">
                      {customer.room_detail || customer.dorm_cluster}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-[13px] text-[#374151] leading-relaxed">
                  {customer.package_name} (sisa {customer.remaining_quota} porsi).{' '}
                  {customer.dietary_notes || 'Bebas riwayat alergi.'}
                </p>
                {customer.allergens?.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {customer.allergens.map((alg) => (
                      <span
                        key={alg}
                        className="px-2.5 py-0.5 rounded-md bg-[#FDECEC] text-[#C42424] text-xs font-bold"
                      >
                        Alergi: {alg}
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <form onSubmit={handleQuickLink} className="space-y-3">
                <p className="text-sm font-extrabold text-[#111827]">
                  Nomor WA Belum Terdaftar ({draft.chat_key})
                </p>
                <p className="text-xs text-[#526071]">
                  Tautkan atau daftarkan pelanggan agar mutasi manifes dapat disimpan.
                </p>
                <div>
                  <label htmlFor="quick-link-name" className="block text-xs font-bold text-[#374151] mb-1">
                    Nama Pelanggan
                  </label>
                  <input
                    id="quick-link-name"
                    type="text"
                    required
                    placeholder="Nama lengkap mahasiswa"
                    value={linkName}
                    onChange={(e) => setLinkName(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="quick-link-phone" className="block text-xs font-bold text-[#374151] mb-1">
                    Nomor WhatsApp (628...)
                  </label>
                  <input
                    id="quick-link-phone"
                    type="tel"
                    required
                    value={linkPhone}
                    onChange={(e) => setLinkPhone(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm"
                  />
                </div>
                <button type="submit" disabled={busy} className="btn-primary-blue w-full">
                  Tautkan Pelanggan
                </button>
              </form>
            )}
          </section>
        </div>

        {/* Right Column: MUTASI MANIFES + RINGKASAN DAMPAK + CTA Pair */}
        <form onSubmit={handleSubmit} className="lg:col-span-7 space-y-4">
          {/* MUTASI MANIFES */}
          <section aria-labelledby="mutasi-heading" className="space-y-2">
            <h2
              id="mutasi-heading"
              className="px-1 text-[11px] font-bold tracking-[0.06em] uppercase text-[#526071]"
            >
              MUTASI MANIFES
            </h2>

            <div className="surface-card divide-y divide-[#EDF2F8]">
              {/* Tindakan Row */}
              <div className="p-4 flex items-center justify-between gap-3">
                <label htmlFor="draft-action-select" className="text-sm font-bold text-[#111827] shrink-0">
                  Tindakan
                </label>
                <select
                  id="draft-action-select"
                  value={selectedAction}
                  onChange={(e) => setSelectedAction(e.target.value)}
                  className="min-h-[44px] max-w-[235px] px-3.5 rounded-xl bg-[#EDF2F8] border border-transparent hover:border-[#C5D1E0] text-sm font-bold text-[#111827]"
                >
                  {!isUrgent && (
                    <option value="" disabled>
                      — Pilih Tindakan Manual —
                    </option>
                  )}
                  {(isUrgent ? URGENT_ACTION_OPTIONS : NORMAL_ACTION_OPTIONS).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Urgent Escalation Fields (Exact Wireframe Screen 4) */}
              {isUrgent ? (
                <>
                  <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[#111827]">Porsi Terdampak</span>
                    <span className="text-sm font-semibold text-[#526071] tabular-nums">
                      {urgentSlotLabel}
                    </span>
                  </div>

                  {selectedAction === 'COMPENSATE_QUOTA' && (
                    <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-[#111827]">Kompensasi Kuota</span>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-extrabold text-[#111827] tabular-nums">
                          +{compensationQuota} porsi
                        </span>
                        <div className="inline-flex items-center rounded-xl bg-[#EDF2F8] border border-[#DFE6EF] overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setCompensationQuota((q) => Math.max(0, q - 1))}
                            aria-label="Kurangi kompensasi kuota"
                            className="w-11 h-11 inline-flex items-center justify-center hover:bg-[#DCE5F1] text-[#111827]"
                          >
                            <IconMinus className="w-4 h-4" />
                          </button>
                          <span className="w-px h-5 bg-[#C5D1E0]" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => setCompensationQuota((q) => Math.min(10, q + 1))}
                            aria-label="Tambah kompensasi kuota"
                            className="w-11 h-11 inline-flex items-center justify-center hover:bg-[#DCE5F1] text-[#111827]"
                          >
                            <IconPlus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* Normal Skip / Cancel Skip Slots (Exact Wireframe Screen 3) */}
                  {(selectedAction === 'APPLY_SKIP' || selectedAction === 'CANCEL_SKIP') && (
                    <div className="p-4 space-y-3">
                      {slotRows.map((slot, index) => (
                        <div
                          key={slot.id}
                          className="rounded-2xl bg-[#F7FAFE] border border-[#DFE6EF] p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label className="sr-only" htmlFor={`slot-date-${slot.id}`}>
                              Tanggal slot {index + 1}
                            </label>
                            <input
                              id={`slot-date-${slot.id}`}
                              type="date"
                              required
                              value={slot.date}
                              onChange={(e) => updateSlot(slot.id, { date: e.target.value })}
                              className="min-h-[44px] px-3 rounded-xl bg-white border border-[#DFE6EF] text-sm font-bold text-[#111827]"
                            />
                            {slotRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeSlot(slot.id)}
                                aria-label={`Hapus slot ${index + 1}`}
                                className="w-11 h-11 rounded-full bg-[#EDF2F8] hover:bg-[#DCE5F1] text-[#526071] inline-flex items-center justify-center"
                              >
                                <IconClose className="w-4 h-4" />
                              </button>
                            )}
                          </div>

                          {/* 3-way Segmented Control: Pagi | Sore | Keduanya */}
                          <div
                            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#E6ECF4]"
                            role="group"
                            aria-label={`Pilih sesi slot ${index + 1}`}
                          >
                            {[
                              { id: 'morning', label: 'Pagi' },
                              { id: 'afternoon', label: 'Sore' },
                              { id: 'both', label: 'Keduanya' },
                            ].map((opt) => {
                              const active = slot.session === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => updateSlot(slot.id, { session: opt.id })}
                                  className={`min-h-[44px] rounded-[10px] text-xs font-bold transition-colors ${
                                    active
                                      ? 'bg-white text-[#111827] shadow-xs'
                                      : 'text-[#526071] hover:text-[#111827]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}

                      {pastCutoffSlots.length > 0 && (
                        <div className="p-3 rounded-xl bg-[#FEF3C7] border border-[#F59E0B]/40 text-xs font-semibold text-[#92400E]" role="status">
                          Perhatian: {pastCutoffSlots.length} slot yang dipilih sudah melewati batas cut-off WIB (Pagi 00:00 H-1 / Sore 12:00). Pastikan Anda memang ingin memaksa perubahan manual.
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={addSlot}
                        className="min-h-[44px] px-2 text-sm font-bold text-[#125CE0] hover:bg-[#E8F0FE] rounded-xl inline-flex items-center gap-2 transition-colors"
                      >
                        <span className="w-6 h-6 rounded-full bg-[#E8F0FE] inline-flex items-center justify-center">
                          <IconPlus className="w-3.5 h-3.5" />
                        </span>
                        Tambah Slot Libur Lain
                      </button>
                    </div>
                  )}

                  {/* UPDATE_DIETARY Editor */}
                  {selectedAction === 'UPDATE_DIETARY' && (
                    <div className="p-4 space-y-3">
                      <div>
                        <span className="block text-xs font-bold text-[#526071] mb-2">
                          Pilih Alergen Terdeteksi
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {allAllergenOptions.map((alg) => {
                            const active = allergens.includes(alg);
                            return (
                              <button
                                key={alg}
                                type="button"
                                aria-pressed={active}
                                onClick={() => toggleAllergen(alg)}
                                className={`min-h-[44px] px-3.5 rounded-full text-xs font-bold border transition-colors ${
                                  active
                                    ? 'bg-[#C42424] text-white border-[#C42424]'
                                    : 'bg-white text-[#374151] border-[#C5D1E0] hover:bg-[#EDF2F8]'
                                }`}
                              >
                                {alg}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="dietary-notes-input"
                          className="block text-xs font-bold text-[#526071] mb-1"
                        >
                          Catatan Dapur / Pantangan
                        </label>
                        <textarea
                          id="dietary-notes-input"
                          rows={2}
                          value={dietaryNotes}
                          onChange={(e) => setDietaryNotes(e.target.value)}
                          placeholder="Contoh: Alergi udang dan telur, gunakan wadah terpisah"
                          className="w-full p-3 rounded-xl border border-[#C5D1E0] text-sm"
                        />
                      </div>
                    </div>
                  )}

                  {/* RENEW_PACKAGE Selector */}
                  {selectedAction === 'RENEW_PACKAGE' && (
                    <div className="p-4 space-y-2">
                      <label htmlFor="renew-pkg-select" className="block text-xs font-bold text-[#526071]">
                        Paket Langganan Baru
                      </label>
                      <select
                        id="renew-pkg-select"
                        value={packageId}
                        onChange={(e) => setPackageId(e.target.value)}
                        className="w-full min-h-[46px] px-3 rounded-xl border border-[#C5D1E0] text-sm font-bold text-[#111827] bg-white"
                      >
                        {packages.map((pkg) => (
                          <option key={pkg.id} value={pkg.id}>
                            {pkg.name} (Rp{pkg.price_idr.toLocaleString('id-ID')})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}

              {/* Catatan Row */}
              <div className="p-4">
                <label htmlFor="draft-note-input" className="block text-xs font-semibold text-[#526071] mb-1">
                  Catatan
                </label>
                <textarea
                  id="draft-note-input"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-[#FAFBFD] border border-[#DFE6EF] text-sm text-[#111827] leading-relaxed"
                />
              </div>
            </div>
          </section>

          {/* RINGKASAN DAMPAK */}
          <section aria-labelledby="dampak-heading" className="space-y-2">
            <h2
              id="dampak-heading"
              className="px-1 text-[11px] font-bold tracking-[0.06em] uppercase text-[#526071]"
            >
              RINGKASAN DAMPAK
            </h2>

            <div className="surface-card divide-y divide-[#EDF2F8]">
              <div className="px-4 py-3.5 flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold text-[#374151]">{impact.manifestLabel}</span>
                {impact.manifestText ? (
                  <span className="font-extrabold text-[#111827]">{impact.manifestText}</span>
                ) : (
                  <span className="font-extrabold text-[#111827] tabular-nums">
                    {impact.manifestBefore} → {impact.manifestAfter} porsi (
                    {impact.manifestDelta > 0 ? `+${impact.manifestDelta}` : impact.manifestDelta})
                  </span>
                )}
              </div>

              <div className="px-4 py-3.5 flex items-center justify-between gap-3 text-sm">
                <span className="font-semibold text-[#374151]">{impact.quotaLabel}</span>
                {impact.quotaText ? (
                  <span className="font-extrabold text-[#125CE0] text-right tabular-nums">
                    {impact.quotaText}
                  </span>
                ) : (
                  <span className="font-extrabold text-[#125CE0] tabular-nums">
                    {impact.quotaBefore} → {impact.quotaAfter} porsi (
                    {impact.quotaDelta >= 0 ? `+${impact.quotaDelta}` : impact.quotaDelta})
                  </span>
                )}
              </div>
            </div>

            <div className="px-1 pt-1 space-y-2">
              <p className="text-xs text-[#526071] leading-relaxed">{impact.disclaimer}</p>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#374151]">
                <input
                  type="checkbox"
                  checked={sendReceipt}
                  onChange={(e) => setSendReceipt(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#125CE0]"
                />
                Kirim pesan konfirmasi otomatis via WhatsApp setelah disetujui
              </label>
            </div>
          </section>

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-[#FDECEC] border border-[#F5C2C2] text-sm font-bold text-[#C42424]" role="alert">
              {errorMsg}
            </div>
          )}

          {/* Sticky Mobile Action Bar + Desktop Inline Bar */}
          <div className="sticky-draft-bar">
            <div className="grid grid-cols-2 gap-3 max-w-[520px] lg:max-w-none mx-auto">
              {waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-dark-pill no-underline text-sm"
                >
                  <IconWhatsApp className="w-5 h-5 shrink-0" />
                  <span className="truncate">Hubungi {firstName}</span>
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  title="Tautkan nomor WhatsApp pelanggan terlebih dahulu"
                  className="btn-dark-pill text-sm"
                >
                  <IconWhatsApp className="w-5 h-5 shrink-0" />
                  <span className="truncate">Tautkan Nomor Dulu</span>
                </button>
              )}

              <button
                type="submit"
                disabled={busy || !selectedAction}
                className={`${isUrgent ? 'btn-primary-red' : 'btn-primary-blue'} text-sm`}
              >
                <IconCheckCircle className="w-5 h-5 shrink-0" />
                <span className="truncate">
                  {busy
                    ? 'Menyimpan...'
                    : isUrgent
                      ? 'Tandai Selesai'
                      : 'Setujui & Simpan'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejectConfirmOpen(true)}
              className="min-h-[44px] px-3 text-xs font-bold text-[#526071] hover:text-[#C42424] rounded-xl transition-colors"
            >
              Tolak &amp; Arsipkan Draf Tanpa Mutasi
            </button>
          </div>
        </form>
      </div>

      <Modal
        open={rejectConfirmOpen}
        onClose={() => !busy && setRejectConfirmOpen(false)}
        title="Tolak & Arsipkan Draf?"
        subtitle={`Permintaan ${displayName} akan diarsipkan tanpa mengubah manifes atau kuota.`}
      >
        <div className="space-y-4">
          <p className="text-sm text-[#374151]">
            Tindakan ini menandai draf sebagai ditolak dan mengarsipkan percakapan di dossier audit.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejectConfirmOpen(false)}
              className="btn-ghost"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmReject}
              className="btn-primary-red text-sm"
            >
              {busy ? 'Mengarsipkan...' : 'Ya, Tolak & Arsipkan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
