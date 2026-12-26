import React, { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import namirimsLogo from '../../generated/namirims-marun-372.avif';
import { DEFAULT_SKIP_CUTOFFS, formatSkipCutoffLabel, isBeforeSkipCutoff } from '../../student/skip-cutoff.mjs';
import { Avatar } from '../../components/Avatar.jsx';
import { IconInstagram, IconWhatsApp } from '../../components/Icons.jsx';
import { Panel } from '../../components/Panel.jsx';
import { Toast } from '../../components/Toast.jsx';
import { todayWibIso } from '../../lib/wib.js';
import { AddressFields, OTHER_CLUSTER_VALUE, parseAddressState, serializeAddressState } from '../../components/AddressFields.jsx';
import { DietaryEditor } from '../../components/DietaryEditor.jsx';
import { SegmentedControl } from '../../components/SegmentedControl.jsx';
import { QuotaCard, StudentSchedule } from './StudentSchedule.jsx';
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

  // Profile editor state + debounced autosave
  const [fullName, setFullName] = useState(studentData.profile.full_name ?? '');
  const [address, setAddress] = useState(() => parseAddressState(studentData.profile));
  const [dietaryNotes, setDietaryNotes] = useState(studentData.profile.dietary_notes ?? '');
  const [allergens, setAllergens] = useState(studentData.profile.allergens || []);
  const [saveStatus, setSaveStatus] = useState({ state: 'idle', target: null, label: '' });

  const initialAddr = serializeAddressState(parseAddressState(studentData.profile));
  const lastSavedJsonRef = useRef(JSON.stringify({
    full_name: String(studentData.profile.full_name ?? '').trim(),
    dorm_cluster: initialAddr.dorm_cluster || studentData.profile.dorm_cluster || 'UNASSIGNED',
    room_detail: initialAddr.room_detail,
    dietary_notes: studentData.profile.dietary_notes ?? '',
    allergens: studentData.profile.allergens || [],
  }));
  const latestDraftRef = useRef(null);
  const saveTimerRef = useRef(null);
  const savedClearTimerRef = useRef(null);
  const saveInFlightRef = useRef(false);
  const saveQueuedRef = useRef(false);
  const fallbackClusterRef = useRef(studentData.profile.dorm_cluster || 'UNASSIGNED');
  fallbackClusterRef.current = studentData.profile.dorm_cluster || 'UNASSIGNED';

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

  function buildProfileDraft() {
    const cleanName = fullName.trim();
    const serialized = serializeAddressState(address);
    if (!cleanName) {
      return { valid: false, target: 'data', label: 'Nama wajib diisi' };
    }
    if (address.clusterChoice === OTHER_CLUSTER_VALUE && !serialized.dorm_cluster) {
      return { valid: false, target: 'data', label: 'Isi nama area' };
    }
    return {
      valid: true,
      payload: {
        full_name: cleanName,
        dorm_cluster: serialized.dorm_cluster || fallbackClusterRef.current,
        room_detail: serialized.room_detail,
        dietary_notes: dietaryNotes,
        allergens,
      },
    };
  }

  async function flushProfileSave() {
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const draft = latestDraftRef.current;
    if (!draft?.valid) return;
    const nextJson = JSON.stringify(draft.payload);
    if (nextJson === lastSavedJsonRef.current) return;
    if (saveInFlightRef.current) {
      saveQueuedRef.current = true;
      return;
    }
    saveInFlightRef.current = true;
    saveQueuedRef.current = false;
    window.clearTimeout(savedClearTimerRef.current);
    setSaveStatus({ state: 'saving', target: 'all', label: 'Menyimpan…' });
    try {
      await onUpdateProfile(draft.payload);
      lastSavedJsonRef.current = nextJson;
      if (!saveQueuedRef.current) {
        setSaveStatus({ state: 'saved', target: 'all', label: 'Tersimpan' });
        savedClearTimerRef.current = window.setTimeout(() => {
          setSaveStatus((prev) => (prev.state === 'saved' ? { state: 'idle', target: null, label: '' } : prev));
        }, 2500);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memperbarui profil.';
      setSaveStatus({ state: 'error', target: 'all', label: 'Gagal disimpan' });
      showNotice(msg, true);
    } finally {
      saveInFlightRef.current = false;
      if (saveQueuedRef.current) {
        saveQueuedRef.current = false;
        flushProfileSave();
      }
    }
  }

  const flushRef = useRef(flushProfileSave);
  flushRef.current = flushProfileSave;

  useEffect(() => {
    const draft = buildProfileDraft();
    latestDraftRef.current = draft;
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;

    if (!draft.valid) {
      setSaveStatus({ state: 'incomplete', target: draft.target, label: draft.label });
      return undefined;
    }

    const nextJson = JSON.stringify(draft.payload);
    if (nextJson === lastSavedJsonRef.current) {
      setSaveStatus((prev) => (prev.state === 'incomplete' || prev.state === 'error'
        ? { state: 'idle', target: null, label: '' }
        : prev));
      return undefined;
    }

    saveTimerRef.current = window.setTimeout(() => {
      flushRef.current();
    }, 650);

    return () => {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullName, address, dietaryNotes, allergens]);

  useEffect(() => () => {
    window.clearTimeout(savedClearTimerRef.current);
    flushRef.current();
  }, []);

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
        tone={feedback?.tone || (feedback?.error ? 'error' : 'success')}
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

          <footer className="student-brand-footer">
            <Panel as="div" nested={false} className="student-brand-panel">
              <a href="/" className="student-brand-link" aria-label="Namirims Catering — Beranda">
                <img
                  src={namirimsLogo}
                  alt="Namirims Catering"
                  width={186}
                  height={52}
                  decoding="async"
                />
              </a>
            </Panel>
            <p className="student-copyright">© {new Date().getFullYear()} Namirims Catering</p>
          </footer>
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
              <>
                <div className="student-stack">
                  <Panel
                    title="Data & Pengantaran"
                    bodyPad="md"
                    bodyClassName="student-fields"
                    meta={saveStatus.target === 'data' || saveStatus.target === 'all' ? saveStatus.label || undefined : undefined}
                    metaTone={saveStatus.state === 'saved' ? 'ok' : saveStatus.state === 'error' ? 'danger' : saveStatus.state === 'incomplete' ? 'warn' : 'default'}
                  >
                    <div>
                      <label className="field-label" htmlFor="stu-name">Nama Lengkap *</label>
                      <input id="stu-name" required autoComplete="name" type="text"
                        maxLength={120} pattern=".*\S.*" value={fullName} onChange={e => setFullName(e.target.value)} />
                    </div>
                    <AddressFields idPrefix="stu" value={address} onChange={setAddress} />
                  </Panel>

                  <Panel
                    title="Alergi & Catatan Dapur"
                    bodyPad="md"
                    bodyClassName="student-fields"
                    meta={saveStatus.target === 'all' ? saveStatus.label || undefined : undefined}
                    metaTone={saveStatus.state === 'saved' ? 'ok' : saveStatus.state === 'error' ? 'danger' : 'default'}
                  >
                    <DietaryEditor notes={dietaryNotes} allergens={allergens}
                      onNotes={setDietaryNotes} onAllergens={setAllergens} />
                  </Panel>
                </div>

                <Panel title="Akun" bodyPad="md" className="student-account-panel">
                  <div className="student-account-row">
                    <div className="student-info-copy">
                      <span className="student-info-label">
                        Masuk sebagai{isPreviewMode ? ' (pratinjau)' : ''}
                      </span>
                      <p className="student-info-value">{profile.phone || profile.email || profile.full_name}</p>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost student-logout-btn"
                      onClick={() => (
                        isPreviewMode
                          ? setFeedback({ text: 'Mode pratinjau. Masuk dengan akun untuk keluar.', tone: 'info' })
                          : onLogout?.()
                      )}
                      aria-label="Keluar"
                      title="Keluar"
                    >
                      <LogOut size={16} aria-hidden="true" />
                      <span>Keluar</span>
                    </button>
                  </div>
                </Panel>
              </>
            )}
        </div>
      </div>
    </div>
  );
}
