import React, { Suspense, lazy, useEffect } from 'react';
import { AppShell } from './components/AppShell.jsx';
import { HomePage } from './pages/admin/home/HomePage.jsx';
import { buildAdminUrl, useRoute } from './lib/router.js';
import { INITIAL_ANALYTICS_OVERVIEW } from './data/previewData.js';
import { PREVIEW_TODAY_ISO, todayWibIso } from './lib/wib.js';
import { usePortalState } from './hooks/usePortalState.js';
import { useAdminActions } from './hooks/useAdminActions.js';
import { useStudentActions } from './hooks/useStudentActions.js';

const LandingPage = lazy(() =>
  import('./pages/landing/LandingPage.jsx').then((m) => ({ default: m.LandingPage })),
);
const StudentPortalPage = lazy(() =>
  import('./pages/student/StudentPortalPage.jsx').then((m) => ({ default: m.StudentPortalPage })),
);
const CheckoutPage = lazy(() =>
  import('./pages/student/CheckoutPage.jsx').then((m) => ({ default: m.CheckoutPage })),
);
const SignInPage = lazy(() =>
  import('./pages/auth/SignInPage.jsx').then((m) => ({ default: m.SignInPage })),
);
const QueuePage = lazy(() =>
  import('./pages/admin/queue/QueuePage.jsx').then((m) => ({ default: m.QueuePage })),
);
const ManifestPage = lazy(() =>
  import('./pages/admin/manifest/ManifestPage.jsx').then((m) => ({ default: m.ManifestPage })),
);
const AgenticSettingsPage = lazy(() =>
  import('./pages/admin/settings/AgenticSettingsPage.jsx').then((m) => ({
    default: m.AgenticSettingsPage,
  })),
);
const CustomersAnalyticsPage = lazy(() =>
  import('./pages/admin/customers/CustomersAnalyticsPage.jsx').then((m) => ({
    default: m.CustomersAnalyticsPage,
  })),
);

export default function App() {
  const {
    path,
    pkgCode,
    checkoutId,
    adminTab,
    draftId,
    manifestDate: routeManifestDate,
    manifestView,
    customerSubTab,
    hash,
    navigate,
  } = useRoute();

  useEffect(() => {
    if (path === '/') {
      document.title = 'Namirims Catering – Katering Harian Mahasiswa IPB Dramaga';
    } else if (path === '/order') {
      document.title = checkoutId
        ? 'Checkout Pembayaran – Namirims Catering'
        : 'Portal Pesan & Skip – Namirims Catering';
    } else {
      document.title = 'Portal Dapur – Namirims Catering';
    }
  }, [path, checkoutId]);

  // Leaving the portal discards all private data and any pending sign-in requests.
  if (path === '/') {
    return (
      <Suspense fallback={<main className="min-h-dvh" aria-busy="true" />}>
        <LandingPage onNavigate={navigate} />
      </Suspense>
    );
  }
  return (
    <Portal
      path={path}
      pkgCode={pkgCode}
      checkoutId={checkoutId}
      adminTab={adminTab}
      draftId={draftId}
      routeManifestDate={routeManifestDate}
      manifestView={manifestView}
      customerSubTab={customerSubTab}
      hash={hash}
      navigate={navigate}
    />
  );
}


function Portal({ path, pkgCode, checkoutId, adminTab, draftId, routeManifestDate, manifestView, customerSubTab, hash, navigate }) {
  const state = usePortalState({ path, adminTab, draftId, routeManifestDate, customerSubTab, hash, navigate });
  const {
    portalMode, activeTab, selectedDraftId, setSelectedDraftId, customersSubTab,
    paymentLink, clearPaymentLink, manifestDate, setManifestDate,
    isPreviewMode, currentUser, sseStatus, uiState, showSlowLoader,
    toast, setToast, sessionExpired, connectionLost, outdated,
    missing, catalogError, packages, customers, drafts, weeklyLoad, todayStats,
    manifestDeliveries, manifestLoad, setManifestLoad, previewStats,
    paymentsUnavailable, pendingSubs, config, waQrData, waUnavailable,
    auditLogs, analyticsOverview, studentData, studentInitialTab,
    setStudentInitialTab, studentNotice, setStudentNotice, routeMismatch,
    hydrateFromBackend, hydrateStudentDashboard,
    handleSelectTab, handleAuthenticated, handleLogout,
  } = state;

  const {
    handleApproveDraft, handleRejectDraft, handleLinkCustomer, handleRetryParseDraft,
    handleUpdateConfig, handleRequestPairCode, handleRefreshWaStatus, handleRefreshWaQr, handleLogoutWa,
    handleChangeDeliveryStatus, handleFinalizeSession, handleAddCustomer,
    handleEditCustomer, handleApproveSub, handleRejectSub,
  } = useAdminActions({ ...state });

  const {
    handleStudentSkip, handleStudentCancelSkip, handleStudentStartCheckout,
    handlePreviewCheckoutUpdate, handleCancelOrder, handleStudentProfileUpdate,
  } = useStudentActions({ ...state, navigate });

  if (uiState === 'loading' || routeMismatch) {
    if (!showSlowLoader || routeMismatch) {
      return <main className="entry min-h-dvh" aria-busy="true" />;
    }
    return (
      <main className="entry min-h-dvh grid place-items-center p-5 text-sm font-semibold text-[#73554a]" role="status">
        Memeriksa sesi…
      </main>
    );
  }
  if (uiState === 'error') {
    return (
      <main className="min-h-dvh flex flex-col items-center justify-center gap-4 p-5 text-center">
        <p role="alert">Portal belum dapat dimuat. Periksa koneksimu.</p>
        <button className="btn-primary-blue" onClick={hydrateFromBackend}>Coba lagi</button>
        <button className="btn-ghost" onClick={() => navigate('/')}>Beranda</button>
      </main>
    );
  }
  if (!isPreviewMode && !currentUser) {
    return (
      <Suspense fallback={<main className="entry min-h-dvh" aria-busy="true" />}>
        <SignInPage adminLogin={Boolean(paymentLink)} onAuthenticated={handleAuthenticated} onBack={() => navigate('/')} packageCode={pkgCode} packages={packages}
          notice={sessionExpired ? 'Sesimu berakhir. Silakan masuk lagi.' : ''} />
      </Suspense>
    );
  }

  const banner = toast || (outdated && {
    message: connectionLost ? 'Koneksi terputus. Menampilkan data terakhir.' : 'Sebagian data gagal dimuat dan mungkin belum terbaru.',
    tone: 'error',
  });
  return (
    <>
      <AppShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        pendingCount={drafts.length}
        portalMode={portalMode}
      >
        <Suspense
          fallback={
            <div className="p-6 text-sm text-[#5c473e]" role="status">
              Memuat...
            </div>
          }
        >
        {portalMode === 'student' ? (
          checkoutId ? (
            <CheckoutPage
              key={checkoutId}
              checkoutId={checkoutId}
              packages={packages}
              studentData={studentData}
              isPreviewMode={isPreviewMode}
              onBack={(notice) => {
                setStudentInitialTab('packages');
                setStudentNotice(notice || null);
                navigate('/order');
              }}
              onGoProfile={() => {
                setStudentInitialTab('profile');
                setStudentNotice(null);
                navigate('/order');
              }}
              onGoSchedule={() => {
                setStudentInitialTab('calendar');
                setStudentNotice(null);
                navigate('/order');
              }}
              onSaveProfile={handleStudentProfileUpdate}
              onPreviewUpdate={handlePreviewCheckoutUpdate}
              onCancelOrder={handleCancelOrder}
              onRefreshDashboard={hydrateStudentDashboard}
            />
          ) : (
            <StudentPortalPage
              key={`${pkgCode || 'order'}:${studentInitialTab || 'default'}:${studentNotice || ''}`}
              studentData={studentData}
              packages={packages}
              initialPackageCode={pkgCode}
              initialTab={studentInitialTab}
              initialNotice={studentNotice}
              pendingSubscriptions={studentData.pending_subscriptions || []}
              catalogError={catalogError}
              onRetryCatalog={hydrateFromBackend}
              isPreviewMode={isPreviewMode}
              onLogout={handleLogout}
              onCancelOrder={handleCancelOrder}
              onSkipDelivery={handleStudentSkip}
              onCancelSkip={handleStudentCancelSkip}
              onStartCheckout={handleStudentStartCheckout}
              onOpenCheckout={(id) => {
                setStudentNotice(null);
                navigate(`/order?checkout=${encodeURIComponent(id)}`);
              }}
              onUpdateProfile={handleStudentProfileUpdate}
            />
          )
        ) : activeTab === 'home' ? (
          <HomePage
            pendingSubs={pendingSubs}
            paymentsUnavailable={paymentsUnavailable}
            queueUnavailable={missing.queue}
            todayUnavailable={missing.today}
            onOpenPayments={() => {
              navigate(buildAdminUrl({ tab: 'customers', sub: 'subscriptions' }));
            }}
            drafts={drafts}
            customers={customers}
            weeklyLoad={weeklyLoad}
            buildings={(previewStats ?? todayStats).buildings}
            todayStats={todayStats}
            auditLogs={auditLogs}
            analyticsOverview={isPreviewMode ? INITIAL_ANALYTICS_OVERVIEW : analyticsOverview}
            isPreviewMode={isPreviewMode}
            currentUser={currentUser}
            sseStatus={sseStatus}
            uiState={uiState}
            onRetryLoad={hydrateFromBackend}
            onOpenQueue={() => handleSelectTab('queue')}
            onOpenDraft={(id) => {
              navigate(buildAdminUrl({ tab: 'queue', draftId: id }));
            }}
            onOpenManifest={(date) => {
              const targetDate = date || (isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso());
              setManifestDate(targetDate);
              navigate(buildAdminUrl({ tab: 'manifest', date: targetDate }));
            }}
            onOpenAnalytics={() => {
              navigate(buildAdminUrl({ tab: 'customers', sub: 'analytics' }));
            }}
            onOpenLanding={() => navigate('/')}
            onOpenStudentPortal={() => navigate('/order')}
            onLogout={handleLogout}
          />
        ) : activeTab === 'queue' ? (
          <QueuePage
            drafts={drafts}
            customers={customers}
            auditLogs={auditLogs}
            isPreviewMode={isPreviewMode}
            uiState={missing.queue ? 'error' : uiState}
            onRetryLoad={hydrateFromBackend}
            selectedDraftId={selectedDraftId}
            onSelectDraft={(id) => setSelectedDraftId(id)}
            onClearSelection={() => setSelectedDraftId(null)}
            onRetryParseDraft={handleRetryParseDraft}
            manifestDeliveries={manifestDeliveries}
            todayStats={todayStats}
            packages={packages}
            onApproveDraft={handleApproveDraft}
            onRejectDraft={handleRejectDraft}
            onLinkCustomer={handleLinkCustomer}
          />
        ) : activeTab === 'manifest' ? (
          <ManifestPage
            onBack={() => handleSelectTab('home')}
            date={manifestDate || (isPreviewMode ? PREVIEW_TODAY_ISO : todayWibIso())}
            initialView={manifestView}
            skipCutoffs={config.skip_cutoffs}
            deliveries={manifestDeliveries}
            isPreviewMode={isPreviewMode}
            uiState={uiState}
            dayState={isPreviewMode ? 'ready' : manifestLoad.failed ? 'error' : manifestLoad.date === manifestDate ? 'ready' : 'loading'}
            onRetryLoad={() => setManifestLoad((prev) => ({ ...prev, attempt: prev.attempt + 1 }))}
            onChangeView={(nextView) => navigate(buildAdminUrl({ tab: 'manifest', date: manifestDate, view: nextView }), { replace: true })}
            onChangeDate={(nextDate) => {
              setManifestDate(nextDate);
              navigate(buildAdminUrl({ tab: 'manifest', date: nextDate, view: manifestView }), { replace: true });
            }}
            onChangeDeliveryStatus={handleChangeDeliveryStatus}
            onFinalizeSession={handleFinalizeSession}
          />
        ) : activeTab === 'customers' ? (
          <Suspense
            fallback={
              <div className="surface-card p-6 text-sm text-[#5C3A2E]" role="status">
                Memuat halaman pelanggan dan grafik analitik...
              </div>
            }
          >
            <CustomersAnalyticsPage
              onBack={() => handleSelectTab('home')}
              initialSubTab={customersSubTab}
              onChangeSubTab={(sub) => navigate(buildAdminUrl({ tab: 'customers', sub }))}
              paymentLink={paymentLink}
              clearPaymentLink={clearPaymentLink}
              paymentsUnavailable={paymentsUnavailable}
              customers={customers}
              deliveries={manifestDeliveries}
              pendingSubs={pendingSubs}
              isPreviewMode={isPreviewMode}
              sseStatus={sseStatus}
              uiState={missing.customers ? 'error' : uiState}
              onRetryLoad={hydrateFromBackend}
              onAddCustomer={handleAddCustomer}
              onEditCustomer={handleEditCustomer}
              onApproveSub={handleApproveSub}
              onRejectSub={handleRejectSub}
            />
          </Suspense>
        ) : (
          <AgenticSettingsPage
            onBack={() => handleSelectTab('home')}
            config={config}
            waQrData={waQrData}
            waUnavailable={waUnavailable}
            isPreviewMode={isPreviewMode}
            onUpdateConfig={handleUpdateConfig}
            onRequestPairCode={handleRequestPairCode}
            onRefreshWaStatus={handleRefreshWaStatus}
            onRefreshWaQr={handleRefreshWaQr}
            onLogoutWa={handleLogoutWa}
          />
        )}
        </Suspense>
      </AppShell>

      {/* Global Toast Notification */}
      {banner && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,420px)] px-4 py-3 rounded-2xl shadow-lg text-sm font-bold text-white flex items-center justify-between gap-3"
          style={{
            backgroundColor:
              banner.tone === 'error'
                ? '#991B1B'
                : banner.tone === 'success'
                  ? '#2B0602'
                  : '#851827',
          }}
        >
          <span>{banner.message}</span>
          {toast && <button
            type="button"
            onClick={() => setToast(null)}
            className="text-xs font-extrabold text-[#FCE130] shrink-0 min-h-[44px] min-w-[44px] px-3 py-2 rounded-lg hover:bg-white/10 inline-flex items-center justify-center"
          >
            Tutup
          </button>}
          {!toast && <button
            type="button"
            onClick={hydrateFromBackend}
            className="text-xs font-extrabold text-[#FCE130] shrink-0 px-2 py-1 rounded-lg hover:bg-white/10"
          >
            Coba lagi
          </button>}
        </div>
      )}
    </>
  );
}
