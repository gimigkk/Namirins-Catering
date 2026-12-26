import React, { useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, LogOut, X } from 'lucide-react';
import { DEFAULT_SKIP_CUTOFFS, formatSkipCutoffLabel, isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';
import { Avatar } from '../../components/Avatar.jsx';
import { Panel } from '../../components/Panel.jsx';
import { parseAddressState, serializeAddressState } from '../../components/AddressFields.jsx';
import { SegmentedControl } from '../../components/SegmentedControl.jsx';
import { QuotaCard, StudentSchedule } from './StudentSchedule.jsx';
import { DeliveryFields } from './DeliveryFields.jsx';
import { PackageCatalog } from './PackageCatalog.jsx';
import { CancelOrder } from './CancelOrder.jsx';
import './Student.css';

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
      <header className="student-header admin-heading">
        <Avatar name={profile.full_name} dark className="student-avatar" />
        <div className="student-heading">
          <p>Portal Mahasiswa{isPreviewMode && ' (Pratinjau)'}</p>
          <h1>Halo, {profile.full_name}!</h1>
        </div>
        {!isPreviewMode && (
          <button type="button" className="btn-ghost" onClick={onLogout} aria-label="Keluar" title="Keluar">
            <LogOut size={18} aria-hidden="true" /><span>Keluar</span>
          </button>
        )}
      </header>

      {feedback && (
        <div className="student-feedback flex items-center gap-3 rounded-2xl border text-sm font-bold"
          role={feedback.error ? 'alert' : 'status'}>
          {feedback.error ? <CircleAlert size={20} /> : <CircleCheck size={20} />}
          <span className="flex-1">{feedback.text}</span>
          <button type="button" aria-label="Tutup pesan" onClick={() => setFeedback(null)}>
            <X size={18} />
          </button>
        </div>
      )}

      <div className="student-layout">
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
