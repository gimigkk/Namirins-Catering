import React, { useMemo, useState } from 'react';
import { AdminHeader } from './AdminHeader.jsx';
import { AnalyticsDashboard } from './AnalyticsDashboard.jsx';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import { IconCheckCircle, IconPencil, IconPlus } from '../../components/Icons.jsx';
import { DietaryEditor } from '../../components/DietaryEditor.jsx';
import { DORM_BUILDINGS, formatWibDateTime } from '../../lib/wib.js';

export function CustomersAnalyticsPage({
  onBack,
  initialSubTab = 'customers',
  onChangeSubTab,
  customers,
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
  const [query, setQuery] = useState('');
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [customerFormError, setCustomerFormError] = useState('');
  const [busySubId, setBusySubId] = useState(null);
  const [proofId, setProofId] = useState(paymentLink);
  const [proofError, setProofError] = useState(false);
  const [reason, setReason] = useState('');
  const [allowReupload, setAllowReupload] = useState(false);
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

  const filteredCustomers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        c.dorm_cluster.toLowerCase().includes(q) ||
        (c.room_detail || '').toLowerCase().includes(q) ||
        c.phone.includes(q),
    );
  }, [customers, query]);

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
      <div className="surface-card p-5 space-y-3" aria-busy="true" role="status">
        <div className="h-6 w-48 bg-[#E2E9F3] rounded animate-pulse" />
        <div className="h-24 bg-[#f9ecdc] rounded-xl animate-pulse" />
        <p className="text-xs text-[#73554a]">Memuat data pelanggan dan prediksi dapur...</p>
      </div>
    );
  }

  if (uiState === 'error') {
    return (
      <div className="surface-card p-6 space-y-3" role="alert">
        <h1 className="text-lg font-extrabold text-[#351513]">Data pelanggan gagal dimuat</h1>
        <p className="text-sm text-[#73554a]">
          Gagal terhubung ke server untuk memuat data pelanggan.
        </p>
        {onRetryLoad && (
          <button type="button" onClick={onRetryLoad} className="btn-primary-blue">
            Muat Ulang Data
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <AdminHeader
          onBack={onBack}
          preview={isPreviewMode}
          subtitle="Direktori pelanggan aktif, persetujuan langganan, dan prediksi porsi dapur."
        >
          Pelanggan &amp; Prediksi
        </AdminHeader>

        {subTab === 'customers' && (
          <button type="button" onClick={openAddModal} className="btn-primary-blue text-xs">
            <IconPlus className="w-4 h-4" />
            Tambah Pelanggan
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1.5 md:flex-row md:items-center md:gap-2">
        {/* 3-tab Sub Navigation */}
        <div className="grid grid-cols-3 min-w-0 md:flex-1" role="tablist">
          {[
            { id: 'customers', label: `Pelanggan (${customers.length})` },
            { id: 'subscriptions', label: `Langganan (${pendingSubs.length})` },
            { id: 'analytics', label: 'Prediksi Dapur' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={subTab === tab.id}
              onClick={() => (onChangeSubTab ? onChangeSubTab(tab.id) : setSubTab(tab.id))}
              className="px-2"
            >
              {tab.label}
            </button>
          ))}
        </div>
        {subTab === 'customers' && (
          <div className="md:w-64 md:shrink-0 lg:w-72">
            <label htmlFor="customer-search" className="sr-only">
              Cari nama, asrama, atau nomor WhatsApp pelanggan
            </label>
            <input
              id="customer-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, asrama, atau WA"
              className="w-full min-h-[48px] md:min-h-[54px] px-4 rounded-2xl bg-white border border-[#ebd4b9] text-sm"
            />
          </div>
        )}
      </div>

      {/* TAB 1: Customer Directory */}
      {subTab === 'customers' && (
        <section className="space-y-3" aria-label="Daftar pelanggan">
          {filteredCustomers.length === 0 ? (
            <div className="surface-card p-6 text-center text-sm text-[#73554a]">
              {query.trim() ? `Tidak ada hasil untuk “${query.trim()}”.` : 'Belum ada pelanggan.'}
            </div>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2 list-none m-0 p-0">
              {filteredCustomers.map((cust) => (
                <li key={cust.id} className="surface-card p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={cust.full_name} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-[#351513] truncate">
                          {cust.full_name}
                        </p>
                        <p className="text-xs text-[#73554a] truncate">
                          {cust.room_detail}
                          {cust.phone ? `, ${cust.phone}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2.5 py-1 rounded-full bg-[#ffe6bf] text-[#791424] text-xs font-extrabold tabular-nums">
                        Sisa {cust.remaining_quota}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditModal(cust)}
                        aria-label={`Edit ${cust.full_name}`}
                        className="w-11 h-11 rounded-xl bg-[#fff5e8] hover:bg-[#DCE5F1] text-[#351513] inline-flex items-center justify-center"
                      >
                        <IconPencil className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-[#56332a]">
                    <span className="font-bold">{cust.package_name}</span>
                    {cust.dietary_notes ? `, ${cust.dietary_notes}` : ''}
                  </p>

                  {cust.allergens?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {cust.allergens.map((alg) => (
                        <span
                          key={alg}
                          className="px-2 py-0.5 rounded-md bg-[#FDECEC] text-[#C42424] text-[11px] font-bold"
                        >
                          Alergi: {alg}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* TAB 2: Pending Subscriptions Queue */}
      {subTab === 'subscriptions' && (
        <section className="space-y-3" aria-label="Antrean persetujuan langganan">
          {paymentLink && !paymentsUnavailable && !proof && (
            <p role="status" className="surface-card p-4 text-sm">
              Bukti ini sudah diproses atau tidak lagi tersedia dalam antrean.
            </p>
          )}
          {paymentsUnavailable ? (
            <div className="surface-card p-5" role="alert">
              <p>Pengajuan gagal dimuat. Periksa koneksimu.</p>
              <button className="btn-ghost mt-3" onClick={onRetryLoad}>Coba lagi</button>
            </div>
          ) : pendingSubs.length === 0 ? (
            <div className="surface-card p-6 text-center space-y-1">
              <p className="text-base font-extrabold text-[#351513]">
                Tidak ada pengajuan langganan menunggu
              </p>
              <p className="text-sm text-[#73554a]">
                Pengajuan paket baru dari Portal Mahasiswa atau WhatsApp akan muncul di sini.
              </p>
            </div>
          ) : (
            <ul className="space-y-3 list-none m-0 p-0">
              {[...pendingSubs].sort((a, b) =>
                Number(b.payment_status === 'SUBMITTED') - Number(a.payment_status === 'SUBMITTED')
              ).map((sub) => (
                <li key={sub.id} className="surface-card p-4 space-y-3" id={'payment-' + sub.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] text-[11px] font-extrabold">
                        {sub.payment_status === 'REJECTED' ? 'Menunggu unggahan ulang'
                          : sub.has_proof ? 'Bukti perlu diperiksa' : 'Belum ada bukti'}
                      </span>
                      <p className="mt-1.5 text-base font-extrabold text-[#351513]">
                        {sub.customer_name}
                      </p>
                      <p className="text-xs text-[#73554a]">
                        {[sub.dorm_cluster, sub.start_date && 'Mulai ' + sub.start_date].filter(Boolean).join(' · ') || 'Diajukan ' + formatWibDateTime(sub.created_at)}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-[#861826] tabular-nums shrink-0">
                      Rp{Number(sub.amount_idr ?? sub.price_idr).toLocaleString('id-ID')}
                    </p>
                  </div>

                  <p className="text-sm font-semibold text-[#56332a]">
                    {sub.package_name} ({sub.total_meals} porsi)
                  </p>
                  <div className="space-y-1 text-sm text-[#56332a] break-words">
                    {sub.reference_code && <p className="font-bold">{sub.reference_code} · {sub.payment_method === 'WA_MANUAL' ? 'WhatsApp' : 'QRIS'}</p>}
                    {sub.menu_preference_labels?.length > 0 && <p>Preferensi menu · {sub.menu_preference_labels.join(', ')}</p>}
                    {sub.customer_note && <p>Catatan · {sub.customer_note}</p>}
                    {sub.reject_reason && <p>Alasan unggah ulang · {sub.reject_reason}</p>}
                    {sub.has_proof && (
                      <button type="button" className="btn-ghost text-sm" onClick={() => {
                        setProofError(false);
                        setProofId(sub.id);
                      }}>
                        {sub.payment_status === 'REJECTED' ? 'Lihat bukti sebelumnya' : 'Periksa bukti pembayaran'}
                      </button>
                    )}
                    {sub.proof_uploaded_at && <p className="text-xs">Diunggah {formatWibDateTime(sub.proof_uploaded_at)}</p>}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busySubId === sub.id}
                      onClick={() => { setDecisionError(''); setApproval(sub); }}
                      className="btn-primary-blue text-xs flex-1"
                    >
                      <IconCheckCircle className="w-4 h-4" />
                      {busySubId === sub.id
                        ? 'Memproses...'
                        : `Setujui & Jadwalkan ${sub.total_meals} Porsi`}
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
                      className="btn-ghost text-xs"
                    >
                      Tolak
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {subTab === 'analytics' && <AnalyticsDashboard />}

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
            <label htmlFor="new-cust-name" className="block text-xs font-bold text-[#56332a] mb-1">
              Nama Lengkap
            </label>
            <input
              id="new-cust-name"
              type="text"
              required
              placeholder="Nama mahasiswa"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
            />
          </div>

          <div>
            <label htmlFor="new-cust-phone" className="block text-xs font-bold text-[#56332a] mb-1">
              Nomor WhatsApp {!editingCustomer ? '' : '(Opsional)'}
            </label>
            <input
              id="new-cust-phone"
              type="tel"
              required={!editingCustomer}
              placeholder="0812xxxxxxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-cust-cluster" className="block text-xs font-bold text-[#56332a] mb-1">
                Gedung / Klaster
              </label>
              <select
                id="new-cust-cluster"
                value={dormCluster}
                onChange={(e) => setDormCluster(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm bg-white"
              >
                {!DORM_BUILDINGS.includes(dormCluster) && dormCluster && (
                  <option value={dormCluster}>{dormCluster}</option>
                )}
                {DORM_BUILDINGS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-cust-room" className="block text-xs font-bold text-[#56332a] mb-1">
                Lorong / Kamar / Loker
              </label>
              <input
                id="new-cust-room"
                type="text"
                placeholder="Contoh: Lorong 2, Kamar 22, Loker 2"
                value={roomDetail}
                onChange={(e) => setRoomDetail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
            </div>
          </div>

          <DietaryEditor notes={dietaryNotes} allergens={allergens}
            onNotes={setDietaryNotes} onAllergens={setAllergens} />

          {customerFormError && (
            <div className="p-3 rounded-xl bg-[#FDECEC] border border-[#F5C2C2] text-xs font-bold text-[#C42424]" role="alert">
              {customerFormError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={savingCustomer}
              onClick={() => setFormModalOpen(false)}
              className="btn-ghost"
            >
              Batal
            </button>
            <button type="submit" disabled={savingCustomer} className="btn-primary-blue">
              {savingCustomer
                ? 'Menyimpan...'
                : editingCustomer
                  ? 'Simpan Perubahan'
                  : 'Simpan Pelanggan'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(proof) && !paymentsUnavailable} onClose={() => {
        document.getElementById('payment-' + proofId)?.scrollIntoView({ block: 'center' });
        setProofId(null);
        clearPaymentLink?.();
      }}
        title="Bukti pembayaran" subtitle={proof?.customer_name}>
        {proof && (
          <div className="space-y-3">
            <p className="text-sm font-bold">{proof.reference_code} · Rp{Number(proof.amount_idr ?? proof.price_idr).toLocaleString('id-ID')}</p>
            <p className="text-sm">Cocokkan nominal dan waktu transaksi dengan mutasi pembayaran sebelum menyetujui.</p>
            {proofError || isPreviewMode ? (
              <p role="alert">Gambar tidak tersedia. Tutup dan coba lagi setelah memuat ulang data.</p>
            ) : (
              <a className="block" href={'/api/v1/admin/subscriptions/' + proof.id + '/proof'}
                target="_blank" rel="noreferrer">
                <img className="w-full max-h-[50dvh] object-contain" alt="Bukti pembayaran pelanggan"
                  key={proof.proof_uploaded_at} onError={() => setProofError(true)}
                  src={'/api/v1/admin/subscriptions/' + proof.id + '/proof'} />
                <span className="block text-center mt-2 underline">Buka ukuran penuh</span>
              </a>
            )}
          </div>
        )}
      </Modal>

      <Modal open={Boolean(approval)} title="Konfirmasi pembayaran"
        onClose={() => !busySubId && setApproval(null)} subtitle={approval?.customer_name}>
        {approval && (
          <div className="space-y-4 text-sm">
            <p className="font-bold">{approval.package_name} · Rp{Number(approval.amount_idr ?? approval.price_idr).toLocaleString('id-ID')}</p>
            <p>{approval.payment_status === 'SUBMITTED' && approval.has_proof
              ? 'Pastikan pembayaran sudah masuk dan sesuai dengan bukti pelanggan.'
              : 'Belum ada bukti baru untuk diperiksa. Lanjutkan hanya jika pembayaran sudah dikonfirmasi secara manual.'}</p>
            {changed && <p role="alert">Data berubah. Tutup dan periksa kembali pengajuan ini.</p>}
            {decisionError && <p role="alert">{decisionError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn-ghost" disabled={Boolean(busySubId)}
                onClick={() => setApproval(null)}>Batal</button>
              <button type="button" className="btn-primary-blue" disabled={Boolean(busySubId || changed || paymentsUnavailable)}
                onClick={() => handleApproveSubscription(approval.id)}>
                {busySubId ? 'Menyimpan…' : 'Aktifkan ' + approval.total_meals + ' porsi'}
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
          <p className="text-sm text-[#56332a]">
            {allowReupload ? 'Pesanan tetap terbuka. Pelanggan bisa mengirim bukti baru melalui checkout.'
              : 'Pesanan akan dibatalkan dan tidak ada porsi yang dijadwalkan.'}
          </p>
          {rejectSubTarget?.has_proof && !isPreviewMode && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={allowReupload} disabled={Boolean(busySubId)}
                onChange={(event) => setAllowReupload(event.target.checked)} />
              Izinkan unggah ulang
            </label>
          )}
          <label className="block text-sm font-bold">
            Alasan {allowReupload ? 'untuk pelanggan' : '(opsional)'}
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300}
              className="mt-2 block w-full rounded-xl border p-3 font-normal" rows={3} />
          </label>
          {changed && <p role="alert">Data berubah. Tutup dan periksa kembali pengajuan ini.</p>}
          {decisionError && <p role="alert">{decisionError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(busySubId)}
              onClick={() => setRejectSubTarget(null)}
              className="btn-ghost"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={Boolean(busySubId || changed || paymentsUnavailable) || (allowReupload && !reason.trim())}
              onClick={handleConfirmRejectSubscription}
              className="btn-primary-red text-sm"
            >
              {busySubId ? 'Menyimpan…' : allowReupload ? 'Minta bukti baru' : 'Ya, Tolak Pengajuan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
