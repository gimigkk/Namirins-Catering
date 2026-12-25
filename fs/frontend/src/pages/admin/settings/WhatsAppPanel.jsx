import React from 'react';
import { Panel } from '../../../components/Panel.jsx';

function PreviewQrSvg() {
  const size = 21;
  const cells = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inTL = r < 7 && c < 7;
      const inTR = r < 7 && c >= size - 7;
      const inBL = r >= size - 7 && c < 7;
      let fill = false;
      if (inTL || inTR || inBL) {
        const lr = inBL ? r - (size - 7) : r;
        const lc = inTR ? c - (size - 7) : c;
        fill =
          lr === 0
          || lr === 6
          || lc === 0
          || lc === 6
          || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
      } else {
        fill = ((r * 17 + c * 31 + r * c * 7) % 11) < 5;
      }
      if (fill) cells.push(<rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#361413" />);
    }
  }
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={144}
      height={144}
      className="wa-qr-svg"
      role="img"
      aria-label="Kode QR tautan WhatsApp Dapur"
    >
      <rect width={size} height={size} fill="#ffffff" />
      {cells}
    </svg>
  );
}

export function WhatsAppPanel({
  config,
  waQrData,
  waWorking,
  isPreviewMode,
  waMode,
  setWaMode,
  pairPhone,
  setPairPhone,
  pairCode,
  pairError,
  pairLoading,
  pairCopied,
  openWa,
  onToggleWa,
  onRefreshWaStatus,
  onSubmitPairCode,
  onCopyPairCode,
}) {
  return (
          <Panel
            headingId="waha-heading"
            title="WhatsApp Dapur"
            collapsible
            open={openWa}
            onToggle={onToggleWa}
            meta={waWorking ? 'Terhubung' : 'Belum terhubung'}
            metaTone={waWorking ? 'ok' : 'danger'}
            tone={waWorking ? 'default' : 'danger'}
          >
            <div className="settings-tray-card-body">
              <div className="wa-status-row">
                <p className={`text-xs font-semibold ${waWorking ? 'text-[#2f6849]' : 'text-[#821422]'}`}>
                  {waWorking
                    ? `Aktif · ${config.wa_status?.me_phone || 'Nomor terhubung'}`
                    : 'Pindai QR untuk menautkan bot.'}
                </p>
                <button
                  type="button"
                  onClick={onRefreshWaStatus}
                  className="wa-check-btn"
                >
                  Cek status
                </button>
              </div>

              {waMode === 'qr' ? (
                <div className="space-y-3">
                  <div className="wa-qr-box">
                    {waQrData ? (
                      <img
                        src={`data:${waQrData.mimetype || 'image/png'};base64,${waQrData.data}`}
                        alt="Kode QR tautan WhatsApp Dapur"
                        width={144}
                        height={144}
                        className="wa-qr-svg"
                      />
                    ) : (
                      <PreviewQrSvg />
                    )}
                    <p className="text-[11.5px] text-[#735f54] text-center leading-snug">
                      {isPreviewMode
                        ? 'Pratinjau QR — sambungkan server WA untuk QR aktif.'
                        : 'WhatsApp > Perangkat Tertaut > Tautkan Perangkat'}
                    </p>
                  </div>

                  <div className="wa-divider">atau</div>
                  <button
                    type="button"
                    onClick={() => setWaMode('pair')}
                    className="wa-switch-link"
                  >
                    Tautkan dengan kode nomor HP
                  </button>
                </div>
              ) : (
                <form onSubmit={onSubmitPairCode} className="space-y-3">
                  <p className="text-xs text-[#735f54] leading-relaxed">
                    Tautkan langsung dari 1 ponsel tanpa kamera dengan kode 8 karakter.
                  </p>
                  <div>
                    <label htmlFor="wa-pair-phone" className="settings-field-label">
                      Nomor WhatsApp Dapur
                    </label>
                    <input
                      id="wa-pair-phone"
                      type="tel"
                      required
                      placeholder="0812xxxxxxxx"
                      value={pairPhone}
                      onChange={(e) => setPairPhone(e.target.value)}
                      className="settings-input"
                    />
                  </div>
                  <button type="submit" disabled={pairLoading} className="w-full btn-primary-blue text-sm min-h-[44px]">
                    {pairLoading ? 'Meminta kode…' : 'Minta Kode Tautan'}
                  </button>

                  {pairError && (
                    <p className="text-xs font-bold text-[#b42318]" role="alert">
                      {pairError}
                    </p>
                  )}

                  {pairCode && (
                    <div className="p-3.5 rounded-xl bg-[#f5f5f5] border border-[#e5e5e5] text-center space-y-2">
                      <p className="text-xs text-[#735f54]">
                        Masukkan kode di WhatsApp &gt; Perangkat Tertaut
                      </p>
                      <p className="text-xl font-extrabold tracking-[0.14em] text-[#361413] tabular-nums">
                        {pairCode}
                      </p>
                      <button
                        type="button"
                        onClick={onCopyPairCode}
                        className="btn-ghost text-xs min-h-[40px]"
                      >
                        {pairCopied ? 'Kode Tersalin' : 'Salin Kode'}
                      </button>
                    </div>
                  )}

                  <div className="wa-divider">atau</div>
                  <button
                    type="button"
                    onClick={() => setWaMode('qr')}
                    className="wa-switch-link"
                  >
                    Kembali ke Scan QR
                  </button>
                </form>
              )}
            </div>
          </Panel>
  );
}
