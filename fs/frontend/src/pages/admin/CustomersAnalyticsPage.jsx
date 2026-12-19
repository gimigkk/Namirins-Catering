import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Avatar } from '../../components/Avatar.jsx';
import { Modal } from '../../components/Modal.jsx';
import { IconCheckCircle, IconPlus } from '../../components/Icons.jsx';

export function CustomersAnalyticsPage({
  initialSubTab = 'customers',
  customers,
  pendingSubs,
  forecastData,
  skipMetricsData,
  onAddCustomer,
  onApproveSub,
  onRejectSub,
}) {
  const [subTab, setSubTab] = useState(initialSubTab);
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);

  // Add customer form state
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dormCluster, setDormCluster] = useState('Asrama IPB');
  const [roomDetail, setRoomDetail] = useState('');
  const [dietaryNotes, setDietaryNotes] = useState('');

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

  function handleCreateCustomer(e) {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim()) return;
    onAddCustomer({
      full_name: fullName.trim(),
      phone: phone.trim(),
      dorm_cluster: dormCluster,
      room_detail: roomDetail.trim() || dormCluster,
      dietary_notes: dietaryNotes.trim(),
      allergens: [],
    });
    setFullName('');
    setPhone('');
    setRoomDetail('');
    setDietaryNotes('');
    setAddOpen(false);
  }

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-extrabold text-[#240905] leading-[1.1] tracking-[-0.025em]">
            Pelanggan &amp; Analitik
          </h1>
          <p className="mt-1 text-xs font-semibold text-[#5C3A2E]">
            Direktori pelanggan aktif, persetujuan langganan, dan prediksi porsi dapur.
          </p>
        </div>

        {subTab === 'customers' && (
          <button type="button" onClick={() => setAddOpen(true)} className="btn-primary-brand text-xs">
            <IconPlus className="w-4 h-4" />
            Tambah Pelanggan
          </button>
        )}
      </header>

      {/* 3-tab Sub Navigation */}
      <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px] bg-[#FFF8EB] border border-[#E8D6B5]" role="tablist">
        {[
          { id: 'customers', label: `Pelanggan (${customers.length})` },
          { id: 'subscriptions', label: `Langganan (${pendingSubs.length})` },
          { id: 'analytics', label: 'Analitik DS' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={subTab === tab.id}
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[44px] px-2 rounded-[12px] text-xs font-extrabold transition-colors ${
              subTab === tab.id
                ? 'bg-[#2B0602] text-[#FCE130]'
                : 'text-[#5C3A2E] hover:text-[#240905]'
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
              className="w-full min-h-[48px] px-4 rounded-2xl bg-white border border-[#E8D6B5] text-sm text-[#240905]"
            />
          </div>

          {filteredCustomers.length === 0 ? (
            <div className="surface-card p-6 text-center text-sm text-[#5C3A2E]">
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
                        <p className="text-sm font-extrabold text-[#240905] truncate">
                          {cust.full_name}
                        </p>
                        <p className="text-xs text-[#5C3A2E] truncate">
                          {cust.room_detail} · {cust.phone}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[#FFF4D2] text-[#C81D08] text-xs font-extrabold tabular-nums shrink-0">
                      Sisa {cust.remaining_quota}
                    </span>
                  </div>

                  <p className="text-xs text-[#4A281E]">
                    <span className="font-bold">{cust.package_name}</span>
                    {cust.dietary_notes ? ` · ${cust.dietary_notes}` : ''}
                  </p>

                  {cust.allergens?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {cust.allergens.map((alg) => (
                        <span
                          key={alg}
                          className="px-2 py-0.5 rounded-md bg-[#FEF2F2] text-[#C81D08] text-[11px] font-bold"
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
              <p className="text-base font-extrabold text-[#240905]">
                Tidak ada pengajuan langganan menunggu
              </p>
              <p className="text-sm text-[#5C3A2E]">
                Pengajuan paket baru dari Portal Mahasiswa atau WhatsApp akan muncul di sini.
              </p>
            </div>
          ) : (
            <ul className="space-y-3 list-none m-0 p-0">
              {pendingSubs.map((sub) => (
                <li key={sub.id} className="surface-card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#FFF4D2] text-[#92400E] text-[11px] font-extrabold">
                        MENUNGGU VERIFIKASI PEMBAYARAN
                      </span>
                      <p className="mt-1.5 text-base font-extrabold text-[#240905]">
                        {sub.customer_name}
                      </p>
                      <p className="text-xs text-[#5C3A2E]">
                        {sub.dorm_cluster} · Mulai {sub.start_date} · {sub.created_at}
                      </p>
                    </div>
                    <p className="text-sm font-extrabold text-[#C81D08] tabular-nums shrink-0">
                      Rp{sub.price_idr.toLocaleString('id-ID')}
                    </p>
                  </div>

                  <p className="text-sm font-semibold text-[#4A281E]">
                    {sub.package_name} ({sub.total_meals} porsi dijadwalkan otomatis Sen-Sab)
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onApproveSub(sub.id)}
                      className="btn-primary-brand text-xs flex-1"
                    >
                      <IconCheckCircle className="w-4 h-4" />
                      Setujui &amp; Jadwalkan {sub.total_meals} Porsi
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectSub(sub.id)}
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

      {/* TAB 3: DS Analytics (Recharts 7-day Forecast & Skip Rate per Contract 4 & 5) */}
      {subTab === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Chart 1: 7-Day Kitchen Demand Forecast */}
          <section className="surface-card p-5 space-y-3" aria-labelledby="ds-forecast-title">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <h2 id="ds-forecast-title" className="text-base font-extrabold text-[#240905]">
                  Berapa estimasi porsi masak 7 hari ke depan?
                </h2>
                <p className="text-xs text-[#5C3A2E] mt-0.5">
                  Periode {forecastData.date_range} · Model: {forecastData.model_name}
                </p>
              </div>
              {forecastData.is_synthetic && (
                <span className="px-2.5 py-1 rounded-md bg-[#FFF4D2] text-[#240905] text-[11px] font-extrabold">
                  Data Sintetis (DS)
                </span>
              )}
            </div>

            <div className="w-full h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={forecastData.rows} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8D6B5" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: '#5C3A2E', fontSize: 11 }} />
                  <YAxis tick={{ fill: '#5C3A2E', fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      borderColor: '#E8D6B5',
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="lunch" name="Siang (porsi)" fill="#C81D08" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="dinner" name="Malam (porsi)" fill="#2B0602" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-[#5C3A2E]">
              Hari Minggu (13 Des) tidak memiliki jadwal pengiriman pada simulasi (0 porsi).
            </p>
          </section>

          {/* Chart 2: Skip Rate by Dorm & Session */}
          <section className="surface-card p-5 space-y-3" aria-labelledby="ds-skip-title">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div>
                <h2 id="ds-skip-title" className="text-base font-extrabold text-[#240905]">
                  Klaster mana dengan tingkat skip tertinggi?
                </h2>
                <p className="text-xs text-[#5C3A2E] mt-0.5">
                  Persentase skip terbobot ({skipMetricsData.period})
                </p>
              </div>
              {skipMetricsData.is_synthetic && (
                <span className="px-2.5 py-1 rounded-md bg-[#FFF4D2] text-[#240905] text-[11px] font-extrabold">
                  Data Sintetis (DS)
                </span>
              )}
            </div>

            <div className="w-full h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={skipMetricsData.rows}
                  layout="vertical"
                  margin={{ top: 8, right: 16, left: 16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8D6B5" horizontal={false} />
                  <XAxis type="number" unit="%" tick={{ fill: '#5C3A2E', fontSize: 11 }} />
                  <YAxis type="category" dataKey="dorm" width={92} tick={{ fill: '#240905', fontSize: 11, fontWeight: 700 }} />
                  <Tooltip
                    formatter={(val) => `${val}%`}
                    contentStyle={{
                      borderRadius: 12,
                      borderColor: '#E8D6B5',
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="lunch_skip_pct" name="Skip Siang (%)" fill="#D97706" radius={[0, 6, 6, 0]} />
                  <Bar dataKey="dinner_skip_pct" name="Skip Malam (%)" fill="#C81D08" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-[#5C3A2E]">
              Rekomendasi dapur: sesi makan malam di klaster Kost memiliki rasio skip tertinggi (22,1%). Konfirmasi sebelum cut-off 15:00 WIB membantu menekan sisa bahan.
            </p>
          </section>
        </div>
      )}

      {/* Add Customer Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Daftarkan Pelanggan Baru"
        subtitle="Tambahkan pelanggan WhatsApp secara manual ke direktori dapur."
      >
        <form onSubmit={handleCreateCustomer} className="space-y-3.5">
          <div>
            <label htmlFor="new-cust-name" className="block text-xs font-bold text-[#4A281E] mb-1">
              Nama Lengkap
            </label>
            <input
              id="new-cust-name"
              type="text"
              required
              placeholder="Nama mahasiswa"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
            />
          </div>

          <div>
            <label htmlFor="new-cust-phone" className="block text-xs font-bold text-[#4A281E] mb-1">
              Nomor WhatsApp
            </label>
            <input
              id="new-cust-phone"
              type="tel"
              required
              placeholder="0812xxxxxxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-cust-cluster" className="block text-xs font-bold text-[#4A281E] mb-1">
                Klaster Pengantaran
              </label>
              <select
                id="new-cust-cluster"
                value={dormCluster}
                onChange={(e) => setDormCluster(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] text-sm bg-white text-[#240905]"
              >
                <option value="Asrama IPB">Asrama IPB</option>
                <option value="Asrama Cifor">Asrama Cifor</option>
                <option value="Kost">Kost</option>
              </select>
            </div>
            <div>
              <label htmlFor="new-cust-room" className="block text-xs font-bold text-[#4A281E] mb-1">
                Kamar / Alamat Detail
              </label>
              <input
                id="new-cust-room"
                type="text"
                placeholder="Contoh: Asrama A2-104"
                value={roomDetail}
                onChange={(e) => setRoomDetail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="new-cust-diet" className="block text-xs font-bold text-[#4A281E] mb-1">
              Catatan Alergi / Diet (Opsional)
            </label>
            <input
              id="new-cust-diet"
              type="text"
              placeholder="Contoh: Tidak makan udang"
              value={dietaryNotes}
              onChange={(e) => setDietaryNotes(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddOpen(false)} className="btn-ghost">
              Batal
            </button>
            <button type="submit" className="btn-primary-brand">
              Simpan Pelanggan
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
