import { Sunrise, Sunset } from 'lucide-react';
import { HERO_FOOD_SLOTS } from '../../lib/foodAssets';
import { LANDING_PACKAGES } from '../../data/landingData';
import React, { useEffect, useMemo, useState } from 'react';
import namirimsLogo from '../../assets/namirims-logo.png';
import { isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';
import { IconArrowLeft, IconCheckCircle } from '../../components/Icons.jsx';
import { DietaryEditor } from '../../components/DietaryEditor.jsx';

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

  const active = studentData.subscription;
  const activeRemaining = studentData.deliveries.filter(
    (item) => item.status === 'SCHEDULED' && (!item.subscription_id || item.subscription_id === active?.id),
  ).length;
  const days = useMemo(() => {
    const groups = new Map();
    for (const delivery of studentData.deliveries) {
      if (!groups.has(delivery.delivery_date)) groups.set(delivery.delivery_date, []);
      groups.get(delivery.delivery_date).push(delivery);
    }
    return Array.from(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [studentData.deliveries]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(''), 3600);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  function showNotice(text) {
    setFeedback(text);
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
      showNotice('Sesi dilewati. Porsi pengganti sudah ditambahkan di akhir jadwal.');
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
      showNotice('Skip dibatalkan. Sesi makan kembali ke jadwal awal.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal membatalkan skip.');
    }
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
    <div className="student space-y-5">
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
            <p className="text-xs font-semibold text-[#73554a]">
              Portal Mahasiswa {isPreviewMode ? '· Pratinjau' : ''}
            </p>
            <h1 className="text-lg font-extrabold text-[#351513] leading-tight break-all">
              Halo, {studentData.profile.full_name}!
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onBackToLanding} className="btn-ghost text-xs">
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

      {/* Active Subscription Hero Card */}
      <section className="hero-blue-card p-5 space-y-2" aria-label="Ringkasan kuota mahasiswa">
        {active ? (
          <>
            <h2>{active.package_name}</h2>
            <p className="quota-number">
              {activeRemaining} <span>dari {active.total_meals} porsi tersisa</span>
            </p>
            {active.total_meals > 0 && (
              <progress
                aria-label="Sisa kuota paket aktif"
                max={active.total_meals}
                value={activeRemaining}
              />
            )}
            {remainingQuota !== activeRemaining && (
              <p className="text-sm">{remainingQuota} porsi terjadwal di semua paket</p>
            )}
            <p className="text-sm">{studentData.profile.room_detail || studentData.profile.dorm_cluster}</p>
          </>
        ) : (
          <>
            <h2>Belum ada paket aktif</h2>
            <button className="gold" onClick={() => setTab('packages')}>
              Pilih Paket
            </button>
          </>
        )}
      </section>

      {feedback && (
        <div
          className="student-feedback p-3.5 rounded-2xl bg-[#E6F6F4] border border-[#99D6CE] text-sm font-bold text-[#0F766E]"
          role="status"
        >
          {feedback}
        </div>
      )}

      {/* Sub Navigation */}
      <div
        className="grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px] bg-white border border-[#ebd4b9]"
        role="tablist"
      >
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
              tab === item.id ? 'bg-[#491014] text-white' : 'text-[#73554a]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <h2 className="student-title">
        {{ calendar: 'Jadwal Makan', packages: 'Paket Katering', profile: 'Profil & Alergi' }[tab]}
      </h2>
      {/* TAB 1: Interactive Skip Calendar */}
      {tab === 'calendar' && (
        <section className="space-y-3" aria-label="Kalender makan mahasiswa">
          {!studentData.deliveries.length && (
            <div className="surface-card p-6 text-center">
              <p>Belum ada jadwal makan.</p>
              <button className="btn-ghost mt-3" onClick={() => setTab('packages')}>
                Lihat Paket Katering
              </button>
            </div>
          )}
          {days.length > 0 && <p className="skip-info">Batas skip (WIB) · Pagi 00.00 · Sore 12.00</p>}
          <div className="meal-days">
            {days.map(([date, items]) => (
              <section key={date} className="meal-day">
                <h3>
                  {new Date(date + 'T00:00:00').toLocaleDateString('id-ID', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </h3>
                <ul>
                  {items.map((item) => {
                    const canEdit = isBeforeSkipCutoff(item.delivery_date, item.session);
                    const SessionIcon = item.session === 'morning' ? Sunrise : Sunset;
                    const sessionText = item.session === 'morning' ? 'Makan Pagi' : 'Makan Sore';
                    return (
                      <li key={item.id} className="p-4 flex items-center justify-between gap-3">
                        <span className="session-icon">
                          <SessionIcon />
                        </span>
                        <div className="flex-1">
                          <p className="text-sm font-extrabold text-[#351513] tabular-nums">{sessionText}</p>
                          <p className="text-xs text-[#73554a] mt-0.5">
                            <strong className="text-[#351513]">
                              {{
                                SCHEDULED: 'Terjadwal',
                                DELIVERED: 'Terkirim',
                                SKIPPED: 'Dilewati',
                                CANCELLED: 'Dibatalkan',
                              }[item.status] || item.status}
                            </strong>
                            {!canEdit && item.status !== 'DELIVERED' ? ' · Batas skip terlewat' : ''}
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
                            className="btn-primary-blue text-xs shrink-0"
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
              </section>
            ))}
          </div>

          {skipHistory.length > 0 && (
            <p className="text-xs text-[#73554a] px-1">
              Total skip tercatat pada periode ini: {skipHistory.length} sesi (otomatis digeser ke akhir
              jadwal).
            </p>
          )}
        </section>
      )}

      {/* TAB 2: Package Catalog */}
      {tab === 'packages' && (
        <section
          className="package-list grid grid-cols-1 sm:grid-cols-2 gap-3"
          aria-label="Katalog paket katering"
        >
          {packages.map((pkg) => {
            const photo = LANDING_PACKAGES.find((p) => p.code === pkg.code)?.photo || 'hero-cutout-1';
            const isPreselected =
              initialPackageCode &&
              String(pkg.code || '').toUpperCase() === String(initialPackageCode).toUpperCase();
            return (
              <div
                key={pkg.id}
                className={`surface-card p-5 flex flex-col justify-between gap-4 ${
                  isPreselected ? 'ring-2 ring-[#BC2409] bg-[#FFFDF8]' : ''
                }`}
              >
                <div>
                  <img
                    className="package-photo"
                    src={HERO_FOOD_SLOTS.find((slot) => slot.id === photo).src}
                    alt=""
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-[#ffe6bf] text-[#791424] text-[11px] font-extrabold uppercase">
                      {pkg.meals_included} Porsi
                    </span>
                    {isPreselected && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FCE130] text-[#2E1E12] text-[11px] font-extrabold">
                        Paket Pilihanmu
                      </span>
                    )}
                  </div>
                  <h2 className="mt-2 text-base font-extrabold text-[#351513]">{pkg.name}</h2>
                  <p className="mt-1 text-lg font-extrabold text-[#861826] tabular-nums">
                    Rp{pkg.price_idr.toLocaleString('id-ID')}
                  </p>
                  <p className="mt-1 text-xs text-[#73554a]">
                    Sesi: {pkg.sessions_allowed.map((s) => (s === 'morning' ? 'Pagi' : 'Sore')).join(' & ')} ·
                    Senin - Sabtu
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
                  className="btn-primary-blue text-xs w-full"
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
            <label htmlFor="stu-name" className="block text-xs font-bold text-[#56332a] mb-1">
              Nama Lengkap
            </label>
            <input
              id="stu-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="stu-cluster" className="block text-xs font-bold text-[#56332a] mb-1">
                Klaster Pengantaran
              </label>
              <select
                id="stu-cluster"
                value={dormCluster}
                onChange={(e) => setDormCluster(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm bg-white"
              >
                <option value="Asrama IPB">Asrama IPB</option>
                <option value="Asrama Cifor">Asrama Cifor</option>
                <option value="Kost">Kost</option>
              </select>
            </div>
            <div>
              <label htmlFor="stu-room" className="block text-xs font-bold text-[#56332a] mb-1">
                Kamar / Detail Lokasi
              </label>
              <input
                id="stu-room"
                type="text"
                value={roomDetail}
                onChange={(e) => setRoomDetail(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
            </div>
          </div>

          <DietaryEditor
            notes={dietaryNotes}
            allergens={allergens}
            onNotes={setDietaryNotes}
            onAllergens={setAllergens}
          />

          <button type="submit" className="btn-primary-blue text-sm">
            Simpan Perubahan Profil
          </button>
        </form>
      )}
    </div>
  );
}
