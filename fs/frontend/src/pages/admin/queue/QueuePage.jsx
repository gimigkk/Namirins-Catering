import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import './QueuePage.css';
import { Avatar } from '../../../components/Avatar.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import { DraftDetailPage } from './DraftDetailPage.jsx';

function getIntentShortLabel(draft) {
  if (draft.ai_action === 'ESCALATE_OWNER') return 'Darurat';
  if (draft.ai_action === 'UPDATE_DIETARY') return 'Alergi';
  if (draft.ai_action === 'APPLY_SKIP') return 'Skip';
  if (draft.ai_action === 'CANCEL_SKIP') return 'Batal skip';
  if (draft.ai_action === 'RENEW_PACKAGE') return 'Perpanjang';
  if (draft.ai_action === 'CUTOFF_REJECTED') return 'Lewat batas';
  return 'Tinjau';
}

export function QueuePage({
  drafts,
  heldDrafts = [],
  customers,
  auditLogs = [],
  isPreviewMode,
  uiState,
  onRetryLoad,
  selectedDraftId = null,
  onSelectDraft,
  onClearSelection,
  onRetryParseDraft,
  manifestDeliveries = [],
  todayStats,
  packages = [],
  onApproveDraft,
  onRejectDraft,
  onResumeBot,
  onLinkCustomer,
}) {
  const [viewMode, setViewMode] = useState('pending');
  const [retryingId, setRetryingId] = useState(null);
  const [resumingId, setResumingId] = useState(null);

  async function handleResume(draft) {
    if (!onResumeBot || resumingId) return;
    setResumingId(draft.id);
    try {
      await onResumeBot(draft);
    } finally {
      setResumingId(null);
    }
  }

  const customerMap = useMemo(() => {
    const map = new Map();
    customers.forEach((c) => map.set(c.id, c));
    return map;
  }, [customers]);

  const heldPanel = heldDrafts.length > 0 && (
    <Panel
      headingId="queue-held-heading"
      title="Bot dijeda"
      meta={`${heldDrafts.length} chat`}
      metaTone="warn"
    >
      <ul className="queue-rail-list">
        {heldDrafts.map((draft) => {
          const customer = customerMap.get(draft.customer_id);
          const displayName = customer?.full_name || draft.customer_name || draft.chat_key;
          return (
            <li key={draft.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="queue-row-name">{displayName}</p>
                <p className="queue-row-sub">Dijeda{draft.received_time ? ` sejak ${draft.received_time}` : ''}.</p>
              </div>
              <button
                type="button"
                disabled={resumingId === draft.id}
                onClick={() => handleResume(draft)}
                className="shrink-0 min-h-[36px] px-3 rounded-xl border border-[#d6d6d6] bg-white hover:bg-[#f5f5f5] text-[12px] font-bold text-[#361413] transition-colors disabled:opacity-50"
              >
                {resumingId === draft.id ? 'Mengaktifkan…' : 'Aktifkan bot'}
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );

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

  // Auto-select top urgent/pending draft on desktop so all 3 columns populate immediately
  const firstDraftId = urgentDrafts[0]?.id || decisionDrafts[0]?.id || followupDrafts[0]?.id || null;
  const selectedExists = Boolean(selectedDraftId && drafts.some((d) => d.id === selectedDraftId));
  const effectiveDraftId = selectedExists ? selectedDraftId : firstDraftId;
  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === effectiveDraftId) || null,
    [drafts, effectiveDraftId],
  );
  const activeCustomer = activeDraft?.customer_id ? (customerMap.get(activeDraft.customer_id) || null) : null;
  const activeDeliveries = activeDraft
    ? (isPreviewMode
      ? manifestDeliveries
        .filter((row) => row.customer_id === activeDraft.customer_id)
        .map((row) => ({ date: row.delivery_date, session: row.session, status: row.status }))
      : activeDraft.delivery_options)
    : [];

  const hasExplicitSelection = Boolean(selectedDraftId && drafts.some((d) => d.id === selectedDraftId));
  const showSplit = uiState === 'ready' && viewMode === 'pending' && drafts.length > 0 && Boolean(activeDraft);

  const modeTabs = (
    <SegmentedControl
      mode="tabs"
      className="queue-mode-tabs"
      ariaLabel="Tampilan antrean"
      value={viewMode}
      onChange={setViewMode}
      options={[
        { id: 'pending', label: `Menunggu (${drafts.length})` },
        { id: 'history', label: `Riwayat (${auditLogs.length})` },
      ]}
    />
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
    <div
      className="queue-page"
      data-has-selection={viewMode === 'pending' && hasExplicitSelection ? 'true' : 'false'}
      data-split={showSplit ? 'true' : 'false'}
    >
      <header className="queue-header">
        <div>
          {isPreviewMode && <p className="queue-header-kicker">Mode contoh</p>}
          <h1 className="queue-header-title">Antrean WhatsApp</h1>
        </div>

        <div className="queue-header-tabs">{modeTabs}</div>
      </header>

      {uiState === 'loading' && (
        <Panel className="queue-tray-enter" bodyPad="md" bodyClassName="space-y-3" ariaBusy role="status">
          <div className="h-5 w-44 bg-[#e6e6e6] rounded animate-pulse" />
          <div className="h-16 bg-[#f5f5f5] rounded-xl animate-pulse" />
          <div className="h-16 bg-[#f5f5f5] rounded-xl animate-pulse" />
          <p className="text-sm text-[#5c473e]">Memuat antrean draf WhatsApp...</p>
        </Panel>
      )}

      {uiState === 'error' && (
        <Panel className="queue-tray-enter" bodyPad="lg" bodyClassName="space-y-3" role="alert">
          <h2 className="text-base font-extrabold text-[#361413]">Antrean gagal dimuat</h2>
          <p className="text-sm text-[#5c473e] max-w-[54ch]">
            Tidak dapat mengambil daftar draf dari server. Operasi dapur manual tetap berjalan di halaman Daftar Masak.
          </p>
          <div>
            <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
              Coba Muat Ulang
            </button>
          </div>
        </Panel>
      )}

      {uiState === 'ready' && viewMode === 'history' && (
        <Panel
          headingId="queue-history-heading"
          title="Riwayat keputusan"
          meta={`${auditLogs.length} catatan`}
          className="queue-tray-enter"
        >
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center space-y-1.5">
              <p className="kpi-serif text-lg font-bold text-[#361413]">
                Belum ada riwayat keputusan
              </p>
              <p className="text-sm text-[#755347] max-w-[46ch] mx-auto">
                Keputusan yang disetujui atau diarsipkan akan tercatat di sini.
              </p>
            </div>
          ) : (
            <ul className="queue-history-list">
              {auditLogs.map((log) => (
                <li key={log.id}>
                  <div className="queue-history-top">
                    <span className="queue-history-source">{log.source}</span>
                    <span className="queue-history-time">{log.timestamp}</span>
                  </div>
                  <p className="queue-history-title">{log.title}</p>
                  <p className="queue-history-detail">{log.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {uiState === 'ready' && viewMode === 'pending' && drafts.length === 0 && (
        <div className="space-y-3 queue-tray-enter">
          <Panel bodyPad="lg" bodyClassName="p-10 text-center space-y-1.5">
            <h2 className="text-base font-extrabold text-[#361413]">Semua antrean sudah beres</h2>
            <p className="text-sm text-[#5c473e] max-w-[46ch] mx-auto">
              Belum ada pesan WhatsApp baru yang menunggu tinjauan Admin. Riwayat keputusan tersedia di tab Riwayat.
            </p>
          </Panel>
          {heldPanel}
        </div>
      )}

      {uiState === 'ready' && viewMode === 'pending' && drafts.length > 0 && (
        <div className="queue-grid-3col queue-tray-enter" data-split={showSplit ? 'true' : 'false'}>
          {/* Column 1: Separated Antrean Trays (Darurat | Menunggu keputusan | Tinjau manual) */}
          <aside className="queue-col-list" aria-label="Daftar pesan antrean">
            {urgentDrafts.length > 0 && (
              <Panel
                tone="danger"
                headingId="queue-urgent-heading"
                icon={<AlertTriangle className="size-3.5" aria-hidden="true" />}
                title="Darurat"
                meta={`${urgentDrafts.length} kasus`}
                metaTone="danger"
              >
                <ul className="queue-rail-list">
                  {urgentDrafts.map((draft) => {
                    const customer = customerMap.get(draft.customer_id);
                    const displayName = customer?.full_name || draft.chat_key;
                    const isSelected = activeDraft?.id === draft.id;
                    return (
                      <li key={draft.id}>
                        <button
                          type="button"
                          data-danger="true"
                          aria-current={isSelected ? 'true' : undefined}
                          onClick={() => onSelectDraft(draft.id)}
                          className="queue-row-btn"
                        >
                          <Avatar name={displayName} size="sm" className="mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="queue-row-top">
                              <p className="queue-row-name">{displayName}</p>
                              <span className="queue-row-time">{draft.received_time}</span>
                            </div>
                            <div className="queue-row-line">
                              <p className="queue-row-intent" data-danger="true">
                                {draft.title || draft.action_title}
                              </p>
                            </div>
                            {draft.subtitle && (
                              <p className="queue-row-sub">{draft.subtitle}</p>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            )}

            {decisionDrafts.length > 0 && (
              <Panel
                headingId="queue-decision-heading"
                title="Menunggu keputusan"
                meta={`${decisionDrafts.length} draf`}
              >
                <ul className="queue-rail-list">
                  {decisionDrafts.map((draft) => {
                    const customer = customerMap.get(draft.customer_id);
                    const displayName = customer?.full_name || draft.chat_key;
                    const isSelected = activeDraft?.id === draft.id;
                    const isDanger = Boolean(draft.highlight_red || draft.ai_action === 'UPDATE_DIETARY');
                    return (
                      <li key={draft.id}>
                        <button
                          type="button"
                          aria-current={isSelected ? 'true' : undefined}
                          onClick={() => onSelectDraft(draft.id)}
                          className="queue-row-btn"
                        >
                          <Avatar name={displayName} size="sm" className="mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="queue-row-top">
                              <p className="queue-row-name">{displayName}</p>
                              <span className="queue-row-time">{draft.received_time}</span>
                            </div>
                            <div className="queue-row-line">
                              <p className="queue-row-intent" data-danger={isDanger ? 'true' : undefined}>
                                {draft.action_title}
                              </p>
                              <span className="queue-row-tag">{getIntentShortLabel(draft)}</span>
                            </div>
                            {draft.summary_line && (
                              <p className="queue-row-sub">{draft.summary_line}</p>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            )}

            {followupDrafts.length > 0 && (
              <Panel
                headingId="queue-followup-heading"
                title="Tinjau manual"
                meta={`${followupDrafts.length} kasus`}
              >
                <ul className="queue-rail-list">
                  {followupDrafts.map((draft) => {
                    const customer = customerMap.get(draft.customer_id);
                    const displayName = customer?.full_name || draft.chat_key;
                    const isSelected = activeDraft?.id === draft.id;
                    const isRetrying = retryingId === draft.id;
                    return (
                      <li key={draft.id}>
                        <button
                          type="button"
                          aria-current={isSelected ? 'true' : undefined}
                          onClick={() => onSelectDraft(draft.id)}
                          className="queue-row-btn"
                        >
                          <Avatar name={displayName} size="sm" className="mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="queue-row-top">
                              <p className="queue-row-name">{displayName}</p>
                              <span className="queue-row-time">{draft.received_time}</span>
                            </div>
                            <div className="queue-row-line">
                              <p className="queue-row-intent">{draft.action_title}</p>
                              <span className="queue-row-tag">{getIntentShortLabel(draft)}</span>
                            </div>
                            {draft.summary_line && (
                              <p className="queue-row-sub">{draft.summary_line}</p>
                            )}
                          </div>
                        </button>
                        {isPreviewMode && draft.has_retry && (
                          <div className="px-4 pb-3 -mt-1">
                            <button
                              type="button"
                              disabled={isRetrying}
                              onClick={(e) => handleRetry(e, draft.id)}
                              className="min-h-[38px] px-3.5 rounded-xl bg-[#361413] hover:bg-[#531c22] text-white text-xs font-bold transition-colors"
                            >
                              {isRetrying ? 'Memproses ulang...' : 'Coba Lagi'}
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            )}
            {heldPanel}
          </aside>

          {/* Columns 2 & 3: Percakapan Tray + Tindakan Tray (rendered as direct siblings in 3-col grid!) */}
          {activeDraft && (
            <div key={activeDraft.id + ':' + activeDraft.version} className="queue-detail-inner">
              <DraftDetailPage
                draft={activeDraft}
                customer={activeCustomer}
                deliveries={activeDeliveries}
                todayStats={todayStats}
                packages={packages}
                isPreviewMode={isPreviewMode}
                isActive={hasExplicitSelection}
                onBack={onClearSelection}
                onApprove={onApproveDraft}
                onReject={onRejectDraft}
                onResumeBot={onResumeBot}
                onLinkCustomer={onLinkCustomer}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
