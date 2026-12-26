import React, { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import { DEFAULT_SKIP_CUTOFFS, formatSkipCutoffLabel, isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';
import { Avatar } from '../../components/Avatar.jsx';
import { IconInstagram, IconWhatsApp } from '../../components/Icons.jsx';
import { Panel } from '../../components/Panel.jsx';
import { Toast } from '../../components/Toast.jsx';
import { todayWibIso } from '../../lib/wib.js';
import { parseAddressState, serializeAddressState } from '../../components/AddressFields.jsx';
import { SegmentedControl } from '../../components/SegmentedControl.jsx';
import { QuotaCard, StudentSchedule } from './StudentSchedule.jsx';
import { DeliveryFields } from './DeliveryFields.jsx';
import { PackageCatalog } from './PackageCatalog.jsx';
import { CancelOrder } from './CancelOrder.jsx';
import './Student.css';

const NAMIRIMS_WA_PHONE = String(import.meta.env.VITE_NAMIRIMS_WA_PHONE || '').replace(/\D/g, '');
const NAMIRIMS_IG_URL = 'https://www.instagram.com/namirims/';
const shortDateFormat = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta',
});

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
  onCancelOrder,
  onSkipDelivery,
  onCancelSkip,
  onStartCheckout,
  onOpenCheckout,
  onUpdateProfile,
}) {
  const [tab, setTab] = useState(() => initialTab || (initialPackageCode ? 'packages' : 'calendar')); // 'calendar' | 'packages' | 'profile'
  const [feedback, setFeedback] = useState(() => (initialNotice ? { text: initialNotice, error: false } : null));
  const [pending, setPending] = useState('');
  const locked = useRef(false);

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
  const [address, setAddress] = useState(() => parseAddressState(studentData.profile));
  const [dietaryNotes, setDietaryNotes] = useState(studentData.profile.dietary_notes ?? '');
  const [allergens, setAllergens] = useState(studentData.profile.allergens || []);

  useEffect(() => { window.scrollTo(0, 0); }, []);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), feedback.error ? 9000 : 4500);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  function showNotice(text, error = false) {
    setFeedback({ text, error });
  }

  const skipCutoffs = studentData.skip_cutoffs || DEFAULT_SKIP_CUTOFFS;

  async function handleSkip(delivery) {
    if (!isBeforeSkipCutoff(delivery.delivery_date, delivery.session, new Date(), skipCutoffs)) {
      showNotice(
        `Batas waktu skip makan ${delivery.session === 'morning' ? 'pagi' : 'sore'} (${formatSkipCutoffLabel(skipCutoffs, delivery.session)}) sudah terlewat.`, true,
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
    if (!isBeforeSkipCutoff(delivery.delivery_date, delivery.session, new Date(), skipCutoffs)) {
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

  async function handleSaveProfile() {
    const serialized = serializeAddressState(address);
    try {
      await onUpdateProfile({
        full_name: fullName,
        dorm_cluster: serialized.dorm_cluster || studentData.profile.dorm_cluster || 'UNASSIGNED',
        room_detail: serialized.room_detail,
        dietary_notes: dietaryNotes,
        allergens,
      });
      showNotice('Profil dan catatan pantangan berhasil diperbarui.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Gagal memperbarui profil.', true);
    }
  }

  const choosePackage = () => setTab('packages');
  const profile = studentData.profile;
  const waHref = NAMIRIMS_WA_PHONE ? `https://wa.me/${NAMIRIMS_WA_PHONE}` : isPreviewMode ? 'https://wa.me/' : '';
  const todayIso = todayWibIso();
  const skippedMeals = (studentData.deliveries || [])
    .filter((d) => d.status === 'SKIPPED' && d.delivery_date >= todayIso)
    .sort((a, b) => a.delivery_date.localeCompare(b.delivery_date));
  const nextSkipped = skippedMeals[0] || null;
  const allergyList = Array.isArray(profile.allergens) ? profile.allergens.filter(Boolean) : [];
  const dietaryNote = String(profile.dietary_notes || '').trim();
  const dietarySummary = [
    allergyList.length > 0 ? `Alergi: ${allergyList.join(', ')}` : '',
    dietaryNote,
  ].filter(Boolean).join(' · ');

  function jumpToSkipped() {
    if (!nextSkipped) return;
    setTab('calendar');
    window.requestAnimationFrame(() => {
      document.getElementById(`meal-${nextSkipped.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  function startCheckout(pkg) {
    runAction('package-' + pkg.id, async () => {
      try {
        await onStartCheckout(pkg);
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Gagal membuka halaman checkout.', true);
      }
    });
  }

  return (
    <div className="student">
      <Toast
        message={feedback?.text}
        tone={feedback?.error ? 'error' : 'success'}
        noticeKey={feedback}
        onClose={() => setFeedback(null)}
      />

      <div className="student-layout">
        <aside className="student-side">
          <header className="student-greet admin-heading">
            <Avatar name={profile.full_name} dark className="student-avatar" />
            <div className="student-heading">
              <p>Portal Mahasiswa{isPreviewMode && ' (Pratinjau)'}</p>
              <h1>Halo, {profile.full_name}!</h1>
            </div>
          </header>
          <div className="student-quota-slot">
            <QuotaCard packages={packages} studentData={studentData} onChoose={tab !== 'packages' && choosePackage} />
          </div>
          <SegmentedControl mode="tabs" ariaLabel="Portal pelanggan" className="student-tabs"
            value={tab} onChange={setTab} options={[
              { id: 'calendar', label: 'Jadwal & Skip', domId: 'tab-calendar', ariaControls: 'student-panel' },
              { id: 'packages', label: 'Paket Katering', domId: 'tab-packages', ariaControls: 'student-panel' },
              { id: 'profile', label: 'Profil & Alergi', domId: 'tab-profile', ariaControls: 'student-panel' },
            ]} />
          {pendingSubscriptions.length > 0 && (
            <Panel className="student-pending-panel" title={pendingSubscriptions.length + ' pesanan belum selesai'} bodyPad="sm">
              {pendingSubscriptions.map(order => (
                <article className="pending-order" key={order.id}>
                  <strong>{order.package_name} · Rp{Number(order.amount_idr).toLocaleString('id-ID')}</strong>
                  <p>{order.payment_status === 'SUBMITTED' ? 'Menunggu verifikasi admin'
                    : order.payment_status === 'REJECTED' ? 'Perlu unggah ulang bukti' : 'Menunggu pembayaran'}</p>
                  <code>{order.reference_code}</code>
                  <div className="student-actions">
                    <button type="button" disabled={Boolean(pending)} onClick={() => onOpenCheckout(order.id)}
                      className="btn-primary-blue">Lanjutkan checkout</button>
                    <CancelOrder order={order} disabled={Boolean(pending)} onCancelOrder={onCancelOrder}
                      onSuccess={showNotice} onError={setFeedback} />
                  </div>
                </article>
              ))}
            </Panel>
          )}

          <Panel title="Info Dapur" className="student-info-panel" bodyPad="none" bodyClassName="student-info-body">
            <div className="student-info-row">
              <div className="student-info-copy">
                <span className="student-info-label">Batas skip</span>
                <p className="student-info-value">
                  Pagi {formatSkipCutoffLabel(skipCutoffs, 'morning', { dot: true })} · Sore {formatSkipCutoffLabel(skipCutoffs, 'afternoon', { dot: true })}
                </p>
              </div>
            </div>

            <div className="student-info-row">
              <div className="student-info-copy">
                <span className="student-info-label">Alergi &amp; catatan</span>
                <p className="student-info-value" data-alert={allergyList.length > 0 ? 'true' : undefined}>
                  {dietarySummary || 'Tidak ada pantangan tercatat'}
                </p>
              </div>
              {tab !== 'profile' && (
                <button type="button" className="student-info-action" onClick={() => setTab('profile')}>
                  Ubah
                </button>
              )}
            </div>

            {skippedMeals.length > 0 && (
              <div className="student-info-row">
                <div className="student-info-copy">
                  <span className="student-info-label">Sesi dilewati</span>
                  <p className="student-info-value">
                    {skippedMeals.length} sesi · {shortDateFormat.format(new Date(nextSkipped.delivery_date + 'T00:00:00+07:00'))}
                  </p>
                </div>
                <button type="button" className="student-info-action" onClick={jumpToSkipped}>
                  Lihat
                </button>
              </div>
            )}
          </Panel>
        </aside>
        <div className="student-header-actions student-portal-actions">
          <a
            href={NAMIRIMS_IG_URL}
            target="_blank"
            rel="noreferrer"
            className="btn-ghost student-social-btn"
            aria-label="Instagram Namirims"
            title="Instagram Namirims"
          >
            <IconInstagram className="w-[18px] h-[18px]" />
          </a>
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost student-social-btn student-social-wa"
              aria-label="Bantuan via WhatsApp Namirims"
              title="Bantuan via WhatsApp Namirims"
            >
              <IconWhatsApp className="w-[18px] h-[18px]" />
              <span>Bantuan?</span>
            </a>
          )}
          {!isPreviewMode && (
            <button type="button" className="btn-ghost" onClick={onLogout} aria-label="Keluar" title="Keluar">
              <LogOut size={18} aria-hidden="true" /><span>Keluar</span>
            </button>
          )}
        </div>
        <div id="student-panel" role="tabpanel" aria-labelledby={'tab-' + tab} tabIndex={0} className="student-stack">
            {tab === 'calendar' && (
              <StudentSchedule deliveries={studentData.deliveries} pending={pending} skipCutoffs={skipCutoffs}
                onChoose={studentData.subscription && choosePackage}
                onChange={item => runAction('delivery-' + item.id, () =>
                  item.status === 'SKIPPED' ? handleCancelSkip(item) : handleSkip(item))} />
            )}
            {tab === 'packages' && (
              <PackageCatalog packages={packages} studentData={studentData} isPreviewMode={isPreviewMode}
                pending={pending} initialPackageCode={initialPackageCode}
                catalogError={catalogError} onRetry={() => runAction('catalog', onRetryCatalog)}
                onStart={startCheckout} />
            )}
            {tab === 'profile' && (
              <form onSubmit={e => { e.preventDefault(); runAction('profile', handleSaveProfile); }}>
                <Panel title="Profil & Alergi" bodyPad="md" bodyClassName="student-fields"
                  footer={<button type="submit" disabled={Boolean(pending)} className="btn-primary-blue w-full">
                    {pending === 'profile' ? 'Menyimpan…' : 'Simpan Perubahan Profil'}
                  </button>}>
                  <DeliveryFields idPrefix="stu" {...{ fullName, setFullName, address, setAddress,
                    dietaryNotes, setDietaryNotes, allergens, setAllergens }} />
                </Panel>
              </form>
            )}
        </div>
      </div>
    </div>
  );
}
