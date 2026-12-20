import React, { useMemo, useState } from 'react';
import namirimsLogo from '../../assets/namirims-logo.png';
import { isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';
import { IconArrowLeft, IconCheckCircle } from '../../components/Icons.jsx';
import { CANONICAL_ALLERGENS } from '../../data/previewData.js';

export function StudentPortalPage({
  studentData,
  packages,
  initialPackageCode = null,
  isPreviewMode,
  onLogout,
  onBackToLanding,
  onBackToAdmin,
  onSkipDelivery,
  onCancelSkip,
  onRequestSubscription,
  onUpdateProfile,
}) {
  const [tab, setTab] = useState(() => (initialPackageCode ? 'packages' : 'calendar')); // 'calendar' | 'packages' | 'profile'
  const [feedback, setFeedback] = useState('');

  // Profile editor state
  const [fullName, setFullName] = useState(studentData.profile.full_name);
  const [dormCluster, setDormCluster] = useState(studentData.profile.dorm_cluster);
  const [roomDetail, setRoomDetail] = useState(studentData.profile.room_detail);
  const [dietaryNotes, setDietaryNotes] = useState(studentData.profile.dietary_notes);
  const [allergens, setAllergens] = useState(studentData.profile.allergens || []);

  // Derived remaining quota = COUNT(SCHEDULED) per Contract 1 & ADR-09
  const remainingQuota = useMemo(
    () => studentData.deliveries.filter((d) => d.status === 'SCHEDULED').length,
    [studentData.deliveries],
  );

  const skipHistory = useMemo(
    () => studentData.deliveries.filter((d) => d.status === 'SKIPPED'),
    [studentData.deliveries],
  );

  function showNotice(text) {
    setFeedback(text);
    window.setTimeout(() => setFeedback(''), 3200);
  }

  async function handleSkip(delivery) {
    if (!isBeforeSkipCutoff(delivery.delivery_date, delivery.session)) {
      showNotice(
        `Batas waktu skip ${delivery.session === 'morning' ? 'makan pagi (00:00 WIB, H-1)' : 'makan sore (12:00 WIB)'} sudah terlewat.`,
      );
      return;
    }
    try {
      await onSkipDelivery(delivery.id);
      showNotice('Jadwal berhasil di-skip dan +1 slot rollover ditambahkan otomatis.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal memproses skip.');
    }
  }

  async function handleCancelSkip(delivery) {
    if (!isBeforeSkipCutoff(delivery.delivery_date, delivery.session)) {
      showNotice('Batas waktu pembatalan skip untuk sesi ini sudah terlewat.');
      return;
    }
    try {
      await onCancelSkip(delivery.id);
      showNotice('Skip dibatalkan. Slot makan dikembalikan dan slot tail terbaru dihapus.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal membatalkan skip.');
    }
  }

  function toggleAllergen(alg) {
    setAllergens((prev) => (prev.includes(alg) ? prev.filter((x) => x !== alg) : [...prev, alg]));
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    try {
      await onUpdateProfile({
        full_name: fullName,
        dorm_cluster: dormCluster,
        room_detail: roomDetail,
        dietary_notes: dietaryNotes,
        allergens,
      });
      showNotice('Profil dan catatan pantangan berhasil diperbarui.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal memperbarui profil.');
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-3">
          <img
            src={namirimsLogo}
            alt="Logo Namirims Catering"
            width={44}
            height={44}
            className="w-11 h-11 object-contain shrink-0 select-none"
          />
          <div>
            <p className="text-xs font-semibold text-[#5C3A2E]">
              Portal Mahasiswa {isPreviewMode ? '· Pratinjau' : ''}
            </p>
<<<<<<< HEAD
            <h1 className="text-lg font-extrabold text-[#111827] leading-tight break-all">
=======
            <h1 className="text-lg font-extrabold text-[#240905] leading-tight">
>>>>>>> origin/landing-page
              {studentData.profile.full_name}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToLanding}
            className="btn-ghost text-xs"
          >
            <IconArrowLeft className="w-4 h-4" />
            Beranda
          </button>
          <button
            type="button"
            onClick={isPreviewMode ? onBackToAdmin : onLogout}
            className="btn-ghost text-xs"
          >
            {isPreviewMode ? 'Portal Dapur' : 'Keluar'}
          </button>
        </div>
      </header>

<<<<<<< HEAD
=======
      {!isPreviewMode && authRequired && (
        <section
          role="status"
          className="surface-card p-4 border-l-4 border-l-[#C81D08] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <p className="text-sm font-extrabold text-[#240905]">
              Masuk atau daftar via WhatsApp OTP untuk memesan paket
            </p>
            <p className="text-xs text-[#5C3A2E] mt-0.5">
              {initialPackageCode
                ? `Paket pilihanmu (${initialPackageCode}) siap langsung diajukan setelah masuk.`
                : 'Masuk untuk melihat jadwal makan dan kuota aktifmu.'}
            </p>
          </div>
          <button type="button" onClick={onOpenAuth} className="btn-primary-brand text-xs shrink-0">
            Masuk / Daftar OTP
          </button>
        </section>
      )}

>>>>>>> origin/landing-page
      {/* Active Subscription Hero Card */}
      <section className="hero-brand-card p-5 space-y-2" aria-label="Ringkasan kuota mahasiswa">
        <p className="text-[11px] font-bold uppercase tracking-wider text-[#FFE896]">
          SISA KUOTA TERJADWAL
        </p>
        <p className="text-4xl font-extrabold tabular-nums leading-none text-[#FCE130]">{remainingQuota} porsi</p>
        <p className="text-sm text-white/95 font-medium">
          {studentData.subscription?.package_name || 'Belum ada langganan aktif'} · {studentData.profile.room_detail || studentData.profile.dorm_cluster}
        </p>
<<<<<<< HEAD
        <p className="text-xs text-white/85 pt-1">
          Cut-off WIB: Pagi &lt; 00:00 WIB (H-1) · Sore &lt; 12:00 WIB
=======
        <p className="text-xs text-[#FFE896]/95 pt-1">
          Cut-off WIB: Siang &lt; 08:30 WIB · Malam &lt; 15:00 WIB
>>>>>>> origin/landing-page
        </p>
      </section>

      {feedback && (
        <div
          className="p-3.5 rounded-2xl bg-[#E6F6F4] border border-[#99D6CE] text-sm font-bold text-[#0F766E]"
          role="status"
        >
          {feedback}
        </div>
      )}

      {/* Sub Navigation */}
      <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px] bg-[#FFF8EB] border border-[#E8D6B5]" role="tablist">
        {[
          { id: 'calendar', label: 'Jadwal & Skip' },
          { id: 'packages', label: 'Paket Katering' },
          { id: 'profile', label: 'Profil & Alergi' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`min-h-[44px] rounded-[12px] text-xs font-extrabold transition-colors ${
              tab === item.id ? 'bg-[#2B0602] text-[#FCE130]' : 'text-[#5C3A2E] hover:text-[#240905]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Interactive Skip Calendar */}
      {tab === 'calendar' && (
        <section className="space-y-3" aria-label="Kalender makan mahasiswa">
          <ul className="surface-card divide-y divide-[#F3E6CC] list-none m-0 p-0">
            {studentData.deliveries.map((item) => {
              const canEdit = isBeforeSkipCutoff(item.delivery_date, item.session);
              const sessionText = item.session === 'morning' ? 'Makan Pagi' : 'Makan Sore';
              return (
                <li key={item.id} className="p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-extrabold text-[#240905] tabular-nums">
                      {item.delivery_date} · {sessionText}
                    </p>
                    <p className="text-xs text-[#5C3A2E] mt-0.5">
                      Status: <strong className="text-[#240905]">{item.status}</strong>
                      {!canEdit && item.status !== 'DELIVERED' ? ' · Lewat batas cut-off WIB' : ''}
                    </p>
                  </div>

                  {item.status === 'SCHEDULED' && (
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => handleSkip(item)}
                      className="btn-ghost text-xs shrink-0"
                    >
                      Skip Sesi
                    </button>
                  )}

                  {item.status === 'SKIPPED' && (
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => handleCancelSkip(item)}
                      className="btn-primary-brand text-xs shrink-0"
                    >
                      Batalkan Skip
                    </button>
                  )}

                  {item.status === 'DELIVERED' && (
                    <span className="px-3 py-1 rounded-full bg-[#E6F6F4] text-[#0F766E] text-xs font-bold">
                      Selesai
                    </span>
                  )}
                </li>
              );
            })}
          </ul>

          {skipHistory.length > 0 && (
            <p className="text-xs text-[#5C3A2E] px-1">
              Total skip tercatat pada periode ini: {skipHistory.length} sesi (otomatis digeser ke akhir jadwal).
            </p>
          )}
        </section>
      )}

      {/* TAB 2: Package Catalog */}
      {tab === 'packages' && (
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-label="Katalog paket katering">
          {packages.map((pkg) => {
            const isPreselected =
              initialPackageCode &&
              String(pkg.code || '').toUpperCase() === String(initialPackageCode).toUpperCase();
            return (
              <div
                key={pkg.id}
                className={`surface-card p-5 flex flex-col justify-between gap-4 ${
                  isPreselected ? 'ring-2 ring-[#C81D08] bg-[#FFF8EB]' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#FFF4D2] text-[#240905] text-[11px] font-extrabold uppercase">
                      {pkg.meals_included} Porsi
                    </span>
                    {isPreselected && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FCE130] text-[#240905] text-[11px] font-extrabold">
                        Paket Pilihanmu
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 text-base font-extrabold text-[#240905]">{pkg.name}</h2>
                  <p className="mt-1 text-lg font-extrabold text-[#C81D08] tabular-nums">
                    Rp{pkg.price_idr.toLocaleString('id-ID')}
                  </p>
<<<<<<< HEAD
                  <p className="mt-1 text-xs text-[#526071]">
                    Sesi: {pkg.sessions_allowed.map((s) => (s === 'morning' ? 'Pagi' : 'Sore')).join(' & ')} · Senin - Sabtu
=======
                  <p className="mt-1 text-xs text-[#5C3A2E]">
                    Sesi: {pkg.sessions_allowed.map((s) => (s === 'lunch' ? 'Siang' : 'Malam')).join(' & ')} · Senin - Sabtu
>>>>>>> origin/landing-page
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await onRequestSubscription(pkg);
                      showNotice(`Pengajuan ${pkg.name} dikirim ke Admin (Menunggu Pembayaran).`);
                    } catch (err) {
                      showNotice(err instanceof Error ? err.message : 'Gagal mengajukan langganan.');
                    }
                  }}
                  className="btn-primary-brand text-xs w-full"
                >
                  <IconCheckCircle className="w-4 h-4" />
                  Ajukan Langganan
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* TAB 3: Profile & Dietary Editor */}
      {tab === 'profile' && (
        <form onSubmit={handleSaveProfile} className="surface-card p-5 space-y-4">
          <div>
            <label htmlFor="stu-name" className="block text-xs font-bold text-[#4A281E] mb-1">
              Nama Lengkap
            </label>
            <input
              id="stu-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="stu-cluster" className="block text-xs font-bold text-[#4A281E] mb-1">
                Klaster Pengantaran
              </label>
              <select
                id="stu-cluster"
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
              <label htmlFor="stu-room" className="block text-xs font-bold text-[#4A281E] mb-1">
                Kamar / Detail Lokasi
              </label>
              <input
                id="stu-room"
                type="text"
                value={roomDetail}
                onChange={(e) => setRoomDetail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold text-[#4A281E] mb-2">Pantangan Alergi</span>
            <div className="flex flex-wrap gap-2">
              {CANONICAL_ALLERGENS.map((alg) => {
                const active = allergens.includes(alg);
                return (
                  <button
                    key={alg}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleAllergen(alg)}
                    className={`min-h-[40px] px-3.5 rounded-full text-xs font-bold border transition-colors ${
                      active
                        ? 'bg-[#C81D08] text-white border-[#C81D08]'
                        : 'bg-white text-[#4A281E] border-[#D6BC8E] hover:bg-[#FFF8EB]'
                    }`}
                  >
                    {alg}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="stu-diet" className="block text-xs font-bold text-[#4A281E] mb-1">
              Catatan Dapur
            </label>
            <textarea
              id="stu-diet"
              rows={2}
              value={dietaryNotes}
              onChange={(e) => setDietaryNotes(e.target.value)}
              className="w-full p-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
            />
          </div>

          <button type="submit" className="btn-primary-brand text-sm">
            Simpan Perubahan Profil
          </button>
        </form>
      )}
    </div>
  );
}
