import { Sunrise, Sunset, X, CircleAlert } from 'lucide-react';
import { photo } from '../../lib/foodAssets';
import { deliveryDays, packagePhoto, selectedFirst } from '../../lib/catalog.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import namirimsLogo from '../../generated/namirims-logo-216.avif';
import { isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';
import { IconArrowLeft, IconCheckCircle } from '../../components/Icons.jsx';
import { DietaryEditor } from '../../components/DietaryEditor.jsx';

export function isAddressComplete(profile) {
  const cluster = String(profile?.dorm_cluster || '').trim();
  const room = String(profile?.room_detail || '').trim();
  return Boolean(cluster && cluster.toUpperCase() !== 'UNASSIGNED' && room);
}

export function StudentPortalPage({
  studentData,
  packages,
  catalogError,
  onRetryCatalog,
  initialPackageCode = null,
  initialTab = null,
  initialNotice = null,
  pendingSubscriptions = [],
  isPreviewMode,
  onLogout,
  onBackToLanding,
  onBackToAdmin,
  onSkipDelivery,
  onCancelSkip,
  onStartCheckout,
  onOpenCheckout,
  onUpdateProfile,
}) {
  const [tab, setTab] = useState(() => initialTab || (initialPackageCode ? 'packages' : 'calendar')); // 'calendar' | 'packages' | 'profile'
  const [feedback, setFeedback] = useState(() => (initialNotice ? { text: initialNotice, error: false } : null));
  const [pending, setPending] = useState('');
  const [pendingCheckoutTarget, setPendingCheckoutTarget] = useState(null); // { pkg, existingId }
  const locked = useRef(false);
  const clusterInputRef = useRef(null);
  const roomInputRef = useRef(null);

  async function runAction(key, action) {
    if (locked.current) return;
    locked.current = true;
    setPending(key);
    setFeedback(null);
    try {
      await action();
    } finally {
      locked.current = false;
      setPending('');
    }
  }

  // Profile editor state
  const [fullName, setFullName] = useState(studentData.profile.full_name ?? '');
  const [dormCluster, setDormCluster] = useState(() => {
    const raw = String(studentData.profile.dorm_cluster ?? '').trim();
    return raw.toUpperCase() === 'UNASSIGNED' ? '' : raw;
  });
  const [roomDetail, setRoomDetail] = useState(studentData.profile.room_detail ?? '');
  const [dietaryNotes, setDietaryNotes] = useState(studentData.profile.dietary_notes ?? '');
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
    const timer = window.setTimeout(() => setFeedback(null), feedback.error ? 9000 : 4500);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  function showNotice(text, error = false) {
    setFeedback({ text, error });
  }

  async function handleSkip(delivery) {
    if (!isBeforeSkipCutoff(delivery.delivery_date, delivery.session)) {
      showNotice(
        `Batas waktu skip ${delivery.session === 'morning' ? 'makan pagi (00:00 WIB, H-1)' : 'makan sore (12:00 WIB)'} sudah terlewat.`, true,
      );
      return;
    }
    try {
      await onSkipDelivery(delivery.id);
      showNotice('Sesi dilewati. Porsi pengganti sudah ditambahkan di akhir jadwal.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal memproses skip.', true);
    }
  }

  async function handleCancelSkip(delivery) {
    if (!isBeforeSkipCutoff(delivery.delivery_date, delivery.session)) {
      showNotice('Batas waktu pembatalan skip untuk sesi ini sudah terlewat.', true);
      return;
    }
    try {
      await onCancelSkip(delivery.id);
      showNotice('Skip dibatalkan. Sesi makan kembali ke jadwal awal.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal membatalkan skip.', true);
    }
  }

  function requireAddressForCheckout(target) {
    setPendingCheckoutTarget(target);
    setFeedback(null);
    setTab('profile');
    window.setTimeout(() => {
      if (!dormCluster) clusterInputRef.current?.focus();
      else roomInputRef.current?.focus();
    }, 40);
  }

  async function handleSaveProfile() {
    const cleanCluster = dormCluster.trim();
    const cleanRoom = roomDetail.trim();
    if (pendingCheckoutTarget && !isAddressComplete({ dorm_cluster: cleanCluster, room_detail: cleanRoom })) {
      showNotice('Klaster pengantaran dan kamar/detail lokasi wajib diisi sebelum checkout.', true);
      if (!cleanCluster) clusterInputRef.current?.focus();
      else roomInputRef.current?.focus();
      return;
    }
    try {
      await onUpdateProfile({
        full_name: fullName,
        dorm_cluster: cleanCluster || studentData.profile.dorm_cluster || 'UNASSIGNED',
        room_detail: cleanRoom,
        dietary_notes: dietaryNotes,
        allergens,
      });
      if (pendingCheckoutTarget) {
        const target = pendingCheckoutTarget;
        setPendingCheckoutTarget(null);
        if (target.existingId) {
          onOpenCheckout?.(target.existingId);
        } else if (target.pkg) {
          await onStartCheckout(target.pkg);
        }
        return;
      }
      showNotice('Profil dan catatan pantangan berhasil diperbarui.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal memperbarui profil.', true);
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
              Portal Mahasiswa{isPreviewMode ? ' (Pratinjau)' : ''}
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
          className="student-feedback flex items-center gap-3 rounded-2xl border text-sm font-bold"
          role={feedback.error ? 'alert' : 'status'}
        >
          {feedback.error ? <CircleAlert size={20} /> : <IconCheckCircle className="w-5 h-5" />}
          <span className="flex-1">{feedback.text}</span>
          <button type="button" aria-label="Tutup pesan" onClick={() => setFeedback(null)}>
            <X size={18} />
          </button>
        </div>
      )}

      {/* Sub Navigation */}
      <div
        className="grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px] bg-white border border-[#ebd4b9]"
        role="tablist"
        aria-label="Portal pelanggan"
        onKeyDown={(event) => {
          const tabs = Array.from(event.currentTarget.children);
          const i = tabs.indexOf(event.target);
          const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length,
            Home: 0, End: tabs.length - 1 }[event.key];
          if (next == null) return;
          event.preventDefault();
          tabs[next].focus();
          tabs[next].click();
        }}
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
            id={'tab-' + item.id}
            aria-controls="student-panel"
            tabIndex={tab === item.id ? 0 : -1}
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

      <div id="student-panel" role="tabpanel" aria-labelledby={'tab-' + tab} tabIndex={0} className="space-y-5">
        <h2 className="student-title">
          {{ calendar: 'Jadwal Makan', packages: 'Paket Katering', profile: 'Profil & Alergi' }[tab]}
        </h2>

        {tab !== 'profile' && pendingSubscriptions.length > 0 && (() => {
          const latest = pendingSubscriptions[0];
          const statusLabel = latest.payment_status === 'SUBMITTED'
            ? 'Menunggu verifikasi admin'
            : latest.payment_status === 'REJECTED'
              ? 'Perlu unggah ulang bukti'
              : 'Menunggu pembayaran';
          return (
            <div className="surface-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 text-xs sm:text-sm text-[#351513]">
                <p className="font-bold">
                  {pendingSubscriptions.length} pesanan belum selesai —{' '}
                  <span className="font-mono text-[#741422]">{latest.reference_code || latest.package_name}</span>
                </p>
                <p className="text-xs text-[#6a483c]">
                  {latest.package_name}, {statusLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (latest.payment_status === 'UNPAID' && !isAddressComplete(studentData.profile)) {
                    const matched = packages.find((p) => p.id === latest.package_id) || { name: latest.package_name };
                    requireAddressForCheckout({ pkg: matched, existingId: latest.id });
                    return;
                  }
                  onOpenCheckout?.(latest.id);
                }}
                className="btn-ghost text-xs shrink-0"
              >
                Lanjutkan checkout
              </button>
            </div>
          );
        })()}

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
            {days.length > 0 && <p className="skip-info">Batas skip (WIB), Pagi 00.00, Sore 12.00</p>}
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
                              {!canEdit && item.status !== 'DELIVERED' ? ', Batas skip terlewat' : ''}
                            </p>
                          </div>

                          {item.status === 'SCHEDULED' && (
                            <button
                              type="button"
                              disabled={!canEdit || Boolean(pending)}
                              onClick={() => runAction('delivery-' + item.id, () => handleSkip(item))}
                              className="btn-ghost text-xs shrink-0"
                            >
                              {pending === 'delivery-' + item.id ? 'Memproses…' : 'Skip Sesi'}
                            </button>
                          )}

                          {item.status === 'SKIPPED' && (
                            <button
                              type="button"
                              disabled={!canEdit || Boolean(pending)}
                              onClick={() => runAction('delivery-' + item.id, () => handleCancelSkip(item))}
                              className="btn-primary-blue text-xs shrink-0"
                            >
                              {pending === 'delivery-' + item.id ? 'Memproses…' : 'Batalkan Skip'}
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
            {catalogError || !packages.length ? (
              <div className="surface-card col-span-full p-5 text-center" role="status">
                <p>{catalogError ? 'Paket gagal dimuat. Periksa koneksi internetmu.' : 'Belum ada paket yang tersedia.'}</p>
                <button className="btn-ghost mt-3" disabled={Boolean(pending)}
                  onClick={() => runAction('catalog', onRetryCatalog)}>
                  {pending === 'catalog' ? 'Memuat…' : 'Coba lagi'}
                </button>
              </div>
            ) : initialPackageCode && !packages.some((p) => p.code?.toUpperCase() === initialPackageCode.toUpperCase()) && (
              <p className="col-span-full text-center" role="status">Paket pilihanmu tidak tersedia. Silakan pilih paket lain.</p>
            )}
            {!catalogError && selectedFirst(packages, initialPackageCode).map((pkg) => {
              const isPreselected =
                initialPackageCode &&
                String(pkg.code || '').toUpperCase() === String(initialPackageCode).toUpperCase();
              return (
                <div
                  key={pkg.id}
                  className={`surface-card p-5 flex flex-col justify-between gap-4 ${
                    isPreselected ? 'package-selected' : ''
                  }`}
                >
                  <div>
                    <img
                      className="package-photo"
                      loading="lazy"
                      {...photo(packagePhoto(pkg), '(max-width: 639px) 70vw, 280px')}
                      alt=""
                    />
                    {isPreselected && (
                      <span className="inline-block mb-2 px-2.5 py-0.5 rounded-full bg-[#490c14] text-[#fff8ed] text-[11px] font-bold">
                        Paket pilihanmu
                      </span>
                    )}
                    <h2 className="text-[22px] font-extrabold text-[#351513] leading-snug">{pkg.name}</h2>
                    <p className="mt-1 text-lg font-extrabold text-[#741422] tabular-nums">
                      Rp{pkg.price_idr.toLocaleString('id-ID')}
                    </p>
                    <p className="mt-1 text-xs text-[#6a483c] leading-relaxed">
                      {pkg.meals_included} porsi, Sesi {pkg.sessions_allowed.map((s) => (s === 'morning' ? 'Pagi' : 'Sore')).join(' & ')},{' '}
                      {deliveryDays(pkg.delivery_days ?? (isPreviewMode ? [1, 2, 3, 4, 5, 6] : []))}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(pending)}
                    onClick={() => {
                      const existingUnpaid = pendingSubscriptions.find(
                        (item) => item.package_id === pkg.id && (!item.payment_status || item.payment_status === 'UNPAID'),
                      );
                      if (!isAddressComplete(studentData.profile)) {
                        requireAddressForCheckout({ pkg, existingId: existingUnpaid?.id || null });
                        return;
                      }
                      if (existingUnpaid) {
                        onOpenCheckout?.(existingUnpaid.id);
                        return;
                      }
                      runAction('package-' + pkg.id, async () => {
                        try {
                          await onStartCheckout(pkg);
                        } catch (err) {
                          if (err?.code === 'ADDRESS_REQUIRED') {
                            requireAddressForCheckout({ pkg, existingId: null });
                            return;
                          }
                          showNotice(err instanceof Error ? err.message : 'Gagal membuka halaman checkout.', true);
                        }
                      });
                    }}
                    className="btn-primary-blue text-xs w-full"
                  >
                    <IconCheckCircle className="w-4 h-4" />
                    {pending === 'package-' + pkg.id
                      ? 'Membuka…'
                      : pendingSubscriptions.some((item) => item.package_id === pkg.id && (!item.payment_status || item.payment_status === 'UNPAID'))
                        ? 'Lanjutkan Checkout'
                        : 'Pilih Paket'}
                  </button>
                </div>
              );
            })}
          </section>
        )}

        {/* TAB 3: Profile & Dietary Editor */}
        {tab === 'profile' && (
          <form onSubmit={(e) => { e.preventDefault(); runAction('profile', handleSaveProfile); }} className="surface-card p-5 space-y-4">
            {pendingCheckoutTarget && (
              <div
                role="alert"
                className="border-l-2 border-[#741422] pl-3 py-1 text-xs sm:text-sm text-[#56332a] leading-relaxed"
              >
                <p className="font-bold text-[#351513]">Alamat pengantaran wajib diisi sebelum checkout</p>
                <p>
                  Lengkapi klaster dan kamar/detail lokasi{pendingCheckoutTarget.pkg?.name ? ` untuk memesan ${pendingCheckoutTarget.pkg.name}` : ''}.
                </p>
              </div>
            )}
            <div>
              <label htmlFor="stu-name" className="block text-xs font-bold text-[#56332a] mb-1">
                Nama Lengkap
              </label>
              <input
                id="stu-name" autoComplete="name" maxLength={120}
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
                  Klaster Pengantaran {pendingCheckoutTarget ? <span className="text-[#741422]">*</span> : null}
                </label>
                <select
                  ref={clusterInputRef}
                  id="stu-cluster"
                  required={Boolean(pendingCheckoutTarget)}
                  value={dormCluster}
                  onChange={(e) => setDormCluster(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm bg-white"
                >
                  {!['Asrama IPB', 'Asrama Cifor', 'Kost'].includes(dormCluster) && (
                    <option value={dormCluster}>{dormCluster || 'Pilih klaster'}</option>
                  )}
                  <option value="Asrama IPB">Asrama IPB</option>
                  <option value="Asrama Cifor">Asrama Cifor</option>
                  <option value="Kost">Kost</option>
                </select>
              </div>
              <div>
                <label htmlFor="stu-room" className="block text-xs font-bold text-[#56332a] mb-1">
                  Kamar / Detail Lokasi {pendingCheckoutTarget ? <span className="text-[#741422]">*</span> : null}
                </label>
                <input
                  ref={roomInputRef}
                  id="stu-room" maxLength={64}
                  type="text"
                  required={Boolean(pendingCheckoutTarget)}
                  placeholder="Contoh: C1-204 atau Kost Melati No. 5"
                  value={roomDetail}
                  onChange={(e) => setRoomDetail(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
                />
                <p className="mt-1 text-[11px] text-[#73554a]">Wajib diisi sebelum checkout.</p>
              </div>
            </div>

            <DietaryEditor
              notes={dietaryNotes}
              allergens={allergens}
              onNotes={setDietaryNotes}
              onAllergens={setAllergens}
            />

            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={Boolean(pending)} className="btn-primary-blue text-sm">
                {pending === 'profile'
                  ? 'Menyimpan…'
                  : pendingCheckoutTarget
                    ? 'Simpan & Lanjut Checkout'
                    : 'Simpan Perubahan Profil'}
              </button>
              {pendingCheckoutTarget && (
                <button
                  type="button"
                  disabled={Boolean(pending)}
                  onClick={() => {
                    setPendingCheckoutTarget(null);
                    setTab('packages');
                  }}
                  className="btn-ghost text-sm"
                >
                  Batal
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
