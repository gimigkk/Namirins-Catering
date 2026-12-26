import React, { useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, Info } from 'lucide-react';
import { Avatar } from '../../../components/Avatar.jsx';
import { Modal } from '../../../components/Modal.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { IconWhatsApp } from '../../../components/Icons.jsx';
import { ReviewAction } from './ReviewAction.jsx';
import { expandedSlots, initialActions, quotaChange, reviewError } from '../../../lib/hitlActions.js';
import { PREVIEW_TODAY_ISO, todayWibIso } from '../../../lib/wib.js';

function triggerShake(el) {
  if (!el || typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.getAnimations().forEach((a) => {
    if (a.id === 'hitl-shake') a.cancel();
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
    { id: 'hitl-shake', duration: 360, easing: 'cubic-bezier(0.36, 0.07, 0.19, 0.97)' },
  );
}

export function DraftDetailPage({
  draft,
  customer,
  deliveries,
  todayStats,
  packages,
  isPreviewMode,
  isActive = true,
  onBack,
  onApprove,
  onReject,
  onResumeBot,
  onLinkCustomer,
}) {
  const isUrgent = draft.ai_action === 'ESCALATE_OWNER';
  const isDegraded = draft.status === 'PROCESSING_DEGRADED';
  const botPaused = Boolean(draft.owner_takeover || draft.chat_held);
  const held = isUrgent || botPaused;
  const [actions, setActions] = useState(() => initialActions(draft, customer));
  const [sendReceipt, setSendReceipt] = useState(!held);
  const clock = () => (isPreviewMode ? new Date(`${PREVIEW_TODAY_ISO}T09:16:00+07:00`) : new Date());
  const validate = (batch = actions) => reviewError(batch, customer, packages, clock(), deliveries);
  const problem = validate();
  const delta = quotaChange(actions, packages);
  const today = isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso();
  const todayChanges = actions.flatMap((item) => expandedSlots(item)
    .filter((slot) => slot.date === today)
    .map((slot) => ({ session: slot.session, change: item.action === 'CANCEL_SKIP' ? 1 : -1 })));
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false);
  const submitBtnRef = useRef(null);
  const [linkPhone, setLinkPhone] = useState(
    String(draft.chat_key || '').includes('@lid') ? '' : draft.chat_key || '',
  );
  const [linkName, setLinkName] = useState('');

  const displayName = customer?.full_name || draft.chat_key;
  const firstName = displayName.split(' ')[0];

  async function handleResume() {
    if (busy || !onResumeBot || !draft.owner_takeover) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await onResumeBot(draft);
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal mengaktifkan kembali bot.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const error = validate();
    if (busy) return;
    if (error) {
      const badIdx = actions.findIndex((item) => Boolean(validate([item])));
      triggerShake(submitBtnRef.current);
      const target = badIdx >= 0
        ? document.querySelector(`[data-review-index="${badIdx}"]`)
        : !customer
          ? document.querySelector('#quick-link-name')?.closest('.panel')
          : document.querySelector('.hitl-review-flat');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        triggerShake(target);
        target.dataset.needsAction = 'true';
        window.setTimeout(() => { delete target.dataset.needsAction; }, 900);
      }
      return;
    }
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

  const hasContextTray = Boolean(
    !customer
    || isUrgent
    || isDegraded
    || draft.retraction_hint
    || draft.rejected_slots?.length > 0
    || customer?.dietary_notes,
  );
  const customerMetaParts = customer
    ? [
      customer.room_detail || customer.dorm_cluster,
      customer.package_name,
      `Sisa ${customer.remaining_quota} porsi`,
    ].filter(Boolean).join(' · ')
    : 'Nomor WhatsApp belum terdaftar';

  return (
    <div
      className="hitl-review hitl-detail-cols"
      data-urgent={isUrgent ? 'true' : 'false'}
      data-active={isActive ? 'true' : 'false'}
    >
      {/* Borderless open-canvas Selected Customer Header (no card — Col 1 starts higher) */}
      <div className="hitl-canvas-head">
        <div className="hitl-canvas-identity">
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke antrean"
            className="hitl-back-chevron"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <Avatar name={displayName} size="md" className="shrink-0" />
          <div className="min-w-0">
            <div className="hitl-canvas-name-row">
              <h2 className="hitl-canvas-name">{displayName}</h2>
              {customer?.allergens?.length > 0 && (
                <span className="hitl-allergen-chip">
                  <span className="hitl-allergen-dot" aria-hidden="true" />
                  Alergi: {customer.allergens.join(', ')}
                </span>
              )}
            </div>
            <p className="hitl-canvas-meta">{customerMetaParts}</p>
          </div>
        </div>
      </div>

      {/* Column 2: Percakapan Tray (single-layer flat Panel) */}
      <Panel
        nested={false}
        title="Percakapan"
        meta={draft.date_label || draft.received_time}
        ariaLabel="Rekaman percakapan WhatsApp"
        className="queue-col-thread"
      >
        <div className="hitl-thread-scroll">
          {!draft.messages?.length && (
            <p className="text-sm text-[#5c473e] text-center py-6">
              Belum ada pesan pada sesi ini.
            </p>
          )}
          {draft.messages?.map((msg) => {
            const isUser = msg.sender_role === 'user';
            return (
              <div
                key={msg.id}
                className={`chat-bubble ${isUser ? 'chat-bubble-in' : 'chat-bubble-out'}`}
              >
                <span className="sr-only">{isUser ? displayName : 'Dapur'}: </span>
                {msg.body}
                <span className="chat-bubble-meta">
                  {msg.sender_role === 'bot' ? 'Bot · ' : ''}
                  {msg.time}
                </span>
              </div>
            );
          })}
        </div>
      </Panel>

      {/* Column 3: Alerts/Notes (only when earned!) + Tindakan Tray */}
      <form
        onSubmit={handleSubmit}
        className="queue-col-action"
        aria-label="Panel tindakan"
      >
        {hasContextTray && (
          <Panel
            tone={isUrgent || isDegraded || draft.rejected_slots?.length > 0 ? 'danger' : 'default'}
            title={isUrgent ? 'Peringatan darurat' : !customer ? 'Tautkan pelanggan' : 'Catatan'}
            ariaLabel="Peringatan dan catatan pelanggan"
          >
            <div className="hitl-alert-list">
                {isUrgent && draft.subtitle && (
                  <div className="hitl-alert-item" role="status">
                    <Info className="size-4 shrink-0 mt-0.5 text-[#9e1c14]" aria-hidden="true" />
                    <span>{draft.subtitle}</span>
                  </div>
                )}
                {isDegraded && (
                  <div className="hitl-alert-item" role="status">
                    <Info className="size-4 shrink-0 mt-0.5 text-[#9e1c14]" aria-hidden="true" />
                    <span><strong className="font-bold">Perlu tinjauan manual.</strong> Baca pesan dan pilih tindakan di bawah.</span>
                  </div>
                )}
                {draft.retraction_hint && (
                  <div className="hitl-alert-item" data-tone="warn" role="status">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5 text-[#9a6714]" aria-hidden="true" />
                    <span><strong className="font-bold">Indikasi pembatalan:</strong> Pelanggan mungkin menarik permintaan sebelumnya.</span>
                  </div>
                )}
                {draft.rejected_slots?.length > 0 && (
                  <div className="hitl-alert-item" role="status">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5 text-[#9e1c14]" aria-hidden="true" />
                    <span>
                      <strong className="font-bold">Slot melewati batas waktu:</strong>{' '}
                      {draft.rejected_slots
                        .map((s) => `${s.date} (${s.session === 'morning' ? 'Pagi' : 'Sore'})`)
                        .join(', ')}
                    </span>
                  </div>
                )}
              </div>

              {customer?.dietary_notes && (
                <div className="hitl-section">
                  <p className="text-[13.5px] text-[#361413] leading-relaxed m-0">
                    {customer.dietary_notes}
                  </p>
                </div>
              )}

              {!customer && (
                <div className="hitl-section space-y-3">
                  <p className="text-[13.5px] font-bold text-[#361413] m-0">
                    Nomor WA belum terdaftar ({draft.chat_key})
                  </p>
                  <p className="text-[13px] text-[#5c473e] m-0">
                    Tautkan pelanggan agar perubahan daftar masak dapat disimpan.
                  </p>
                  <div>
                    <label htmlFor="quick-link-name" className="block text-[12px] font-bold text-[#5c473e] mb-1">
                      Nama Pelanggan
                    </label>
                    <input
                      id="quick-link-name"
                      type="text"
                      required
                      placeholder="Nama lengkap mahasiswa"
                      value={linkName}
                      onChange={(e) => setLinkName(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-[#cccccc] text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="quick-link-phone" className="block text-[12px] font-bold text-[#5c473e] mb-1">
                      Nomor WhatsApp (628...)
                    </label>
                    <input
                      id="quick-link-phone"
                      type="tel"
                      required
                      value={linkPhone}
                      onChange={(e) => setLinkPhone(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-[#cccccc] text-sm"
                    />
                  </div>
                  <button type="button" disabled={busy} onClick={handleQuickLink} className="btn-primary-blue w-full">
                    Tautkan Pelanggan
                  </button>
                </div>
              )}
          </Panel>
        )}

        {/* Tray 3B: Tindakan + Dampak + Tight CTA dock */}
        <Panel
          title="Tindakan"
          meta={`${actions.length} item`}
          ariaLabel="Langkah persetujuan"
          footer={(
            <div className="hitl-reject-footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRejectConfirmOpen(true)}
                className="hitl-reject-btn"
              >
                [Tolak dan arsipkan]
              </button>
            </div>
          )}
        >
            {draft.validation_warnings?.length > 0 && (
              <p className="px-4 pt-3 pb-1 text-[12.5px] text-[#85540e] font-medium" role="status">
                {draft.validation_warnings.map((w) => ({
                  UNREGISTERED_PHONE: 'Nomor belum terdaftar.',
                  NO_ACTIVE_SUBSCRIPTION: 'Tidak ada langganan aktif.',
                  NO_DELIVERY_ON_DATE: 'Ada sesi tanpa pengiriman.',
                  ALREADY_SKIPPED: 'Ada porsi yang sudah di-skip.',
                  CUTOFF_MISSED: 'Batas waktu sudah lewat.',
                  PARTIAL_CUTOFF: 'Sebagian sesi sudah melewati batas waktu.',
                }[w] || 'Periksa kembali jadwal pelanggan.')).join(' ')}
              </p>
            )}

            <div className="hitl-review-flat">
              <ReviewAction
                {...{ actions, customer, packages, draft, deliveries, validate, busy }}
                now={clock()}
                onChange={(next) => { setActions(next); setErrorMsg(''); }}
              />
            </div>

            <div className="hitl-section border-t border-[#e6e6e6]">
              {!problem && customer && !customer.dorm_cluster && actions.some((a) => a.action === 'RENEW_PACKAGE') && (
                <p role="status" className="text-[12.5px] font-medium text-[#85540e] mb-2 m-0">
                  Alamat asrama belum diisi. Lengkapi di tab Pelanggan agar kurir tahu tujuan antar.
                </p>
              )}
              {problem ? (
                <p role="status" className="text-[13px] font-semibold text-[#9e1c14] m-0">
                  {problem}
                </p>
              ) : (
                <>
                  {todayChanges.map(({ session, change }) => (
                    <div key={session} className="hitl-impact-row">
                      <span className="text-[#5c473e]">Porsi {session === 'morning' ? 'pagi' : 'sore'} hari ini</span>
                      <strong className="text-[#361413]">
                        {todayStats[session]} → {todayStats[session] + change} porsi
                      </strong>
                    </div>
                  ))}
                  {customer && (
                    <div className="hitl-impact-row">
                      <span className="text-[#5c473e]">Kuota {firstName}</span>
                      <strong className="text-[#7b1e2b]">
                        {customer.remaining_quota}
                        {delta ? ` → ${Number(customer.remaining_quota) + delta}` : ''} porsi
                        {!delta && <span className="font-medium text-[#5c473e]"> (tetap)</span>}
                      </strong>
                    </div>
                  )}
                </>
              )}

              <div className="mt-3 pt-3 border-t border-[#e6e6e6]">
                {held ? (
                  <div className="flex items-center justify-between gap-2.5">
                    <p className="text-[13px] text-[#5c473e] m-0">
                      {botPaused
                        ? 'Bot sedang dijeda.'
                        : 'Bot aktif kembali. Tidak ada konfirmasi otomatis.'}
                    </p>
                    {draft.owner_takeover && onResumeBot && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleResume}
                        className="shrink-0 min-h-[36px] px-3 rounded-xl border border-[#d6d6d6] bg-white hover:bg-[#f5f5f5] text-[12.5px] font-bold text-[#361413] transition-colors disabled:opacity-50"
                      >
                        Aktifkan bot
                      </button>
                    )}
                  </div>
                ) : (
                  <label className="flex items-center justify-between gap-3 cursor-pointer text-[13.5px] font-medium text-[#361413]">
                    Kirim konfirmasi WhatsApp
                    <input
                      type="checkbox"
                      checked={sendReceipt}
                      onChange={(e) => setSendReceipt(e.target.checked)}
                      className="size-5 shrink-0 accent-[#7b1e2b]"
                    />
                  </label>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="hitl-alert-strip mx-3.5 mb-3" role="alert">
                <AlertTriangle className="size-4 shrink-0 mt-0.5 text-[#9e1c14]" aria-hidden="true" />
                <span className="font-bold">{errorMsg}</span>
              </div>
            )}

            <div className="hitl-cta-dock">
              <div className="hitl-cta-row">
                {waHref ? (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noreferrer"
                    className="hitl-wa-btn"
                  >
                    <IconWhatsApp className="size-4 shrink-0" />
                    <span>Hubungi</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    title="Tautkan nomor WhatsApp pelanggan terlebih dahulu"
                    className="hitl-wa-btn"
                  >
                    <IconWhatsApp className="size-4 shrink-0" />
                    <span>No WA</span>
                  </button>
                )}

                <button
                  ref={submitBtnRef}
                  type="submit"
                  disabled={busy}
                  aria-disabled={busy || Boolean(problem)}
                  data-blocked={problem ? 'true' : undefined}
                  className="hitl-primary-btn"
                >
                  <span className="truncate">
                    {busy
                      ? 'Menyimpan...'
                      : isUrgent
                        ? 'Tandai Selesai'
                        : actions.length > 1
                          ? `Setujui ${actions.length} tindakan`
                          : 'Setujui & Simpan'}
                  </span>
                </button>
              </div>
            </div>
        </Panel>
      </form>

      <Modal
        open={rejectConfirmOpen}
        onClose={() => !busy && setRejectConfirmOpen(false)}
        tone="danger"
        title="Tolak permintaan ini?"
        subtitle={`Pengirim: ${displayName}`}
        footer={(
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRejectConfirmOpen(false)}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmReject}
              className="btn-primary-red text-sm min-h-[44px]"
            >
              {busy ? 'Mengarsipkan...' : 'Ya, Tolak & Arsipkan'}
            </button>
          </>
        )}
      >
        <p className="text-sm text-[#563127] m-0">
          Permintaan akan diarsipkan ke tab Riwayat tanpa mengubah daftar masak atau kuota pelanggan.
        </p>
      </Modal>
    </div>
  );
}
