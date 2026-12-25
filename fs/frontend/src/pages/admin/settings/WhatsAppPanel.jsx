import React, { useState } from 'react';
import { Check, Copy, QrCode, RefreshCw } from 'lucide-react';
import namirimsLogo from '../../../generated/namirims-logo-216.avif';
import { Modal } from '../../../components/Modal.jsx';
import { Panel } from '../../../components/Panel.jsx';
import { SegmentedControl } from '../../../components/SegmentedControl.jsx';

const WA_STATUS_BADGE = {
  SCAN_QR_CODE: '[Menunggu QR]',
  STARTING: '[Menyalakan…]',
  STOPPED: '[Belum terhubung]',
  FAILED: '[Koneksi gagal]',
};

export function WhatsAppPanel({
  config,
  waQrData,
  waWorking,
  waUnavailable,
  isPreviewMode,
  waMode,
  setWaMode,
  qrLoading,
  logoutLoading,
  pairPhone,
  setPairPhone,
  pairCode,
  pairError,
  pairLoading,
  pairCopied,
  onRefreshWaStatus,
  onRefreshWaQr,
  onLogoutWa,
  onSubmitPairCode,
  onResetPairCode,
  onCopyPairCode,
}) {
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  const rawStatus = waUnavailable ? 'UNAVAILABLE' : (config.wa_status?.status || 'STOPPED');
  const isStarting = rawStatus === 'STARTING';
  const isPasskey =
    rawStatus === 'PASSKEY_REQUIRED' || rawStatus === 'PASSKEY_CONFIRMATION_REQUIRED';
  const metaLabel = waUnavailable
    ? '[Tidak terjangkau]'
    : waWorking
      ? '[Terhubung]'
      : isPasskey
        ? '[Butuh Passkey]'
        : WA_STATUS_BADGE[rawStatus] || '[Belum terhubung]';
  const metaTone = waWorking ? 'ok' : isStarting ? 'warn' : 'danger';
  const panelTone = waWorking ? 'ok' : isStarting ? 'default' : 'danger';

  const modeToolbar = !waWorking && !isStarting ? (
    <SegmentedControl
      mode="tabs"
      size="sm"
      ariaLabel="Metode tautan WhatsApp"
      value={waMode}
      onChange={setWaMode}
      className="wa-mode-tabs"
      options={[
        { id: 'pair', label: 'Kode HP' },
        { id: 'qr', label: 'Scan QR' },
      ]}
    />
  ) : null;

  const trayFooter = (
    <div className="wa-tray-footer">
      <button
        type="button"
        onClick={onRefreshWaStatus}
        className="wa-tray-refresh"
      >
        <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Cek status</span>
      </button>
    </div>
  );

  return (
    <>
      <Panel
        headingId="waha-heading"
        title="WhatsApp Dapur"
        meta={metaLabel}
        metaTone={metaTone}
        tone={panelTone}
        toolbar={modeToolbar}
        footer={trayFooter}
      >
        {waWorking ? (
          <div className="wa-panel-stack">
            <div className="wa-connected-body">
              <img
                src={namirimsLogo}
                alt=""
                width={44}
                height={44}
                aria-hidden="true"
                className="wa-connected-avatar"
              />
              <div className="wa-connected-meta">
                <p className="wa-connected-phone">
                  {config.wa_status?.me_phone || 'Perangkat tertaut'}
                </p>
                <p className="wa-hint">
                  Bot aktif menerima dan membalas pesan.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={logoutLoading}
              onClick={() => setConfirmLogoutOpen(true)}
              className="wa-card-action wa-card-action-danger"
            >
              {logoutLoading ? 'Memutuskan…' : 'Putuskan perangkat'}
            </button>
          </div>
        ) : isStarting ? (
          <div className="wa-body">
            <p className="wa-connected-phone">Menyalakan sesi…</p>
            <p className="wa-hint">Status diperbarui otomatis saat siap.</p>
          </div>
        ) : (
          <div className="wa-panel-stack">
            {isPasskey && (
              <p className="wa-passkey-banner" role="alert">
                Konfirmasi Passkey di ponsel, lalu tekan Cek status.
              </p>
            )}

            {waMode === 'pair' ? (
              pairCode ? (
                <div className="wa-code-view">
                  <p className="wa-code-step">
                    Perangkat Tertaut &rarr; Nomor telepon
                  </p>
                  <p className="wa-code-value">{pairCode}</p>
                  {isPreviewMode && (
                    <p className="wa-preview-tag">Kode contoh (pratinjau)</p>
                  )}
                  <div className="wa-code-actions">
                    <button
                      type="button"
                      onClick={onCopyPairCode}
                      className="btn-primary-blue wa-copy-btn"
                    >
                      {pairCopied
                        ? <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        : <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      <span>{pairCopied ? 'Tersalin' : 'Salin kode'}</span>
                    </button>
                    {onResetPairCode && (
                      <button
                        type="button"
                        onClick={onResetPairCode}
                        className="wa-text-link"
                      >
                        Ganti nomor
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={onSubmitPairCode} className="wa-body">
                  <div>
                    <label htmlFor="wa-pair-phone" className="settings-field-label">
                      Nomor WhatsApp Dapur
                    </label>
                    <div className="settings-inline-form">
                      <input
                        id="wa-pair-phone"
                        type="tel"
                        required
                        placeholder="0812xxxxxxxx"
                        aria-describedby="wa-pair-hint"
                        value={pairPhone}
                        onChange={(e) => setPairPhone(e.target.value)}
                        className="settings-input"
                      />
                      <button
                        type="submit"
                        disabled={pairLoading}
                        aria-label="Minta Kode Tautan"
                        className="btn-primary-blue settings-save-compact text-xs"
                      >
                        {pairLoading ? 'Meminta…' : 'Minta Kode'}
                      </button>
                    </div>
                    <p id="wa-pair-hint" className="wa-hint wa-hint-spaced">
                      Kode 8 karakter untuk 1 ponsel tanpa kamera kedua.
                    </p>
                  </div>

                  {pairError && (
                    <p className="wa-error" role="alert">
                      {pairError}
                    </p>
                  )}
                </form>
              )
            ) : (
              <div className="wa-panel-stack">
                <div className="wa-qr-view">
                  {waQrData?.data ? (
                    <img
                      src={`data:${waQrData.mimetype || 'image/png'};base64,${waQrData.data}`}
                      alt="Kode QR WhatsApp WAHA"
                      width={168}
                      height={168}
                      className="wa-qr-img"
                    />
                  ) : (
                    <div className="wa-qr-placeholder" role="status">
                      <QrCode className="w-8 h-8 text-[#a39288]" aria-hidden="true" />
                      <p className="wa-qr-empty-text">
                        {isPreviewMode
                          ? 'QR asli muncul saat WAHA aktif.'
                          : waUnavailable
                            ? 'Server WhatsApp tidak terjangkau.'
                            : qrLoading
                              ? 'Menyiapkan kode QR…'
                              : 'QR belum tersedia.'}
                      </p>
                    </div>
                  )}
                  <p className="wa-hint wa-qr-caption">
                    {waQrData?.data
                      ? 'Pindai dari Perangkat Tertaut (15 dtk).'
                      : 'Atau pilih Kode HP untuk 1 ponsel.'}
                  </p>
                </div>

                {!isPreviewMode && (
                  <button
                    type="button"
                    disabled={qrLoading || waUnavailable}
                    onClick={onRefreshWaQr}
                    className="wa-card-action"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${qrLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{qrLoading ? 'Memuat QR…' : 'Muat ulang QR'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </Panel>

      <Modal
        open={confirmLogoutOpen}
        onClose={() => !logoutLoading && setConfirmLogoutOpen(false)}
        title="Putuskan WhatsApp Dapur?"
        subtitle="Bot tidak akan menerima atau mengirim pesan sampai ditautkan ulang."
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127] m-0">
            Sesi perangkat <strong>{config.wa_status?.me_phone || 'saat ini'}</strong> akan dikeluarkan dari server WAHA.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={logoutLoading}
              onClick={() => setConfirmLogoutOpen(false)}
              className="btn-ghost min-h-[44px]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={logoutLoading}
              onClick={async () => {
                try {
                  await onLogoutWa();
                  setConfirmLogoutOpen(false);
                } catch {
                  // Toast error already displayed by action handler.
                }
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[#b42318] hover:bg-[#912018] text-white text-sm font-bold disabled:opacity-60"
            >
              {logoutLoading ? 'Memutuskan…' : 'Ya, Putuskan'}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
