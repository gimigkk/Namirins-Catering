import { AdminHeader } from './AdminHeader.jsx';
import React, { useMemo, useState } from 'react';
import queueIllustration from '../../assets/illustrations/queue-inbox.png';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import { IconArchive, IconChevronRight } from '../../components/Icons.jsx';

export function QueuePage({
  onBack,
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
      <AdminHeader onBack={onBack} illustration={queueIllustration} preview={isPreviewMode}>
        Antrean<br />WhatsApp
      </AdminHeader>

      {uiState === 'loading' && (
        <div className="surface-card p-5 space-y-3" aria-busy="true" role="status">
          <div className="h-5 w-40 bg-[#E2E9F3] rounded animate-pulse" />
          <div className="h-16 bg-[#f9ecdc] rounded-xl animate-pulse" />
          <div className="h-16 bg-[#f9ecdc] rounded-xl animate-pulse" />
          <p className="text-xs text-[#73554a]">Memuat antrean draf WhatsApp...</p>
        </div>
      )}

      {uiState === 'error' && (
        <div className="surface-card p-6 space-y-3" role="alert">
          <h2 className="text-base font-extrabold text-[#351513]">Antrean gagal dimuat</h2>
          <p className="text-sm text-[#73554a]">
            Tidak dapat mengambil daftar draf Tinjau Chat dari server. Operasi dapur manual tetap berjalan di halaman Daftar Masak.
          </p>
          <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
            Coba Muat Ulang
          </button>
        </div>
      )}

      {uiState === 'ready' && drafts.length === 0 && (
        <section className="surface-card p-6 text-center space-y-2">
          <h2 className="text-lg font-extrabold text-[#351513]">Semua antrean sudah beres</h2>
          <p className="text-sm text-[#73554a]">
            Belum ada pesan WhatsApp baru yang menunggu tinjauan Admin. Riwayat keputusan tersimpan di arsip.
          </p>
        </section>
      )}

      {/* Emergency P0 Card (Exact Wireframe Screen 2 Crimson Alert) */}
      {uiState === 'ready' &&
        urgentDrafts.map((draft) => {
          const customer = customerMap.get(draft.customer_id);
          const firstName = (customer?.full_name || draft.chat_key).split(' ')[0];
          return (
            <button
              key={draft.id}
              type="button"
              onClick={() => onSelectDraft(draft.id)}
              className="w-full text-left urgent-red-card p-4 sm:p-5 block hover:bg-[#AD1F1F] transition-colors shadow-[0_8px_22px_rgba(196,36,36,0.22)]"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-white text-[#C42424] font-extrabold text-[11px]">
                    Darurat
                  </span>
                  <span className="font-bold text-white/95">Perlu penanganan</span>
                </div>
                <span className="text-white/90 font-semibold tabular-nums shrink-0">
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
                  <span className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#491014] text-white text-xs font-bold">
                    <Avatar name={customer?.full_name || firstName} size="xs" />
                    {firstName}
                  </span>
                  {(draft.tags || []).map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-1 rounded-full bg-[#491014] text-white text-xs font-semibold"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
                <IconChevronRight className="w-5 h-5 text-white shrink-0" />
              </div>
            </button>
          );
        })}

      {/* Two-column layout on desktop for Decision vs Follow-up queues */}
      {uiState === 'ready' && (decisionDrafts.length > 0 || followupDrafts.length > 0) && (
        <div className="grid grid-cols-1 lg:has-[section+section]:grid-cols-2 gap-5 items-start">
          {/* Group 1: DRAF MENUNGGU KEPUTUSAN */}
          {decisionDrafts.length > 0 && (
            <section aria-labelledby="decision-heading" className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2
                  id="decision-heading"
                  className="text-[11px] font-bold tracking-[0.06em] uppercase text-[#73554a]"
                >
                  DRAF MENUNGGU KEPUTUSAN
                </h2>
                <span className="text-xs font-semibold text-[#73554a] tabular-nums">
                  {decisionDrafts.length} draf
                </span>
              </div>

              <ul className="surface-card divide-y divide-[#f9ecdc] overflow-hidden list-none m-0 p-0">
                {decisionDrafts.map((draft) => {
                  const customer = customerMap.get(draft.customer_id);
                  const displayName = customer?.full_name || draft.chat_key;
                  return (
                    <li key={draft.id}>
                      <button
                        type="button"
                        onClick={() => onSelectDraft(draft.id)}
                        className="w-full text-left px-4 py-3.5 hover:bg-[#fff8ed] transition-colors flex items-start gap-3"
                      >
                        <Avatar name={displayName} size="md" className="mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[15px] font-extrabold text-[#351513] truncate">
                              {displayName}
                            </p>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#73554a] tabular-nums shrink-0">
                              {draft.received_time}
                              <IconChevronRight className="w-4 h-4 text-[#8392A5]" />
                            </span>
                          </div>
                          <p
                            className={`text-[13px] font-bold mt-0.5 ${
                              draft.highlight_red || draft.ai_action === 'UPDATE_DIETARY'
                                ? 'text-[#C42424]'
                                : 'text-[#1F2937]'
                            }`}
                          >
                            {draft.action_title}
                          </p>
                          <p className="text-xs text-[#73554a] mt-0.5 leading-snug">
                            {draft.summary_line}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Group 2: PERLU KONTEKS & TINDAK LANJUT */}
          {followupDrafts.length > 0 && (
            <section aria-labelledby="followup-heading" className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <h2
                  id="followup-heading"
                  className="text-[11px] font-bold tracking-[0.06em] uppercase text-[#73554a]"
                >
                  PERLU TINDAK LANJUT
                </h2>
                <span className="text-xs font-semibold text-[#73554a] tabular-nums">
                  {followupDrafts.length} kasus
                </span>
              </div>

              <ul className="surface-card divide-y divide-[#f9ecdc] overflow-hidden list-none m-0 p-0">
                {followupDrafts.map((draft) => {
                  const customer = customerMap.get(draft.customer_id);
                  const displayName = customer?.full_name || draft.chat_key;
                  const isRetrying = retryingId === draft.id;
                  return (
                    <li key={draft.id} className="px-4 py-3.5 hover:bg-[#fff8ed] transition-colors">
                      <div className="flex items-start gap-3">
                        <Avatar name={displayName} size="md" className="mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => onSelectDraft(draft.id)}
                            className="w-full text-left block"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[15px] font-extrabold text-[#351513] truncate">
                                {displayName}
                              </p>
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#73554a] tabular-nums shrink-0">
                                {draft.received_time}
                                <IconChevronRight className="w-4 h-4 text-[#8392A5]" />
                              </span>
                            </div>
                            <p className="text-[13px] font-bold text-[#1F2937] mt-0.5">
                              {draft.action_title}
                            </p>
                            <p className="text-xs text-[#73554a] mt-0.5 leading-snug">
                              {draft.summary_line}
                            </p>
                          </button>

                          {isPreviewMode && draft.has_retry && (
                            <div className="mt-2.5">
                              <button
                                type="button"
                                disabled={isRetrying}
                                onClick={(e) => handleRetry(e, draft.id)}
                                className="min-h-[44px] px-4 rounded-xl bg-[#491014] hover:bg-[#242F40] text-white text-xs font-bold transition-colors"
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
            </section>
          )}
        </div>
      )}

      <button type="button" onClick={() => setArchiveOpen(true)}
        className="flex min-h-11 items-center justify-center gap-2 mx-auto text-sm font-medium text-slate-700 hover:underline">
        <IconArchive className="size-5" />
        Riwayat keputusan
      </button>

      {/* Audit Log Archive Modal (Contract 4: GET /admin/audit-logs) */}
      <Modal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Arsip Riwayat & Audit Dossier"
        subtitle="Seluruh keputusan Tinjau Chat, persetujuan langganan, dan perubahan manual dicatat permanen."
      >
        {auditLogs.length === 0 ? (
          <p className="text-sm text-[#73554a] py-4">
            Belum ada arsip transaksi yang tersimpan.
          </p>
        ) : (
          <ul className="space-y-2.5 list-none m-0 p-0">
            {auditLogs.map((log) => (
              <li
                key={log.id}
                className="p-3.5 rounded-2xl bg-[#fff8ef] border border-[#ebd4b9]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-[#861826]">
                    {log.source}
                  </span>
                  <span className="text-xs text-[#73554a] font-semibold tabular-nums">
                    {log.timestamp}
                  </span>
                </div>
                <p className="text-sm font-extrabold text-[#351513] mt-1">{log.title}</p>
                <p className="text-xs text-[#73554a] mt-0.5">{log.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
