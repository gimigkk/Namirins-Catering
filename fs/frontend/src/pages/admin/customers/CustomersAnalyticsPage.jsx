import React, { useEffect, useMemo, useState } from 'react';
import { FileCheck2, Search } from 'lucide-react';
import './CustomersAnalyticsPage.css';
import { AdminHeader } from '../AdminHeader.jsx';
import { AnalyticsDashboard } from './analytics/AnalyticsDashboard.jsx';
import { Avatar } from '../../../components/Avatar.jsx';
import { DietaryBadges } from '../../../components/DietaryBadges.jsx';
import { Modal } from '../../../components/Modal.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/Select.jsx';
import { IconPencil, IconPlus, IconWhatsApp } from '../../../components/Icons.jsx';
import { DietaryEditor } from '../../../components/DietaryEditor.jsx';
import { DORM_BUILDINGS, formatWibDateTime } from '../../../lib/wib.js';

const DELIVERY_STATUS_META = {
  SCHEDULED: { label: 'Dimasak', cls: 'bg-[#f4f4f4] text-[#5c4338]' },
  DELIVERED: { label: 'Terkirim', cls: 'bg-[#eef7f1] text-[#2f6849]' },
  SKIPPED: { label: 'Skip', cls: 'bg-[#fbf1dd] text-[#8a4b08]' },
  CANCELLED: { label: 'Batal', cls: 'bg-[#fae9e7] text-[#9e1c14]' },
};

function formatShortDeliveryDate(dateIso) {
  if (!dateIso) return '—';
  const parsed = new Date(`${dateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateIso;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
}

function waHrefForPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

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

  return (
    <div className="cust-page">
      {/* Header: single-line title left, primary CTA right */}
      <div className="cust-top">
        <AdminHeader preview={isPreviewMode}>Pelanggan</AdminHeader>

        {subTab === 'customers' && (
          <button type="button" onClick={openAddModal} className="btn-primary-blue cust-add-btn text-xs">
            <IconPlus className="w-4 h-4" />
            <span>Tambah Pelanggan</span>
          </button>
        )}
      </div>

      {/* Compact Segmented Tab Switch + Inline Meal-Health Pulse Bar */}
      <div className="cust-nav-row">
        <SegmentedControl
          mode="tabs"
          ariaLabel="Bagian pelanggan dan prediksi"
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

        {subTab === 'customers' && (
          <div className="cust-pulse" aria-label="Ringkasan status kuota pelanggan">
            <div className="cust-pulse-meter-wrap">
              <div className="cust-pulse-bar" aria-hidden="true">
                {quotaStats.healthy > 0 && (
                  <span
                    className="cust-pulse-seg"
                    data-tone="ok"
                    style={{ width: `${(quotaStats.healthy / totalCustomers) * 100}%` }}
                  />
                )}
                {quotaStats.low > 0 && (
                  <span
                    className="cust-pulse-seg"
                    data-tone="low"
                    style={{ width: `${(quotaStats.low / totalCustomers) * 100}%` }}
                  />
                )}
                {quotaStats.exhausted > 0 && (
                  <span
                    className="cust-pulse-seg"
                    data-tone="out"
                    style={{ width: `${(quotaStats.exhausted / totalCustomers) * 100}%` }}
                  />
                )}
              </div>
              <span className="cust-pulse-text">
                {quotaStats.active} aktif
                {quotaStats.low > 0 ? ` · ${quotaStats.low} hampir habis` : ''}
                {quotaStats.exhausted > 0 ? ` · ${quotaStats.exhausted} habis` : ''}
              </span>
            </div>

            <button
              type="button"
              onClick={() => switchSubTab('subscriptions')}
              className="cust-pending-jump"
              data-alert={pendingSubs.length > 0 ? 'true' : 'false'}
            >
              {pendingSubs.length > 0 ? `${pendingSubs.length} menunggu bayar` : '0 menunggu bayar'}
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: Buku Langganan Dapur — Shared Panel wrapper */}
      {subTab === 'customers' && (
        <Panel
          ariaLabel="Daftar pelanggan"
          className="cust-enter"
          toolbar={
            <div className="cust-toolbar">
              <div className="cust-chips">
                <SegmentedControl
                  mode="group"
                  size="sm"
                  ariaLabel="Filter pelanggan"
                  value={custFilter}
                  onChange={setCustFilter}
                  options={[
                    { id: 'all', label: `Semua (${customers.length})` },
                    { id: 'allergy', label: `Alergi (${quotaStats.allergy})`, tone: 'danger' },
                    { id: 'low', label: `Sisa ≤ 3 (${quotaStats.low})` },
                    { id: 'exhausted', label: `Habis (${quotaStats.exhausted})` },
                  ]}
                />

                {(custFilter !== 'all' || query.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustFilter('all');
                      setQuery('');
                    }}
                    className="cust-reset-btn"
                  >
                    Reset
                  </button>
                )}
              </div>

              <div className="cust-search-wrap">
                <label htmlFor="customer-search" className="sr-only">
                  Cari nama, asrama, alergi, atau nomor WhatsApp pelanggan
                </label>
                <Search className="cust-search-icon" aria-hidden="true" />
                <input
                  id="customer-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cari nama, kamar, WA..."
                  className="cust-search-input"
                />
              </div>
            </div>
          }
        >
            {filteredCustomers.length === 0 ? (
              <div className="cust-empty">
                <p className="text-sm font-semibold text-[#361413]">
                  {query.trim() || custFilter !== 'all'
                    ? 'Tidak ada pelanggan sesuai filter.'
                    : 'Belum ada pelanggan.'}
                </p>
                {(custFilter !== 'all' || query.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustFilter('all');
                      setQuery('');
                    }}
                    className="cust-reset-btn"
                  >
                    Reset filter
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="cust-ledger-head" aria-hidden="true">
                  <span>Pelanggan</span>
                  <span>Kamar / WA</span>
                  <span>Paket &amp; Catatan</span>
                  <span className="text-right">Sisa Porsi</span>
                  <span />
                </div>

                <ul className="cust-ledger-list">
                  {filteredCustomers.map((cust) => {
                    const quota = cust.remaining_quota ?? 0;
                    const tone = quota <= 0 ? 'out' : quota <= 3 ? 'low' : 'ok';
                    const totalTicks = 8;
                    const filledTicks = quota <= 0
                      ? 0
                      : Math.max(1, Math.min(totalTicks, Math.round((quota / quotaStats.maxQuota) * totalTicks)));
                    return (
                      <li key={cust.id} className="cust-ledger-item">
                        <div className="cust-ledger-row">
                          <button
                            type="button"
                            onClick={() => setProfileCustomerId(cust.id)}
                            className="cust-ledger-main"
                          >
                            <div className="cust-ledger-identity">
                              <Avatar name={cust.full_name} size="md" />
                              <div className="min-w-0 flex-1 grid gap-0.5">
                                <span className="cust-name-line">
                                  <span className="cust-name">{cust.full_name}</span>
                                  <span className="cust-mobile-badge">
                                    <DietaryBadges allergens={cust.allergens} dietaryNotes={cust.dietary_notes} />
                                  </span>
                                </span>
                                <span className="cust-sub-mobile">
                                  {cust.room_detail} · {String(cust.package_name || '').replace(/^Paket\s+/i, '')}
                                </span>
                              </div>
                            </div>

                            <div className="cust-col-room">
                              <span className="cust-room-main">{cust.room_detail}</span>
                              {cust.phone && <span className="cust-room-phone">{cust.phone}</span>}
                            </div>

                            <div className="cust-col-pkg">
                              <span className="cust-pkg-name">{cust.package_name}</span>
                              <DietaryBadges allergens={cust.allergens} dietaryNotes={cust.dietary_notes} />
                            </div>
                          </button>

                          <div className="cust-ledger-right">
                            <div
                              className="cust-punch-col"
                              title={`Sisa ${quota} porsi`}
                              aria-label={`Sisa ${quota} porsi`}
                            >
                              <span className="cust-quota-label" data-tone={tone}>
                                {quota <= 0 ? 'Habis' : `Sisa ${quota}`}
                              </span>
                              <span className="cust-punch-ticks" aria-hidden="true">
                                {Array.from({ length: totalTicks }, (_, idx) => (
                                  <span
                                    key={idx}
                                    className="cust-punch-tick"
                                    data-filled={idx < filledTicks ? 'true' : 'false'}
                                    data-tone={tone}
                                  />
                                ))}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => openEditModal(cust)}
                              aria-label={`Edit ${cust.full_name}`}
                              className="cust-edit-btn"
                            >
                              <IconPencil className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
        </Panel>
      )}

      {/* TAB 2: Receipt Verification Tray (red-tinted when pending payments exist; flat for multi-card stack) */}
      {subTab === 'subscriptions' && (
        <Panel
          className="cust-enter"
          tone={pendingSubs.length > 0 ? 'danger' : 'default'}
          nested={paymentsUnavailable || pendingSubs.length === 0}
          ariaLabel="Antrean persetujuan langganan"
          title={
            pendingSubs.length > 0
              ? `${pendingSubs.length} Pengajuan Menunggu Verifikasi`
              : 'Verifikasi Langganan'
          }
          toolbar={
            paymentLink && !paymentsUnavailable && !proof ? (
              <p role="status" className="rounded-2xl bg-[#ffffff] border border-[#e5e5e5] p-4 text-sm text-[#563127]">
                Bukti ini sudah diproses atau tidak lagi tersedia dalam antrean.
              </p>
            ) : null
          }
        >
          {paymentsUnavailable ? (
            <div className="cust-empty" role="alert">
              <p className="text-sm text-[#361413]">Pengajuan gagal dimuat. Periksa koneksimu.</p>
              <button className="btn-ghost mt-2 min-h-[44px]" onClick={onRetryLoad}>Coba lagi</button>
            </div>
          ) : pendingSubs.length === 0 ? (
            <div className="cust-empty">
              <p className="kpi-serif text-lg font-bold text-[#361413]">
                Tidak ada pengajuan langganan menunggu
              </p>
              <p className="text-sm text-[#755347] max-w-[46ch]">
                Pengajuan paket baru dari Portal Mahasiswa atau WhatsApp akan muncul di sini.
              </p>
            </div>
          ) : (
            <ul className="cust-sub-grid">
              {[...pendingSubs].sort((a, b) =>
                Number(b.payment_status === 'SUBMITTED') - Number(a.payment_status === 'SUBMITTED'),
              ).map((sub) => {
                const statusBadge = sub.payment_status === 'REJECTED'
                  ? { label: 'Menunggu unggahan ulang', cls: 'bg-[#fef2f2] text-[#b42318] border-[#f5c2be]' }
                  : sub.has_proof
                    ? { label: 'Bukti siap diperiksa', cls: 'bg-[#eef7f1] text-[#2f6849] border-[#c8dfd0]' }
                    : { label: 'Belum ada bukti', cls: 'bg-[#fef6e4] text-[#8a4b08] border-[#e0e0e0]' };

                return (
                  <li key={sub.id} className="cust-sub-card" id={`payment-${sub.id}`}>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                      {sub.reference_code && (
                        <span className="text-xs font-semibold text-[#755347] tabular-nums">
                          {sub.reference_code}
                        </span>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#e5e5e5] bg-[#f5f5f5] p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-base font-extrabold text-[#361413] truncate">
                            {sub.customer_name}
                          </p>
                          <p className="text-xs text-[#755347] mt-0.5">
                            {[sub.dorm_cluster, sub.start_date && `Mulai ${sub.start_date}`]
                              .filter(Boolean)
                              .join(' · ') || `Diajukan ${formatWibDateTime(sub.created_at)}`}
                          </p>
                        </div>
                        <p className="kpi-serif text-xl font-bold text-[#821422] shrink-0">
                          Rp{Number(sub.amount_idr ?? sub.price_idr).toLocaleString('id-ID')}
                        </p>
                      </div>

                      <div className="border-t border-dashed border-[#cccccc] pt-2.5 grid grid-cols-2 gap-y-1.5 text-xs">
                        <span className="text-[#755347]">Paket</span>
                        <span className="text-right font-semibold text-[#361413]">{sub.package_name}</span>
                        <span className="text-[#755347]">Jumlah porsi</span>
                        <span className="text-right font-semibold text-[#361413] tabular-nums">{sub.total_meals} porsi</span>
                        <span className="text-[#755347]">Metode</span>
                        <span className="text-right font-semibold text-[#361413]">
                          {sub.payment_method === 'WA_MANUAL' ? 'WhatsApp' : 'QRIS'}
                        </span>
                      </div>

                      {(sub.menu_preference_labels?.length > 0 || sub.customer_note || sub.reject_reason) && (
                        <div className="border-t border-[#e5e5e5] pt-2 space-y-1 text-xs text-[#563127] break-words">
                          {sub.menu_preference_labels?.length > 0 && (
                            <p>Preferensi menu: {sub.menu_preference_labels.join(', ')}</p>
                          )}
                          {sub.customer_note && <p>Catatan: {sub.customer_note}</p>}
                          {sub.reject_reason && <p>Alasan unggah ulang: {sub.reject_reason}</p>}
                        </div>
                      )}

                      {sub.has_proof && (
                        <button
                          type="button"
                          onClick={() => {
                            setProofError(false);
                            setProofId(sub.id);
                          }}
                          className="w-full min-h-[42px] mt-1 px-3 rounded-xl border border-[#e5e5e5] bg-[#ffffff] hover:bg-[#f7f7f7] text-xs font-bold text-[#361413] flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="inline-flex items-center gap-2">
                            <FileCheck2 className="w-4 h-4 text-[#2f6849]" aria-hidden="true" />
                            {sub.payment_status === 'REJECTED' ? 'Lihat bukti sebelumnya' : 'Periksa bukti transfer'}
                          </span>
                          <span className="text-[#821422]">Buka →</span>
                        </button>
                      )}
                      {sub.proof_uploaded_at && (
                        <p className="text-[11px] text-[#755347] tabular-nums">
                          Diunggah {formatWibDateTime(sub.proof_uploaded_at)}
                        </p>
                      )}
                    </div>

                    <div className="cust-sub-actions">
                      <button
                        type="button"
                        disabled={busySubId === sub.id}
                        onClick={() => {
                          setDecisionError('');
                          setManualBankChecked(false);
                          setApproval(sub);
                        }}
                        className="btn-primary-blue text-xs min-h-[44px]"
                      >
                        {busySubId === sub.id
                          ? 'Memproses...'
                          : `Aktifkan ${sub.total_meals} Porsi`}
                      </button>
                      <button
                        type="button"
                        disabled={busySubId === sub.id}
                        onClick={() => {
                          setReason('');
                          setAllowReupload(Boolean(sub.has_proof && !isPreviewMode));
                          setDecisionError('');
                          setRejectSubTarget(sub);
                        }}
                        className="btn-ghost text-xs min-h-[44px] px-4"
                      >
                        Tolak
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      )}

      {subTab === 'analytics' && (
        <div className="cust-analytics-scope cust-enter">
          <AnalyticsDashboard isPreviewMode={isPreviewMode} />
        </div>
      )}

      {/* Customer Quota Profile Drawer (W2-14 + Miron User Pick #5) */}
      <Modal
        open={Boolean(profileCustomer)}
        onClose={() => setProfileCustomerId(null)}
        title={profileCustomer?.full_name || 'Profil pelanggan'}
        subtitle={profileCustomer?.room_detail || ''}
      >
        {profileCustomer && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={profileCustomer.full_name} size="md" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#361413] truncate">
                    {profileCustomer.package_name}
                  </p>
                  <p className="text-xs text-[#755347] tabular-nums truncate">
                    {profileCustomer.phone || 'Nomor WA belum diisi'}
                  </p>
                </div>
              </div>
              {waHrefForPhone(profileCustomer.phone) && (
                <a
                  href={waHrefForPhone(profileCustomer.phone)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-dark-pill text-xs min-h-[44px] px-3.5 no-underline shrink-0 inline-flex items-center gap-1.5"
                >
                  <IconWhatsApp className="w-4 h-4" />
                  WA
                </a>
              )}
            </div>

            <DietaryBadges
              allergens={profileCustomer.allergens}
              dietaryNotes={profileCustomer.dietary_notes}
            />

            {/* 3-Column Hairline Stat Strip (Miron) */}
            <div className="grid grid-cols-3 divide-x divide-[#e5e5e5] rounded-[12px] border border-[#e5e5e5] bg-[#ffffff] overflow-hidden">
              <div className="p-3 text-center">
                <span className="block text-[11px] font-medium text-[#7c6a60]">Sisa</span>
                <span className="kpi-num block text-2xl font-semibold text-[#821422] mt-0.5">
                  {profileHistory.scheduled}
                </span>
              </div>
              <div className="p-3 text-center">
                <span className="block text-[11px] font-medium text-[#7c6a60]">Terkirim</span>
                <span className="kpi-num block text-2xl font-semibold text-[#241715] mt-0.5">
                  {profileHistory.delivered}
                </span>
              </div>
              <div className="p-3 text-center">
                <span className="block text-[11px] font-medium text-[#7c6a60]">Skip</span>
                <span className="kpi-num block text-2xl font-semibold text-[#8a4b08] mt-0.5">
                  {profileHistory.skipped}
                </span>
              </div>
            </div>

            {/* Segmented Quota Bar (W2-14) */}
            <div className="space-y-2 rounded-2xl border border-[#e5e5e5] bg-white p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-[#563127] tabular-nums">
                  <strong>{profileHistory.used}</strong> dari {profileHistory.total} porsi tercatat terpakai
                </span>
                <span className="kpi-serif text-lg font-bold text-[#361413]">{usedPercent}%</span>
              </div>
              <div
                className="h-3 w-full rounded-full bg-[#e5e5e5] overflow-hidden flex"
                role="progressbar"
                aria-label="Penggunaan kuota porsi"
                aria-valuenow={usedPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                {profileHistory.delivered > 0 && (
                  <div
                    style={{ width: `${(profileHistory.delivered / profileHistory.total) * 100}%` }}
                    className="h-full bg-[#5a1216]"
                  />
                )}
                {profileHistory.skipped > 0 && (
                  <div
                    style={{ width: `${(profileHistory.skipped / profileHistory.total) * 100}%` }}
                    className="h-full bg-[#d99b26]"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#755347]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[#5a1216]" aria-hidden="true" />
                  Terkirim
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[#d99b26]" aria-hidden="true" />
                  Skip
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-[#e5e5e5]" aria-hidden="true" />
                  Sisa
                </span>
              </div>
            </div>

            {/* Delivery History Feed (Miron) */}
            <div className="space-y-2">
              <p className="panel-heading">Jadwal &amp; Riwayat Terbaru</p>
              {profileHistory.rows.length === 0 ? (
                <p className="text-xs text-[#755347]">Belum ada jadwal pengantaran yang dimuat.</p>
              ) : (
                <ul className="divide-y divide-[#e6e6e6] rounded-2xl border border-[#e5e5e5] bg-white list-none m-0 p-0 max-h-[220px] overflow-y-auto">
                  {profileHistory.rows.map((row) => {
                    const meta = DELIVERY_STATUS_META[row.status] || DELIVERY_STATUS_META.SCHEDULED;
                    return (
                      <li key={row.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#241715] tabular-nums">
                          {formatShortDeliveryDate(row.delivery_date)} · {row.session === 'morning' ? 'Pagi' : 'Sore'}
                        </span>
                        <span className={`inline-flex items-center rounded-[4px] px-2 py-0.5 text-[11px] font-semibold ${meta.cls}`}>
                          {meta.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setProfileCustomerId(null)}
                className="btn-ghost min-h-[44px]"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetCust = profileCustomer;
                  setProfileCustomerId(null);
                  openEditModal(targetCust);
                }}
                className="btn-primary-blue text-sm min-h-[44px]"
              >
                <IconPencil className="w-4 h-4" />
                Edit Profil
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Customer Modal */}
      <Modal
        open={formModalOpen}
        onClose={() => !savingCustomer && setFormModalOpen(false)}
        title={editingCustomer ? `Edit ${editingCustomer.full_name}` : 'Daftarkan Pelanggan Baru'}
        subtitle={
          editingCustomer
            ? 'Perbarui data kamar, nomor WhatsApp, dan pantangan alergi.'
            : 'Tambahkan pelanggan WhatsApp secara manual ke direktori dapur.'
        }
      >
        <form onSubmit={handleSaveCustomer} className="space-y-3.5">
          <div>
            <label htmlFor="new-cust-name" className="block text-xs font-bold text-[#563127] mb-1">
              Nama Lengkap
            </label>
            <input
              id="new-cust-name"
              type="text"
              required
              placeholder="Nama mahasiswa"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d6d6d6] text-sm"
            />
          </div>

          <div>
            <label htmlFor="new-cust-phone" className="block text-xs font-bold text-[#563127] mb-1">
              Nomor WhatsApp {!editingCustomer ? '' : '(Opsional)'}
            </label>
            <input
              id="new-cust-phone"
              type="tel"
              required={!editingCustomer}
              placeholder="0812xxxxxxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d6d6d6] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-cust-cluster" className="block text-xs font-bold text-[#563127] mb-1">
                Gedung / Klaster
              </label>
              <Select value={dormCluster || undefined} onValueChange={setDormCluster}>
                <SelectTrigger id="new-cust-cluster">
                  <SelectValue placeholder="Pilih gedung / klaster" />
                </SelectTrigger>
                <SelectContent>
                  {!DORM_BUILDINGS.includes(dormCluster) && dormCluster && (
                    <SelectItem value={dormCluster}>{dormCluster}</SelectItem>
                  )}
                  {DORM_BUILDINGS.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label htmlFor="new-cust-room" className="block text-xs font-bold text-[#563127] mb-1">
                Lorong / Kamar / Loker
              </label>
              <input
                id="new-cust-room"
                type="text"
                placeholder="Contoh: Lorong 2, Kamar 22, Loker 2"
                value={roomDetail}
                onChange={(e) => setRoomDetail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d6d6d6] text-sm"
              />
            </div>
          </div>

          <DietaryEditor
            notes={dietaryNotes}
            allergens={allergens}
            onNotes={setDietaryNotes}
            onAllergens={setAllergens}
          />

          {customerFormError && (
            <div className="p-3 rounded-xl bg-[#fef2f2] border border-[#f5c2be] text-xs font-bold text-[#b42318]" role="alert">
              {customerFormError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingCustomer}
              onClick={() => setFormModalOpen(false)}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button type="submit" disabled={savingCustomer} className="btn-primary-blue min-h-[44px]">
              {savingCustomer
                ? 'Menyimpan...'
                : editingCustomer
                  ? 'Simpan Perubahan'
                  : 'Simpan Pelanggan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Proof Modal */}
      <Modal
        open={Boolean(proof) && !paymentsUnavailable}
        onClose={() => {
          document.getElementById(`payment-${proofId}`)?.scrollIntoView({ block: 'center' });
          setProofId(null);
          clearPaymentLink?.();
        }}
        title="Bukti pembayaran"
        subtitle={proof?.customer_name}
      >
        {proof && (
          <div className="space-y-3">
            <p className="text-sm font-bold tabular-nums">
              {proof.reference_code} · Rp{Number(proof.amount_idr ?? proof.price_idr).toLocaleString('id-ID')}
            </p>
            <p className="text-sm text-[#563127]">
              Cocokkan nominal dan waktu transaksi dengan mutasi pembayaran sebelum menyetujui.
            </p>
            {proofError || isPreviewMode ? (
              <p role="alert" className="text-sm text-[#b42318]">
                Gambar tidak tersedia. Tutup dan coba lagi setelah memuat ulang data.
              </p>
            ) : (
              <a
                className="block"
                href={`/api/v1/admin/subscriptions/${proof.id}/proof`}
                target="_blank"
                rel="noreferrer"
              >
                <img
                  className="w-full max-h-[50dvh] object-contain rounded-xl border border-[#e5e5e5]"
                  alt="Bukti pembayaran pelanggan"
                  key={proof.proof_uploaded_at}
                  onError={() => setProofError(true)}
                  src={`/api/v1/admin/subscriptions/${proof.id}/proof`}
                />
                <span className="block text-center mt-2 underline font-semibold text-[#821422]">
                  Buka ukuran penuh
                </span>
              </a>
            )}
          </div>
        )}
      </Modal>

      {/* Approval Confirmation Modal (with manual-bank checkbox guard when proof missing) */}
      <Modal
        open={Boolean(approval)}
        title="Konfirmasi pembayaran"
        onClose={() => !busySubId && setApproval(null)}
        subtitle={approval?.customer_name}
      >
        {approval && (
          <div className="space-y-4 text-sm">
            <div className="rounded-2xl border border-[#e5e5e5] bg-[#f5f5f5] p-3.5 space-y-1">
              <p className="font-bold text-[#361413]">
                {approval.package_name} · {approval.total_meals} porsi
              </p>
              <p className="kpi-serif text-xl font-bold text-[#821422]">
                Rp{Number(approval.amount_idr ?? approval.price_idr).toLocaleString('id-ID')}
              </p>
            </div>
            <p className="text-[#563127]">
              {!approvalNeedsManualCheck
                ? 'Pastikan pembayaran sudah masuk dan sesuai dengan bukti pelanggan.'
                : 'Belum ada bukti baru untuk diperiksa. Lanjutkan hanya jika mutasi bank sudah dicek secara manual.'}
            </p>
            {approvalNeedsManualCheck && (
              <label className="flex items-start gap-2.5 min-h-[44px] py-2 px-3 rounded-xl border border-[#e0e0e0] bg-[#fef6e4] text-xs font-semibold text-[#8a4b08] cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualBankChecked}
                  disabled={Boolean(busySubId)}
                  onChange={(e) => setManualBankChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#821422] shrink-0"
                />
                <span>Saya sudah cek mutasi bank / pembayaran masuk secara manual</span>
              </label>
            )}
            {changed && <p role="alert" className="text-xs font-bold text-[#b42318]">Data berubah. Tutup dan periksa kembali pengajuan ini.</p>}
            {decisionError && <p role="alert" className="text-xs font-bold text-[#b42318]">{decisionError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn-ghost min-h-[44px]"
                disabled={Boolean(busySubId)}
                onClick={() => setApproval(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn-primary-blue min-h-[44px]"
                disabled={
                  Boolean(busySubId || changed || paymentsUnavailable)
                  || (approvalNeedsManualCheck && !manualBankChecked)
                }
                onClick={() => handleApproveSubscription(approval.id)}
              >
                {busySubId ? 'Menyimpan…' : `Aktifkan ${approval.total_meals} porsi`}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Reject Subscription Confirmation Modal */}
      <Modal
        open={Boolean(rejectSubTarget)}
        onClose={() => !busySubId && setRejectSubTarget(null)}
        title={allowReupload ? 'Minta bukti baru?' : 'Tolak pengajuan langganan?'}
        subtitle={
          rejectSubTarget
            ? `${rejectSubTarget.customer_name}, ${rejectSubTarget.package_name}`
            : ''
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127]">
            {allowReupload
              ? 'Pesanan tetap terbuka. Pelanggan bisa mengirim bukti baru melalui checkout.'
              : 'Pesanan akan dibatalkan dan tidak ada porsi yang dijadwalkan.'}
          </p>
          {rejectSubTarget?.has_proof && !isPreviewMode && (
            <label className="flex items-center gap-2.5 min-h-[44px] text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={allowReupload}
                disabled={Boolean(busySubId)}
                onChange={(event) => setAllowReupload(event.target.checked)}
                className="w-4 h-4 accent-[#821422]"
              />
              Izinkan unggah ulang
            </label>
          )}
          <label className="block text-sm font-bold text-[#361413]">
            Alasan {allowReupload ? 'untuk pelanggan' : '(opsional)'}
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              className="mt-2 block w-full rounded-xl border border-[#d6d6d6] p-3 font-normal"
              rows={3}
            />
          </label>
          {changed && <p role="alert" className="text-xs font-bold text-[#b42318]">Data berubah. Tutup dan periksa kembali pengajuan ini.</p>}
          {decisionError && <p role="alert" className="text-xs font-bold text-[#b42318]">{decisionError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(busySubId)}
              onClick={() => setRejectSubTarget(null)}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={Boolean(busySubId || changed || paymentsUnavailable) || (allowReupload && !reason.trim())}
              onClick={handleConfirmRejectSubscription}
              className="btn-primary-red text-sm min-h-[44px]"
            >
              {busySubId ? 'Menyimpan…' : allowReupload ? 'Minta bukti baru' : 'Ya, Tolak Pengajuan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
