import React, { useMemo, useState } from 'react';
import { AnalyticsDashboard } from './AnalyticsDashboard.jsx';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import { IconCheckCircle, IconPencil, IconPlus } from '../../components/Icons.jsx';
import { CANONICAL_ALLERGENS } from '../../data/previewData.js';
import { DORM_BUILDINGS, formatWibDateTime } from '../../lib/wib.js';

export function CustomersAnalyticsPage({
  initialSubTab = 'customers',
  customers,
  pendingSubs,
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
  const [rejectSubTarget, setRejectSubTarget] = useState(null);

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

  function toggleAllergen(item) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  }

  async function handleSaveCustomer(e) {
    e.preventDefault();
    if (!fullName.trim()) return;
    if (!editingCustomer && !phone.trim()) return;
    setSavingCustomer(true);
    setCustomerFormError('');
    const payload = {
      full_name: fullName.trim(),
      phone: phone.trim(),
      dorm_cluster: dormCluster,
      room_detail: roomDetail.trim() || dormCluster,
      dietary_notes: dietaryNotes.trim(),
      allergens,
    };
    try {
      if (editingCustomer) {
        await onEditCustomer(editingCustomer.id, payload);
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
    } finally {
      setBusySubId(null);
    }
  }

  async function handleConfirmRejectSubscription() {
    if (!rejectSubTarget) return;
    setBusySubId(rejectSubTarget.id);
    try {
      await onRejectSub(rejectSubTarget.id);
      setRejectSubTarget(null);
    } finally {
      setBusySubId(null);
    }
  }

  if (uiState === 'loading') {
    return (
      <div className="surface-card p-5 space-y-3" aria-busy="true" role="status">
        <div className="h-6 w-48 bg-[#E2E9F3] rounded animate-pulse" />
        <div className="h-24 bg-[#EDF2F8] rounded-xl animate-pulse" />
        <p className="text-xs text-[#526071]">Memuat data pelanggan dan prediksi dapur...</p>
      </div>
    );
  }

  if (uiState === 'error') {
    return (
      <div className="surface-card p-6 space-y-3" role="alert">
        <h1 className="text-lg font-extrabold text-[#111827]">Data pelanggan gagal dimuat</h1>
        <p className="text-sm text-[#526071]">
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
      <header className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[24px] sm:text-[32px] font-extrabold text-[#111827] leading-[1.1] tracking-[-0.025em]">
              Pelanggan &amp; Prediksi
            </h1>
            {isPreviewMode && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E6EDF6] text-[#334155] text-[11px] font-bold">
                Data Pratinjau
              </span>
            )}
          </div>
          <p className="mt-1 text-xs font-semibold text-[#526071]">
            Direktori pelanggan aktif, persetujuan langganan, dan prediksi porsi dapur.
          </p>
        </div>

        {subTab === 'customers' && (
          <button type="button" onClick={openAddModal} className="btn-primary-blue text-xs">
            <IconPlus className="w-4 h-4" />
            Tambah Pelanggan
          </button>
        )}
      </header>

      {/* 3-tab Sub Navigation */}
      <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px] bg-white border border-[#DFE6EF]" role="tablist">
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
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[44px] px-2 rounded-[12px] text-xs font-extrabold transition-colors ${
              subTab === tab.id
                ? 'bg-[#141A24] text-white'
                : 'text-[#526071] hover:text-[#111827]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Customer Directory */}
      {subTab === 'customers' && (
        <section className="space-y-3" aria-label="Daftar pelanggan">
          <div>
            <label htmlFor="customer-search" className="sr-only">
              Cari nama, asrama, atau nomor WhatsApp pelanggan
            </label>
            <input
              id="customer-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama pelanggan, asrama, atau nomor WA..."
              className="w-full min-h-[48px] px-4 rounded-2xl bg-white border border-[#DFE6EF] text-sm"
            />
          </div>

          {filteredCustomers.length === 0 ? (
            <div className="surface-card p-6 text-center text-sm text-[#526071]">
              Tidak ada pelanggan yang cocok dengan pencarian &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-3 list-none m-0 p-0">
              {filteredCustomers.map((cust) => (
                <li key={cust.id} className="surface-card p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={cust.full_name} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-[#111827] truncate">
                          {cust.full_name}
                        </p>
                        <p className="text-xs text-[#526071] truncate">
                          {cust.room_detail}
                          {cust.phone ? ` · ${cust.phone}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2.5 py-1 rounded-full bg-[#E8F0FE] text-[#0F47B5] text-xs font-extrabold tabular-nums">
                        Sisa {cust.remaining_quota}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditModal(cust)}
                        aria-label={`Edit ${cust.full_name}`}
                        className="w-11 h-11 rounded-xl bg-[#F1F5FA] hover:bg-[#DCE5F1] text-[#111827] inline-flex items-center justify-center"
                      >
                        <IconPencil className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-[#374151]">
                    <span className="font-bold">{cust.package_name}</span>
                    {cust.dietary_notes ? ` · ${cust.dietary_notes}` : ''}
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
          {pendingSubs.length === 0 ? (
            <div className="surface-card p-6 text-center space-y-1">
              <p className="text-base font-extrabold text-[#111827]">
                Tidak ada pengajuan langganan menunggu
              </p>
              <p className="text-sm text-[#526071]">
                Pengajuan paket baru dari Portal Mahasiswa atau WhatsApp akan muncul di sini.
              </p>
            </div>
          ) : (
            <ul className="space-y-3 list-none m-0 p-0">
              {pendingSubs.map((sub) => (
                <li key={sub.id} className="surface-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#FEF3C7] text-[#92400E] text-[11px] font-extrabold">
                        MENUNGGU VERIFIKASI PEMBAYARAN
                      </span>
                      <p className="mt-1.5 text-base font-extrabold text-[#111827]">
                        {sub.customer_name}
                      </p>
                      <p className="text-xs text-[#526071]">
                        {sub.dorm_cluster} · Mulai {sub.start_date} · {formatWibDateTime(sub.created_at)}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-[#125CE0] tabular-nums shrink-0">
                      Rp{sub.price_idr.toLocaleString('id-ID')}
                    </p>
                  </div>

                  <p className="text-sm font-semibold text-[#374151]">
                    {sub.package_name} ({sub.total_meals} porsi dijadwalkan otomatis Sen-Sab)
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busySubId === sub.id}
                      onClick={() => handleApproveSubscription(sub.id)}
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
                      onClick={() => setRejectSubTarget(sub)}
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
            <label htmlFor="new-cust-name" className="block text-xs font-bold text-[#374151] mb-1">
              Nama Lengkap
            </label>
            <input
              id="new-cust-name"
              type="text"
              required
              placeholder="Nama mahasiswa"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm"
            />
          </div>

          <div>
            <label htmlFor="new-cust-phone" className="block text-xs font-bold text-[#374151] mb-1">
              Nomor WhatsApp {!editingCustomer ? '' : '(Opsional)'}
            </label>
            <input
              id="new-cust-phone"
              type="tel"
              required={!editingCustomer}
              placeholder="0812xxxxxxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-cust-cluster" className="block text-xs font-bold text-[#374151] mb-1">
                Gedung / Klaster
              </label>
              <select
                id="new-cust-cluster"
                value={dormCluster}
                onChange={(e) => setDormCluster(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm bg-white"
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
              <label htmlFor="new-cust-room" className="block text-xs font-bold text-[#374151] mb-1">
                Lorong / Kamar / Loker
              </label>
              <input
                id="new-cust-room"
                type="text"
                placeholder="Contoh: Lorong 2 · Kamar 22 · Loker 2"
                value={roomDetail}
                onChange={(e) => setRoomDetail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold text-[#374151] mb-1.5">
              Pantangan Alergi (Opsional)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {CANONICAL_ALLERGENS.map((alg) => {
                const active = allergens.includes(alg);
                return (
                  <button
                    key={alg}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleAllergen(alg)}
                    className={`min-h-[44px] px-3 rounded-full text-xs font-bold border transition-colors ${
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
            <label htmlFor="new-cust-diet" className="block text-xs font-bold text-[#374151] mb-1">
              Request Dapur / Pantangan (Opsional)
            </label>
            <input
              id="new-cust-diet"
              type="text"
              placeholder="Contoh: Ga pedes, nasi setengah, tanpa udang"
              value={dietaryNotes}
              onChange={(e) => setDietaryNotes(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm"
            />
          </div>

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

      {/* Reject Subscription Confirmation Modal */}
      <Modal
        open={Boolean(rejectSubTarget)}
        onClose={() => !busySubId && setRejectSubTarget(null)}
        title="Tolak Pengajuan Langganan?"
        subtitle={
          rejectSubTarget
            ? `${rejectSubTarget.customer_name} · ${rejectSubTarget.package_name}`
            : ''
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[#374151]">
            Pengajuan pembayaran ini akan ditolak dan tidak ada porsi yang dijadwalkan.
          </p>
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
              disabled={Boolean(busySubId)}
              onClick={handleConfirmRejectSubscription}
              className="btn-primary-red text-sm"
            >
              {busySubId ? 'Menolak...' : 'Ya, Tolak Pengajuan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
