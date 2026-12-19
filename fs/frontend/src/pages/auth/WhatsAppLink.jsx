import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { checkWhatsApp } from './whatsapp.js';

const linkStyle = 'min-h-11 text-sm font-bold text-[#125CE0]';
const fieldStyle = 'mt-2 min-h-12 w-full px-3 rounded-xl border border-[#C5D1E0] text-base';

export function WhatsAppLink({ account, onAuthenticated, onCancel }) {
  const url = account.wa_url?.startsWith('https://wa.me/') ? account.wa_url : null;
  const [step, setStep] = useState(url ? 'connect' : 'manual');
  const [phone, setPhone] = useState('');
  const [hint, setHint] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const resendAt = useRef(0);
  const request = useRef(null);

  useEffect(() => {
    const expiry = window.setTimeout(() => {
      request.current?.abort();
      setStep('expired');
      setBusy(false);
      setError('Waktu verifikasi habis. Silakan masuk lagi dengan Google.');
    }, 15 * 60 * 1000);
    return () => {
      window.clearTimeout(expiry);
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => {
      setCooldown(Math.max(0, Math.min(cooldown - 1, Math.ceil((resendAt.current - Date.now()) / 1000))));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  function showOtp(data) {
    setHint(data.phone_hint);
    setOtp('');
    setStep('verify');
    resendAt.current = Date.now() + 60000;
    setCooldown(60);
    setError('');
  }

  function showError(err) {
    if (err.response?.status === 401) setStep('expired');
    setError(err.response?.data?.error?.message || 'Sambungan terputus. Silakan coba lagi.');
  }

  useEffect(() => {
    if (step !== 'waiting') return;
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    let timer;
    const deadline = Date.now() + 90000;
    async function poll() {
      try {
        const result = await checkWhatsApp(api, signal);
        if (signal.aborted) return;
        if (result) return showOtp(result);
        if (Date.now() < deadline) {
          timer = window.setTimeout(poll, 2500);
        } else {
          setStep('retry');
          setError('Nomor belum terdeteksi. Pastikan pesan sudah terkirim atau masukkan nomor secara manual.');
        }
      } catch (err) {
        if (signal.aborted) return;
        setStep('retry');
        showError(err);
      }
    }
    poll();
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [step]);

  async function submit(verify) {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      if (verify) {
        const { data } = await api.googleVerify(otp, controller.signal);
        if (!controller.signal.aborted) onAuthenticated(data.user);
      } else {
        const { data } = await api.googleOtp(step === 'manual' ? phone : null, controller.signal);
        if (!controller.signal.aborted) showOtp(data);
      }
    } catch (err) {
      if (!controller.signal.aborted) showError(err);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-extrabold tracking-tight">
        {step === 'verify' ? 'Verifikasi WhatsApp' : 'Hubungkan WhatsApp'}
      </h1>
      {step !== 'verify' && step !== 'expired' && (
        <p className="text-sm text-[#526071] wrap-anywhere">
          Halo, {account.full_name}! Nomor yang kamu verifikasi akan disimpan untuk konfirmasi pesanan dan perubahan jadwal makan.
        </p>
      )}
      {['connect', 'waiting', 'retry'].includes(step) && (
        <div className="space-y-3">
          <p className="text-sm font-semibold">
            Kirim pesan yang sudah terisi, lalu kembali ke halaman ini untuk menerima OTP.
          </p>
          {step === 'waiting' ? (
            <p role="status" className="text-sm text-[#0F766E]">Menunggu pesan WhatsApp…</p>
          ) : step === 'retry' ? (
            <button type="button" className="btn-ghost w-full" onClick={() => { setError(''); setStep('waiting'); }}>
              Cek lagi
            </button>
          ) : null}
          <a href={url} target="_blank" rel="noopener noreferrer"
            onClick={() => { setError(''); setStep('waiting'); }}
            className="min-h-12 rounded-full flex items-center justify-center text-sm font-bold bg-[#0F766E] hover:bg-[#115E59] text-white">
            {step === 'connect' ? 'Hubungkan WhatsApp' : 'Buka WhatsApp lagi'}
          </a>
          <button type="button" className={linkStyle} onClick={() => { setError(''); setStep('manual'); }}>
            Masukkan nomor manual
          </button>
        </div>
      )}
      {(step === 'manual' || step === 'verify') && (
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); submit(step === 'verify'); }}>
          {step === 'manual' ? (
            <label className="block text-left text-sm font-bold">
              Nomor WhatsApp
              <input type="tel" autoComplete="tel" required placeholder="0812xxxxxxxx" disabled={busy}
                value={phone} onChange={(event) => setPhone(event.target.value)} className={fieldStyle} />
            </label>
          ) : (
            <>
              <p className="text-sm text-[#526071]" role="status">
                Kode dikirim ke {hint} dan berlaku 5 menit. Jangan berikan kode kepada siapa pun.
              </p>
              <label className="block text-sm font-bold">
                Kode OTP WhatsApp
                <input type="text" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" disabled={busy}
                  maxLength={6} placeholder="6 digit" value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, ''))}
                  className={fieldStyle + ' text-center tracking-widest tabular-nums'} />
              </label>
            </>
          )}
          <button type="submit" className="btn-primary-blue w-full text-sm" disabled={busy}>
            {busy ? 'Memproses…' : step === 'manual' ? 'Kirim OTP' : 'Verifikasi dan masuk'}
          </button>
          {step === 'verify' && (
            <button type="button" className={linkStyle} disabled={busy || cooldown > 0} onClick={() => submit(false)}>
              {cooldown ? 'Kirim ulang dalam ' + cooldown + ' detik' : 'Kirim ulang OTP'}
            </button>
          )}
        </form>
      )}
      {error && <p role="alert" className="text-sm text-[#C42424]">{error}</p>}
      <button type="button" className="min-h-11 text-sm font-semibold text-[#526071]" disabled={busy} onClick={onCancel}>
        Kembali ke halaman masuk
      </button>
    </section>
  );
}
