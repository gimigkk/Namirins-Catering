import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import './CustomersAnalyticsPage.css';
import { AdminHeader } from '../AdminHeader.jsx';
import { CustomerDirectoryPanel } from './CustomerDirectoryPanel.jsx';
import { SubscriptionQueuePanel } from './SubscriptionQueuePanel.jsx';
import { CustomerModals } from './CustomerModals.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import { IconPlus } from '../../../components/Icons.jsx';
import { DORM_BUILDINGS } from '../../../lib/wib.js';

const AnalyticsDashboard = lazy(() =>
  import('./analytics/AnalyticsDashboard.jsx').then((m) => ({
    default: m.AnalyticsDashboard,
  })),
);

export function CustomersAnalyticsPage({
  onBack,
  initialSubTab = 'customers',
  onChangeSubTab,
  customers,
  deliveries = [],
  pendingSubs,
  paymentsUnavailable,
  paymentLink,
  clearPaymentLink,
  isPreviewMode,
  uiState = 'ready',
  onRetryLoad,
  onAddCustomer,
  onEditCustomer,
  onApproveSub,
  onRejectSub,
}) {
  const [subTab, setSubTab] = useState(initialSubTab);
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [query, setQuery] = useState('');
  const [custFilter, setCustFilter] = useState('all'); // 'all' | 'allergy' | 'low' | 'exhausted'
  const [profileCustomerId, setProfileCustomerId] = useState(null);
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [customerFormError, setCustomerFormError] = useState('');
  const [busySubId, setBusySubId] = useState(null);
  const [proofId, setProofId] = useState(paymentLink);
  const [proofError, setProofError] = useState(false);
  const [reason, setReason] = useState('');
  const [allowReupload, setAllowReupload] = useState(false);
  const [manualBankChecked, setManualBankChecked] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const proof = pendingSubs.find((sub) => sub.id === proofId && sub.has_proof);
  const [approval, setApproval] = useState(null);
  const [rejectSubTarget, setRejectSubTarget] = useState(null);

  const target = approval || rejectSubTarget;
  const changed = target && !pendingSubs.some((s) => s.id === target.id
    && s.proof_uploaded_at === target.proof_uploaded_at && s.payment_status === target.payment_status);

  // Add / Edit customer form state
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dormCluster, setDormCluster] = useState(DORM_BUILDINGS[0]);
  const [roomDetail, setRoomDetail] = useState('');
  const [dietaryNotes, setDietaryNotes] = useState('');
  const [allergens, setAllergens] = useState([]);

  const quotaStats = useMemo(() => {
    const exhausted = customers.filter((c) => (c.remaining_quota ?? 0) <= 0).length;
    const low = customers.filter((c) => {
      const q = c.remaining_quota ?? 0;
      return q > 0 && q <= 3;
    }).length;
    const healthy = customers.filter((c) => (c.remaining_quota ?? 0) > 3).length;
    const active = customers.filter((c) => (c.remaining_quota ?? 0) > 0).length;
    const allergy = customers.filter((c) => (c.allergens?.length || 0) > 0).length;
    const maxQuota = Math.max(12, ...customers.map((c) => c.remaining_quota ?? 0));
    return { exhausted, low, healthy, active, allergy, maxQuota };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter((c) => {
      const quota = c.remaining_quota ?? 0;
      if (custFilter === 'allergy' && !(c.allergens?.length > 0)) return false;
      if (custFilter === 'low' && !(quota > 0 && quota <= 3)) return false;
      if (custFilter === 'exhausted' && quota > 0) return false;
      if (!q) return true;
      return (
        c.full_name.toLowerCase().includes(q) ||
        c.dorm_cluster.toLowerCase().includes(q) ||
        (c.room_detail || '').toLowerCase().includes(q) ||
        (c.phone || '').includes(q) ||
        (c.allergens || []).some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [customers, query, custFilter]);

  const profileCustomer = useMemo(
    () => customers.find((c) => c.id === profileCustomerId) || null,
    [customers, profileCustomerId],
  );

  const profileHistory = useMemo(() => {
    if (!profileCustomer) return { rows: [], delivered: 0, skipped: 0, scheduled: 0, total: 0 };
    const mine = deliveries
      .filter((d) => d.customer_id === profileCustomer.id)
      .sort((a, b) => {
        const dc = String(b.delivery_date || '').localeCompare(String(a.delivery_date || ''));
        if (dc !== 0) return dc;
        return a.session === 'afternoon' ? -1 : 1;
      });
    const delivered = mine.filter((d) => d.status === 'DELIVERED').length;
    const skipped = mine.filter((d) => d.status === 'SKIPPED').length;
    const scheduled = mine.filter((d) => d.status === 'SCHEDULED').length || (profileCustomer.remaining_quota ?? 0);
    const total = Math.max(delivered + skipped + scheduled, 1);
    return {
      rows: mine.slice(0, 8),
      delivered,
      skipped,
      scheduled: profileCustomer.remaining_quota ?? scheduled,
      used: delivered + skipped,
      total,
    };
  }, [profileCustomer, deliveries]);

  const switchSubTab = (tabId) => {
    if (onChangeSubTab) onChangeSubTab(tabId);
    else setSubTab(tabId);
  };

  function handleTabListKeyDown(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const ids = ['customers', 'subscriptions', 'analytics'];
    const idx = ids.indexOf(subTab);
    const nextIdx = e.key === 'ArrowRight' ? (idx + 1) % ids.length : (idx - 1 + ids.length) % ids.length;
    const nextId = ids[nextIdx];
    switchSubTab(nextId);
    const buttons = Array.from(e.currentTarget.querySelectorAll('[role="tab"]'));
    buttons[nextIdx]?.focus();
  }

  function openAddModal() {
    setEditingCustomer(null);
    setFullName('');
    setPhone('');
    setDormCluster(DORM_BUILDINGS[0]);
    setRoomDetail('');
    setDietaryNotes('');
    setAllergens([]);
    setCustomerFormError('');
    setFormModalOpen(true);
  }

  function openEditModal(cust) {
    setEditingCustomer(cust);
    setFullName(cust.full_name || '');
    setPhone(cust.phone || '');
    setDormCluster(cust.dorm_cluster || DORM_BUILDINGS[0]);
    setRoomDetail(cust.room_detail || '');
    setDietaryNotes(cust.dietary_notes || '');
    setAllergens(Array.isArray(cust.allergens) ? cust.allergens : []);
    setCustomerFormError('');
    setFormModalOpen(true);
  }

  async function handleSaveCustomer(e) {
    e.preventDefault();
    if (!fullName.trim()) return;
    if (!editingCustomer && !phone.trim()) return;
    setSavingCustomer(true);
    setCustomerFormError('');
    let payload = {
      full_name: fullName.trim(),
      phone: phone.trim(),
      dorm_cluster: dormCluster,
      room_detail: roomDetail.trim(),
      dietary_notes: dietaryNotes.trim(),
      allergens,
    };
    // Send only what the admin changed, so an address the customer just updated is not put back.
    if (editingCustomer) {
      payload = Object.fromEntries(Object.entries(payload)
        .filter(([key, value]) => String(value) !== String(editingCustomer[key] ?? '')));
    }
    if (payload.room_detail === '') payload.room_detail = dormCluster;
    try {
      if (editingCustomer) {
        if (Object.keys(payload).length) await onEditCustomer(editingCustomer.id, payload);
      } else {
        await onAddCustomer(payload);
      }
      setFormModalOpen(false);
    } catch (err) {
      setCustomerFormError(err instanceof Error ? err.message : 'Gagal menyimpan data pelanggan.');
    } finally {
      setSavingCustomer(false);
    }
  }

  async function handleApproveSubscription(subId) {
    setBusySubId(subId);
    try {
      await onApproveSub(subId);
      setApproval(null);
      setManualBankChecked(false);
    } catch (err) {
      setDecisionError(err.message || 'Persetujuan gagal disimpan.');
    } finally {
      setBusySubId(null);
    }
  }

  async function handleConfirmRejectSubscription() {
    if (!rejectSubTarget) return;
    setBusySubId(rejectSubTarget.id);
    try {
      setDecisionError('');
      await onRejectSub(rejectSubTarget.id, { reason: reason.trim(), allow_reupload: allowReupload });
      setRejectSubTarget(null);
    } catch (err) {
      setDecisionError(err.message || 'Keputusan gagal disimpan.');
    } finally {
      setBusySubId(null);
    }
  }

  if (uiState === 'loading') {
    return (
      <Panel bodyPad="md" bodyClassName="space-y-3" ariaBusy role="status">
        <div className="h-6 w-48 bg-[#eaeaea] rounded animate-pulse" />
        <div className="h-24 bg-[#f5f5f5] rounded-xl animate-pulse" />
        <p className="text-xs text-[#755347]">Memuat data pelanggan dan prediksi dapur...</p>
      </Panel>
    );
  }

  if (uiState === 'error') {
    return (
      <Panel bodyPad="lg" bodyClassName="space-y-3" role="alert">
        <h1 className="text-lg font-extrabold text-[#361413]">Data pelanggan gagal dimuat</h1>
        <p className="text-sm text-[#755347]">
          Gagal terhubung ke server untuk memuat data pelanggan.
        </p>
        {onRetryLoad && (
          <div>
            <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
              Muat Ulang Data
            </button>
          </div>
        )}
      </Panel>
    );
  }

  const approvalNeedsManualCheck = Boolean(
    approval && (!approval.has_proof || approval.payment_status !== 'SUBMITTED'),
  );
  const usedPercent = profileHistory.total > 0
    ? Math.round((profileHistory.used / profileHistory.total) * 100)
    : 0;

  const totalCustomers = Math.max(customers.length, 1);
  const pulseTickCount = 14;
  const pulseTicks = customers.length === 0
    ? Array(pulseTickCount).fill('empty')
    : (() => {
        const okCount = Math.round((quotaStats.healthy / totalCustomers) * pulseTickCount);
        const lowCount = Math.round((quotaStats.low / totalCustomers) * pulseTickCount);
        const outCount = Math.max(0, pulseTickCount - okCount - lowCount);
        const ticks = [
          ...Array(okCount).fill('ok'),
          ...Array(lowCount).fill('low'),
          ...Array(outCount).fill('out'),
        ];
        return ticks.slice(0, pulseTickCount);
      })();

  return (
    <div className="cust-page">
      {/* Top header: title + health pulse left, Add CTA + sub-tab toggles right */}
      <div className="cust-top">
        <div className="cust-top-left">
          <AdminHeader preview={isPreviewMode}>Pelanggan</AdminHeader>

          <div className="cust-pulse" aria-label="Ringkasan status kuota pelanggan">
            <div className="cust-pulse-meter-wrap">
              <div className="cust-pulse-ticks" aria-hidden="true">
                {pulseTicks.map((tone, idx) => (
                  <span key={idx} className="cust-pulse-tick" data-tone={tone} />
                ))}
              </div>
              <span className="cust-pulse-text">
                <strong>{quotaStats.active}</strong> aktif
                {quotaStats.low > 0 ? ` · ${quotaStats.low} hampir habis` : ''}
                {quotaStats.exhausted > 0 ? ` · ${quotaStats.exhausted} habis` : ''}
              </span>
            </div>

            <span className="cust-pulse-sep" aria-hidden="true">·</span>

            <button
              type="button"
              onClick={() => switchSubTab('subscriptions')}
              className="cust-pending-jump"
              data-alert={pendingSubs.length > 0 ? 'true' : 'false'}
            >
              {pendingSubs.length > 0 ? `${pendingSubs.length} menunggu bayar` : '0 menunggu bayar'}
            </button>
          </div>
        </div>

        <div className="cust-top-actions">
          {subTab === 'customers' && (
            <button type="button" onClick={openAddModal} className="btn-primary-blue cust-add-btn cust-add-desktop text-xs">
              <IconPlus className="w-4 h-4" />
              <span>Tambah Pelanggan</span>
            </button>
          )}

          <SegmentedControl
            mode="tabs"
            ariaLabel="Bagian pelanggan dan prediksi"
            className="cust-subtabs"
            value={subTab}
            onChange={switchSubTab}
            onKeyDown={handleTabListKeyDown}
            options={[
              {
                id: 'customers',
                label: (
                  <>
                    <span className="sm:hidden">Pelanggan</span>
                    <span className="hidden sm:inline">{`Pelanggan (${customers.length})`}</span>
                  </>
                ),
              },
              {
                id: 'subscriptions',
                label: (
                  <>
                    <span className="sm:hidden">{`Langganan${pendingSubs.length ? ` (${pendingSubs.length})` : ''}`}</span>
                    <span className="hidden sm:inline">{`Langganan (${pendingSubs.length})`}</span>
                  </>
                ),
              },
              { id: 'analytics', label: 'Prediksi' },
            ]}
          />
        </div>
      </div>

      {/* TAB 1: Buku Langganan Dapur — Shared Panel wrapper */}
      {subTab === 'customers' && (
        <CustomerDirectoryPanel
          customers={customers}
          filteredCustomers={filteredCustomers}
          quotaStats={quotaStats}
          query={query}
          setQuery={setQuery}
          custFilter={custFilter}
          setCustFilter={setCustFilter}
          onOpenProfile={setProfileCustomerId}
          onOpenEdit={openEditModal}
          onOpenAdd={openAddModal}
        />
      )}

      {subTab === 'subscriptions' && (
        <SubscriptionQueuePanel
          pendingSubs={pendingSubs}
          paymentsUnavailable={paymentsUnavailable}
          paymentLink={paymentLink}
          proof={proof}
          busySubId={busySubId}
          onOpenProof={(id) => {
            setProofError(false);
            setProofId(id);
          }}
          onRequestApprove={(sub) => {
            setDecisionError('');
            setManualBankChecked(false);
            setApproval(sub);
          }}
          onRequestReject={(sub) => {
            setReason('');
            setAllowReupload(Boolean(sub.has_proof && !isPreviewMode));
            setDecisionError('');
            setRejectSubTarget(sub);
          }}
          onRetryLoad={onRetryLoad}
        />
      )}

      {subTab === 'analytics' && (
        <div className="cust-analytics-scope cust-enter">
          <Suspense
            fallback={
              <div className="p-6 text-sm text-[#5c473e]" role="status">
                Memuat grafik prediksi...
              </div>
            }
          >
            <AnalyticsDashboard isPreviewMode={isPreviewMode} />
          </Suspense>
        </div>
      )}

      <CustomerModals
        isPreviewMode={isPreviewMode}
        profileCustomer={profileCustomer}
        profileHistory={profileHistory}
        usedPercent={usedPercent}
        onCloseProfile={() => setProfileCustomerId(null)}
        onOpenEdit={openEditModal}
        formModalOpen={formModalOpen}
        editingCustomer={editingCustomer}
        savingCustomer={savingCustomer}
        customerFormError={customerFormError}
        fullName={fullName}
        setFullName={setFullName}
        phone={phone}
        setPhone={setPhone}
        dormCluster={dormCluster}
        setDormCluster={setDormCluster}
        roomDetail={roomDetail}
        setRoomDetail={setRoomDetail}
        dietaryNotes={dietaryNotes}
        setDietaryNotes={setDietaryNotes}
        allergens={allergens}
        setAllergens={setAllergens}
        onCloseForm={() => setFormModalOpen(false)}
        onSaveCustomer={handleSaveCustomer}
        proof={proof}
        paymentsUnavailable={paymentsUnavailable}
        proofError={proofError}
        setProofError={setProofError}
        onCloseProof={() => {
          document.getElementById(`payment-${proofId}`)?.scrollIntoView({ block: 'center' });
          setProofId(null);
          clearPaymentLink?.();
        }}
        approval={approval}
        approvalNeedsManualCheck={approvalNeedsManualCheck}
        rejectSubTarget={rejectSubTarget}
        changed={changed}
        busySubId={busySubId}
        decisionError={decisionError}
        manualBankChecked={manualBankChecked}
        setManualBankChecked={setManualBankChecked}
        reason={reason}
        setReason={setReason}
        allowReupload={allowReupload}
        setAllowReupload={setAllowReupload}
        onCloseApproval={() => setApproval(null)}
        onCloseReject={() => setRejectSubTarget(null)}
        onApproveSubscription={handleApproveSubscription}
        onConfirmRejectSubscription={handleConfirmRejectSubscription}
      />
    </div>
  );
}
