import { AdminHeader } from './AdminHeader.jsx';
import React, { useState } from 'react';
import reviewIllustration from '../../generated/review-call-300.avif';
import urgentIllustration from '../../generated/urgent-chess-300.avif';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import {
  IconArchive,
  IconWhatsApp,
} from '../../components/Icons.jsx';
import { ReviewAction } from './ReviewAction.jsx';
import { expandedSlots, initialActions, quotaChange, reviewError } from '../../lib/hitlActions.js';
import { PREVIEW_TODAY_ISO, todayWibIso } from '../../lib/wib.js';

function getHeaderPrefix(action) {
  if (action === 'ESCALATE_OWNER') return 'Kasus Darurat';
  if (action === 'APPLY_SKIP') return 'Skip makan';
  if (action === 'CANCEL_SKIP') return 'Batal skip';
  if (action === 'UPDATE_DIETARY') return 'Alergi';
  if (action === 'RENEW_PACKAGE') return 'Perpanjang';
  if (action === 'CUTOFF_REJECTED') return 'Lewat batas';
  return 'Tinjau pesan';
}

export function DraftDetailPage({
  draft,
  customer,
  deliveries,
  todayStats,
  packages,
  isPreviewMode,
  onBack,
  onApprove,
  onReject,
  onLinkCustomer,
}) {
  const isUrgent = draft.ai_action === 'ESCALATE_OWNER';
  const isDegraded = draft.status === 'PROCESSING_DEGRADED';
  const held = isUrgent || draft.owner_takeover || draft.chat_held;
  const [actions, setActions] = useState(() => initialActions(draft, customer));
  const [sendReceipt, setSendReceipt] = useState(!held);
  const clock = () => isPreviewMode ? new Date(PREVIEW_TODAY_ISO + 'T09:16:00+07:00') : new Date();
  const validate = (batch = actions) => reviewError(batch, customer, packages, clock(), deliveries);
  const problem = validate();
  const delta = quotaChange(actions, packages);
  const today = isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso();
  const todayChanges = actions.flatMap(item => expandedSlots(item)
    .filter(slot => slot.date === today)
    .map(slot => ({ session: slot.session, change: item.action === 'CANCEL_SKIP' ? 1 : -1 })));
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false);
  const [linkPhone, setLinkPhone] = useState(
    String(draft.chat_key || '').includes('@lid') ? '' : draft.chat_key || '',
  );
  const [linkName, setLinkName] = useState('');

  const displayName = customer?.full_name || draft.chat_key;
  const firstName = displayName.split(' ')[0];
  async function handleSubmit(e) {
    e.preventDefault();
    const error = validate();
    if (busy || error) return setErrorMsg(error);
    setBusy(true);
    setErrorMsg('');
    try {
      await onApprove(draft.id, {
        expected_version: draft.version,
        send_receipt: !held && sendReceipt,
        override_payload: { actions },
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

  return (
    <div className="hitl-review space-y-4" data-urgent={isUrgent}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 min-w-0">
          <AdminHeader onBack={onBack} backLabel="Kembali ke Antrean Chat" illustration={isUrgent ? urgentIllustration : reviewIllustration} preview={isPreviewMode}>
            {actions.length > 1 && !isUrgent ? 'Tinjau pesan' : getHeaderPrefix(actions[0].action || draft.ai_action)}<br />{isUrgent ? firstName : displayName}
          </AdminHeader>
        </div>
      </div>
      {/* Degraded / Retraction / Cutoff Warnings (Never color-only: explicit icon + text) */}
      {isDegraded && (
        <div className="surface-card p-3.5 border-l-4 border-l-[#861826] text-sm text-[#351513]" role="status">
          <strong className="font-extrabold">Perlu tinjauan manual.</strong> Baca pesan pelanggan dan pilih tindakan di bawah.
        </div>
      )}
      {draft.retraction_hint && (
        <div className="surface-card p-3.5 border-l-4 border-l-[#D97706] text-sm text-[#351513]" role="status">
          <strong className="font-extrabold">Indikasi Pembatalan Pesan:</strong> Pelanggan mengirim pesan lanjutan yang mungkin menarik permintaan sebelumnya.
        </div>
      )}
      {draft.rejected_slots?.length > 0 && (
        <div className="surface-card p-3.5 border-l-4 border-l-[#C42424] text-sm text-[#351513]" role="status">
          <strong className="font-extrabold">Slot Melewati Batas Cut-off:</strong>{' '}
          {draft.rejected_slots
            .map((s) => `${s.date} (${s.session === 'morning' ? 'Pagi' : 'Sore'})`)
            .join(', ')}
          . Slot ini tidak dapat diajukan untuk skip.
        </div>
      )}

      {/* Responsive Split-Screen on Desktop, Stacked on Mobile (375px) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Chat Transcript + Customer Dossier */}
        <div className={`lg:col-span-5 min-w-0 conversation-card${customer ? ' has-customer' : ''}`}>
          <section
            aria-label="Rekaman percakapan WhatsApp"
            className="transcript-card p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2 pb-3.5">
              <h2 className="text-[15px] font-extrabold text-white">Percakapan</h2>
              <span className="text-xs font-semibold text-white/90 tabular-nums">
                {draft.date_label}
              </span>
            </div>

            <div className="hitl-messages">
              {!draft.messages?.length && <p className="text-sm">Belum ada pesan pada sesi ini.</p>}
              {draft.messages?.map((msg, index) => {
                const isUser = msg.sender_role === 'user';
                const first = draft.messages[index - 1]?.sender_role !== msg.sender_role;
                return (
                  <div key={msg.id} data-first={first} className={isUser ? 'bubble-customer' : 'bubble-staff'}>
                    <span className="sr-only">{isUser ? displayName : 'Dapur'}: </span>
                    {msg.body}
                    <span className="message-time">
                      {msg.sender_role === 'bot' && 'Bot, '}{msg.time}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Customer Dossier Card */}
          <section aria-label="Profil pelanggan" className="hitl-profile px-5 py-4">
            {customer ? (
              <>
                <div className="flex items-center gap-3">
                  <Avatar name={customer.full_name} size="md" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-extrabold leading-snug">
                      {customer.full_name}
                    </h2>
                    <p className="mt-0.5 text-xs text-white/85 font-medium">
                      {customer.room_detail || customer.dorm_cluster}
                    </p>
                  </div>
                  <div className="max-w-[42%] text-right">
                    <p className="text-[14px] font-bold tabular-nums">Sisa {customer.remaining_quota} porsi</p>
                    <p className="mt-0.5 text-xs text-white/85 font-medium">{customer.package_name}</p>
                  </div>
                </div>
                {customer.dietary_notes && (
                  <p className="mt-3 border-t border-white/20 pt-3 text-[13px] leading-relaxed">
                    {customer.dietary_notes}
                  </p>
                )}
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
                <p className="text-sm font-extrabold text-[#351513]">
                  Nomor WA Belum Terdaftar ({draft.chat_key})
                </p>
                <p className="text-xs text-[#73554a]">
                  Tautkan atau daftarkan pelanggan agar perubahan daftar masak dapat disimpan.
                </p>
                <div>
                  <label htmlFor="quick-link-name" className="block text-xs font-bold text-[#56332a] mb-1">
                    Nama Pelanggan
                  </label>
                  <input
                    id="quick-link-name"
                    type="text"
                    required
                    placeholder="Nama lengkap mahasiswa"
                    value={linkName}
                    onChange={(e) => setLinkName(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="quick-link-phone" className="block text-xs font-bold text-[#56332a] mb-1">
                    Nomor WhatsApp (628...)
                  </label>
                  <input
                    id="quick-link-phone"
                    type="tel"
                    required
                    value={linkPhone}
                    onChange={(e) => setLinkPhone(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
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
        <form onSubmit={handleSubmit} className="lg:col-span-7 min-w-0 space-y-4">
          <section className="space-y-2.5" aria-label="Tindakan">
            <h2 className="panel-heading px-1">Tindakan</h2>
            {draft.validation_warnings?.length > 0 && <p className="text-xs text-amber-800" role="status">
              {draft.validation_warnings.map(w => ({
                UNREGISTERED_PHONE: 'Nomor belum terdaftar.', NO_ACTIVE_SUBSCRIPTION: 'Tidak ada langganan aktif.',
                NO_DELIVERY_ON_DATE: 'Ada sesi tanpa pengiriman.', ALREADY_SKIPPED: 'Ada porsi yang sudah di-skip.',
                CUTOFF_MISSED: 'Batas waktu sudah lewat.', PARTIAL_CUTOFF: 'Sebagian sesi sudah melewati batas waktu.',
              }[w] || 'Periksa kembali jadwal pelanggan.')).join(' ')}
            </p>}
            <ReviewAction {...{ actions, customer, packages, draft, deliveries, validate, busy }} now={clock()}
              onChange={next => { setActions(next); setErrorMsg(''); }} />
          </section>

          <section className="space-y-2.5" aria-label="Ringkasan">
            <h2 className="panel-heading px-1">Sebelum disetujui</h2>
            <div className="surface-card review-summary">
              {problem ? <p role="status" className="text-[var(--blue)]">{problem}</p> : (
                <div className="review-impact" aria-live="polite">
                  {todayChanges.map(({ session, change }) => (
                    <div key={session} className="flex justify-between gap-3">
                      <span>Porsi masak {session === 'morning' ? 'pagi' : 'sore'} hari ini</span>
                      <span className="font-semibold">{todayStats[session]} → {todayStats[session] + change} porsi</span>
                    </div>
                  ))}
                  {customer && <div className="flex justify-between gap-3">
                    <span>Sisa kuota {firstName}</span>
                    <span className="font-bold text-[var(--blue)] text-right">{customer.remaining_quota}
                      {delta ? ' → ' + (Number(customer.remaining_quota) + delta) : ''} porsi{!delta && <span className="block text-xs font-medium text-[var(--ink-muted)]">Tidak berubah</span>}</span>
                  </div>}
                </div>
              )}
              {held ? <p className="text-[var(--ink-muted)]">Bot tetap dijeda. Tidak ada konfirmasi otomatis.</p> :
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  Kirim konfirmasi WhatsApp
                  <input type="checkbox" checked={sendReceipt} onChange={e => setSendReceipt(e.target.checked)}
                    className="size-5 shrink-0 accent-[#861826]" />
                </label>}
            </div>
          </section>

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-[#FDECEC] border border-[#F5C2C2] text-sm font-bold text-[#C42424]" role="alert">
              {errorMsg}
            </div>
          )}

          {/* Review actions */}
          <div className="draft-actions">
            <span className="draft-blur" aria-hidden="true" />
            <div className="grid grid-cols-2 gap-2 max-w-[520px] lg:max-w-none mx-auto">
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
                disabled={busy || Boolean(problem)}
                className="btn-primary-blue text-sm"
              >
                <span className="truncate">
                  {busy
                    ? 'Menyimpan...'
                    : isUrgent
                      ? 'Tandai Selesai'
                      : actions.length > 1 ? `Setujui ${actions.length} tindakan` : 'Setujui & Simpan'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex justify-center">
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejectConfirmOpen(true)}
              className="inline-flex items-center gap-2 min-h-11 px-4 text-sm font-semibold text-[#971f24] hover:bg-red-50 rounded-xl"
            >
              <IconArchive className="size-4" />
              Tolak dan arsipkan
            </button>
          </div>
        </form>
      </div>

      <Modal
        open={rejectConfirmOpen}
        onClose={() => !busy && setRejectConfirmOpen(false)}
        title="Tolak permintaan ini?"
        subtitle={`Permintaan ${displayName} akan diarsipkan tanpa mengubah daftar masak atau kuota.`}
      >
        <div className="space-y-4">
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
              {busy ? 'Mengarsipkan...' : 'Tolak dan arsipkan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
