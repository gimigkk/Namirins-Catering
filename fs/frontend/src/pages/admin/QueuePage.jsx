import React, { useMemo, useState } from 'react';
import queueIllustration from '../../assets/illustrations/queue-inbox.png';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import { IconArchive, IconChevronRight } from '../../components/Icons.jsx';

export function QueuePage({
  drafts,
  customers,
  auditLogs,
  isPreviewMode,
  uiState,
  onRetryLoad,
  onSelectDraft,
  onRetryParseDraft,
}) {
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [retryingId, setRetryingId] = useState(null);

  const customerMap = useMemo(() => {
    const map = new Map();
    customers.forEach((c) => map.set(c.id, c));
    return map;
  }, [customers]);

  const urgentDrafts = useMemo(
    () => drafts.filter((d) => d.ai_action === 'ESCALATE_OWNER'),
    [drafts],
  );
  const decisionDrafts = useMemo(
    () => drafts.filter((d) => d.group === 'decision' && d.ai_action !== 'ESCALATE_OWNER'),
    [drafts],
  );
  const followupDrafts = useMemo(
    () => drafts.filter((d) => d.group === 'followup' && d.ai_action !== 'ESCALATE_OWNER'),
    [drafts],
  );

  async function handleRetry(e, draftId) {
    e.stopPropagation();
    setRetryingId(draftId);
    try {
      await onRetryParseDraft(draftId);
    } finally {
      setRetryingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Compact Operate Header on mobile (<768px), subtle illustration on desktop */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
<<<<<<< HEAD
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] sm:text-[32px] font-extrabold text-[#111827] leading-[1.1] tracking-[-0.025em]">
              Antrean Chat
            </h1>
            {isPreviewMode && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E6EDF6] text-[#334155] text-[11px] font-bold">
                Data Pratinjau
              </span>
            )}
          </div>
          <p className="mt-1 text-xs font-medium text-[#526071]">
            Tinjau permintaan WhatsApp sebelum disetujui ke manifes dapur.
          </p>
=======
          <button
            type="button"
            onClick={onBack}
            aria-label="Kembali ke Beranda"
            className="w-11 h-11 -ml-2.5 rounded-full hover:bg-[#FFF8EB] text-[#240905] inline-flex items-center justify-center"
          >
            <IconArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="mt-1 text-[30px] sm:text-[34px] font-extrabold text-[#240905] leading-[1.08] tracking-[-0.025em]">
            Antrean
            <br />
            Message
          </h1>
>>>>>>> origin/landing-page
        </div>
        <img
          src={queueIllustration}
          alt=""
          width={110}
          height={88}
          fetchPriority="high"
          className="hidden md:block w-[110px] h-auto shrink-0 select-none pointer-events-none"
        />
      </header>

      {uiState === 'loading' && (
        <div className="surface-card p-5 space-y-3" aria-busy="true" role="status">
          <div className="h-5 w-40 bg-[#FFF4D2] rounded animate-pulse" />
          <div className="h-16 bg-[#FFF8EB] rounded-xl animate-pulse" />
          <div className="h-16 bg-[#FFF8EB] rounded-xl animate-pulse" />
          <p className="text-xs text-[#5C3A2E]">Memuat antrean draf WhatsApp...</p>
        </div>
      )}

      {uiState === 'error' && (
        <div className="surface-card p-6 space-y-3" role="alert">
<<<<<<< HEAD
          <h2 className="text-base font-extrabold text-[#111827]">Antrean gagal dimuat</h2>
          <p className="text-sm text-[#526071]">
            Tidak dapat mengambil daftar draf Tinjau Chat dari server. Operasi dapur manual tetap berjalan di halaman Manifes.
=======
          <h2 className="text-base font-extrabold text-[#240905]">Antrean gagal dimuat</h2>
          <p className="text-sm text-[#5C3A2E]">
            Tidak dapat mengambil daftar draf HITL dari server. Operasi dapur manual tetap berjalan di halaman Manifest.
>>>>>>> origin/landing-page
          </p>
          <button type="button" onClick={onRetryLoad} className="btn-primary-brand">
            Coba Muat Ulang
          </button>
        </div>
      )}

      {uiState === 'ready' && drafts.length === 0 && (
        <section className="surface-card p-6 text-center space-y-2">
          <h2 className="text-lg font-extrabold text-[#240905]">Semua antrean sudah beres</h2>
          <p className="text-sm text-[#5C3A2E]">
            Belum ada pesan WhatsApp baru yang menunggu tinjauan Admin. Riwayat keputusan tersimpan di arsip.
          </p>
        </section>
      )}

      {/* Emergency P0 Card */}
      {uiState === 'ready' &&
        urgentDrafts.map((draft) => {
          const customer = customerMap.get(draft.customer_id);
          const firstName = (customer?.full_name || draft.chat_key).split(' ')[0];
          return (
            <button
              key={draft.id}
              type="button"
              onClick={() => onSelectDraft(draft.id)}
              className="w-full text-left urgent-red-card p-4 sm:p-5 block hover:bg-[#7F1D1D] transition-colors shadow-[0_8px_22px_rgba(153,27,27,0.26)]"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#FCE130] text-[#240905] font-extrabold text-[11px]">
                    Darurat
                  </span>
                  <span className="font-bold text-white/95">Bahaya makanan terdeteksi</span>
                </div>
                <span className="text-[#FFE896] font-semibold tabular-nums shrink-0">
                  {draft.received_time} WIB
                </span>
              </div>

              <h2 className="mt-3 text-lg font-extrabold text-white leading-snug">
                {draft.title}
              </h2>
              <p className="mt-1.5 text-[13px] text-white/90 leading-relaxed">
                {draft.subtitle}
              </p>

              <div className="mt-3.5 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#2B0602] text-white text-xs font-bold">
                    <Avatar name={customer?.full_name || firstName} size="xs" />
                    {firstName}
                  </span>
                  {(draft.tags || []).map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-1 rounded-full bg-[#2B0602] text-[#FFE896] text-xs font-semibold"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
                <IconChevronRight className="w-5 h-5 text-[#FCE130] shrink-0" />
              </div>
            </button>
          );
        })}

      {/* Two-column layout on desktop for Decision vs Follow-up queues */}
      {uiState === 'ready' && drafts.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* Group 1: DRAF MENUNGGU KEPUTUSAN */}
          <section aria-labelledby="decision-heading" className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2
                id="decision-heading"
                className="text-[11px] font-bold tracking-[0.06em] uppercase text-[#5C3A2E]"
              >
                DRAF MENUNGGU KEPUTUSAN
              </h2>
              <span className="text-xs font-semibold text-[#5C3A2E] tabular-nums">
                {decisionDrafts.length} draf
              </span>
            </div>

            {decisionDrafts.length === 0 ? (
              <div className="surface-card p-5 text-sm text-[#5C3A2E]">
                Tidak ada draf mutasi manifes yang menunggu keputusan.
              </div>
            ) : (
              <ul className="surface-card divide-y divide-[#F3E6CC] overflow-hidden list-none m-0 p-0">
                {decisionDrafts.map((draft) => {
                  const customer = customerMap.get(draft.customer_id);
                  const displayName = customer?.full_name || draft.chat_key;
                  return (
                    <li key={draft.id}>
                      <button
                        type="button"
                        onClick={() => onSelectDraft(draft.id)}
                        className="w-full text-left px-4 py-3.5 hover:bg-[#FFF8EB] transition-colors flex items-start gap-3"
                      >
                        <Avatar name={displayName} size="md" className="mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[15px] font-extrabold text-[#240905] truncate">
                              {displayName}
                            </p>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#5C3A2E] tabular-nums shrink-0">
                              {draft.received_time}
                              <IconChevronRight className="w-4 h-4 text-[#A47E65]" />
                            </span>
                          </div>
                          <p
                            className={`text-[13px] font-bold mt-0.5 ${
<<<<<<< HEAD
                              draft.highlight_red || draft.ai_action === 'UPDATE_DIETARY'
                                ? 'text-[#C42424]'
                                : 'text-[#1F2937]'
=======
                              draft.highlight_red ? 'text-[#C81D08]' : 'text-[#4A281E]'
>>>>>>> origin/landing-page
                            }`}
                          >
                            {draft.action_title}
                          </p>
                          <p className="text-xs text-[#5C3A2E] mt-0.5 leading-snug">
                            {draft.summary_line}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Group 2: PERLU KONTEKS & TINDAK LANJUT */}
          <section aria-labelledby="followup-heading" className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <h2
                id="followup-heading"
                className="text-[11px] font-bold tracking-[0.06em] uppercase text-[#5C3A2E]"
              >
                PERLU KONTEKS &amp; TINDAK LANJUT
              </h2>
              <span className="text-xs font-semibold text-[#5C3A2E] tabular-nums">
                {followupDrafts.length} kasus
              </span>
            </div>

            {followupDrafts.length === 0 ? (
              <div className="surface-card p-5 text-sm text-[#5C3A2E]">
                Tidak ada kasus tindak lanjut saat ini.
              </div>
            ) : (
              <ul className="surface-card divide-y divide-[#F3E6CC] overflow-hidden list-none m-0 p-0">
                {followupDrafts.map((draft) => {
                  const customer = customerMap.get(draft.customer_id);
                  const displayName = customer?.full_name || draft.chat_key;
                  const isRetrying = retryingId === draft.id;
                  return (
                    <li key={draft.id} className="px-4 py-3.5 hover:bg-[#FFF8EB] transition-colors">
                      <div className="flex items-start gap-3">
                        <Avatar name={displayName} size="md" className="mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectDraft(draft.id)}
                            className="w-full text-left block"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[15px] font-extrabold text-[#240905] truncate">
                                {displayName}
                              </p>
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#5C3A2E] tabular-nums shrink-0">
                                {draft.received_time}
                                <IconChevronRight className="w-4 h-4 text-[#A47E65]" />
                              </span>
                            </div>
                            <p className="text-[13px] font-bold text-[#4A281E] mt-0.5">
                              {draft.action_title}
                            </p>
                            <p className="text-xs text-[#5C3A2E] mt-0.5 leading-snug">
                              {draft.summary_line}
                            </p>
                          </button>

                          {isPreviewMode && draft.has_retry && (
                            <div className="mt-2.5">
                              <button
                                type="button"
                                disabled={isRetrying}
                                onClick={(e) => handleRetry(e, draft.id)}
<<<<<<< HEAD
                                className="min-h-[44px] px-4 rounded-xl bg-[#141A24] hover:bg-[#242F40] text-white text-xs font-bold transition-colors"
=======
                                className="min-h-[40px] px-4 rounded-xl bg-[#2B0602] hover:bg-[#3F0E08] text-[#FCE130] text-xs font-bold transition-colors"
>>>>>>> origin/landing-page
                              >
                                {isRetrying ? 'Memproses ulang...' : 'Coba Lagi'}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Archive History Button + Audit Guarantee Footer */}
      <div className="space-y-3 pt-1">
        <button
          type="button"
          onClick={() => setArchiveOpen(true)}
          className="w-full min-h-[52px] surface-card hover:bg-[#FFF8EB] text-sm font-extrabold text-[#240905] inline-flex items-center justify-center gap-2.5 transition-colors"
        >
          <IconArchive className="w-5 h-5 text-[#C81D08]" />
          Lihat Arsip Riwayat
        </button>

        <p className="text-center text-xs text-[#5C3A2E] leading-relaxed px-2">
          Semua pengajuan melalui WhatsApp otomatis ditinjau dan disimpan ke dossier audit. Tidak ada data yang dihapus.
        </p>
      </div>

      {/* Audit Log Archive Modal (Contract 4: GET /admin/audit-logs) */}
      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Arsip Riwayat & Audit Dossier"
        subtitle="Seluruh keputusan Tinjau Chat, persetujuan langganan, dan perubahan manual dicatat permanen."
      >
        {auditLogs.length === 0 ? (
          <p className="text-sm text-[#5C3A2E] py-4">
            Belum ada arsip transaksi yang tersimpan.
          </p>
        ) : (
          <ul className="space-y-2.5 list-none m-0 p-0">
            {auditLogs.map((log) => (
              <li
                key={log.id}
                className="p-3.5 rounded-2xl bg-[#FFF8EB] border border-[#E8D6B5]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[#C81D08]">
                    {log.source}
                  </span>
                  <span className="text-xs text-[#5C3A2E] font-semibold tabular-nums">
                    {log.timestamp}
                  </span>
                </div>
                <p className="text-sm font-extrabold text-[#240905] mt-1">{log.title}</p>
                <p className="text-xs text-[#5C3A2E] mt-0.5">{log.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
