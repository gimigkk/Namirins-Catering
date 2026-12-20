import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal.jsx';
import { api, extractApiError, normalizePhone } from '../../lib/api.js';

function customerError(error) {
  if (!error.response) return 'Tidak bisa terhubung. Periksa koneksi internetmu dan coba lagi.';
  if (error.response.status === 429) return 'Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi.';
  if (error.response.status >= 500) return 'Layanan akun sedang terganggu. Coba lagi dalam beberapa menit.';
  return error.response.data?.error?.message || 'Periksa kembali data yang kamu masukkan.';
}

export function AuthModal({
  open,
  onClose,
  isPreviewMode,
  onAuthenticated,
  initialMode = 'login',
  adminOnly = false,
}) {
  const [mode, setMode] = useState(initialMode);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const inFlight = useRef(false);
  const otpInput = useRef(null);
  const [sending, setSending] = useState(false);
  const [lastRequest, setLastRequest] = useState(null);
  const [seconds, setSeconds] = useState(0);
  const cooldown = lastRequest?.phone === normalizePhone(phone) ? seconds : 0;

  useEffect(() => {
    if (!lastRequest) return;
    const timer = window.setInterval(() => {
      const remaining = Math.ceil((lastRequest.until - Date.now()) / 1000);
      setSeconds(Math.max(0, remaining));
      if (remaining <= 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lastRequest]);

  async function handleRequestOtp() {
    if (!adminOnly && (inFlight.current || cooldown)) return;
    const normalized = normalizePhone(phone);
    if (!adminOnly && !/^62[0-9]{8,13}$/.test(normalized)) {
      setErrorMsg('Cek nomor WhatsApp. Gunakan format 08 atau +628 diikuti nomor lengkap.');
      return;
    }
    if (!normalized) {
      setErrorMsg('Masukkan nomor WhatsApp terlebih dahulu.');
      return;
    }
    if (!adminOnly) {
      inFlight.current = true;
      setSending(true);
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      if (isPreviewMode) {
        setOtpSent(true);
        setStatusMsg('Mode pratinjau: gunakan kode OTP contoh 123456.');
      } else {
        await api.requestOtp({
          phone: normalized,
          purpose: mode === 'reset' ? 'RESET_PASSWORD' : 'REGISTER',
        });
        setOtpSent(true);
        setStatusMsg('Masukkan kode dari WhatsApp dalam 5 menit.');
      }
      if (!adminOnly) {
        setLastRequest({ phone: normalized, until: Date.now() + 60000 });
        setSeconds(60);
        setOtp('');
        otpInput.current?.focus();
      }
    } catch (err) {
      setErrorMsg(adminOnly ? extractApiError(err) : customerError(err));
    } finally {
      if (!adminOnly) setSending(false);
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!adminOnly && inFlight.current) return;
    if (!adminOnly && !/^62[0-9]{8,13}$/.test(normalizePhone(phone))) {
      setErrorMsg('Cek nomor WhatsApp. Gunakan format 08 atau +628 diikuti nomor lengkap.');
      return;
    }
    if (!adminOnly) inFlight.current = true;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    const normalized = normalizePhone(phone);

    try {
      if (isPreviewMode) {
        onAuthenticated?.({ role: 'ADMIN', full_name: fullName || 'Admin Dapur', phone: normalized });
        onClose();
        return;
      }

      if (mode === 'login') {
        const res = await api.login({ phone: normalized, password });
        onAuthenticated?.(res.data?.user);
        onClose();
      } else if (mode === 'register') {
        const res = await api.register({
          phone: normalized,
          password,
          full_name: fullName,
          otp_code: otp.trim(),
        });
        onAuthenticated?.(res.data?.user);
        onClose();
      } else {
        await api.resetPassword({
          phone: normalized,
          password,
          otp_code: otp.trim(),
        });
        setStatusMsg('Kata sandi berhasil diperbarui. Silakan masuk kembali.');
        setMode('login');
      }
    } catch (err) {
      setErrorMsg(adminOnly ? extractApiError(err) : customerError(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === 'login'
          ? adminOnly
            ? 'Masuk ke Portal Dapur'
            : 'Masuk ke Namirims'
          : mode === 'register'
            ? 'Daftar Akun Mahasiswa'
            : 'Atur Ulang Kata Sandi'
      }
      subtitle={
        mode === 'login'
          ? 'Gunakan nomor WhatsApp dan kata sandi akunmu.'
          : 'Verifikasi nomor WhatsApp dengan kode OTP.'
      }
    >
      <div className="auth-fields space-y-4">
        <div
          className={`grid ${adminOnly ? 'grid-cols-2' : 'grid-cols-3'} gap-1 p-1 rounded-xl bg-[#f9ecdc]`}
        >
          {[
            { id: 'login', label: 'Masuk' },
            { id: 'register', label: 'Daftar' },
            { id: 'reset', label: 'Lupa Sandi' },
          ]
            .filter((tab) => !adminOnly || tab.id !== 'register')
            .map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={mode === tab.id}
                disabled={busy}
                onClick={() => {
                  setMode(tab.id);
                  setOtp('');
                  setOtpSent(false);
                  setPassword('');
                  setErrorMsg('');
                  setStatusMsg('');
                }}
                className={`min-h-[40px] rounded-[10px] text-xs font-extrabold transition-colors ${
                  mode === tab.id
                    ? 'bg-[#851827] text-white shadow-xs'
                    : 'text-[#5C3A2E] hover:text-[#240905]'
                }`}
              >
                {tab.label}
              </button>
            ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="block text-xs font-bold text-[#4A281E] mb-1">
                Nama Lengkap
              </label>
              <input
                id="auth-name"
                type="text"
                required
                placeholder="Nama Anda"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-phone" className="block text-xs font-bold text-[#4A281E] mb-1">
              Nomor WhatsApp
            </label>
            <div className="flex gap-2">
              <input
                id="auth-phone"
                readOnly={sending}
                type="tel"
                autoComplete="tel"
                required
                placeholder="0812xxxxxxxx"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (!adminOnly) setErrorMsg('');
                  setOtpSent(false);
                  setOtp('');
                  setStatusMsg('');
                }}
                className="min-w-0 flex-1 min-h-[44px] px-3 rounded-xl border border-[#d7b99e] text-sm"
              />
              {mode !== 'login' && (
                <button
                  type="button"
                  disabled={busy || cooldown > 0}
                  onClick={handleRequestOtp}
                  className="btn-ghost text-xs shrink-0"
                >
                  {sending ? 'Mengirim…' : cooldown ? 'Ulang ' + cooldown + ' dtk' : otpSent ? 'Kirim ulang' : 'Kirim OTP'}
                </button>
              )}
            </div>
          </div>

          {mode !== 'login' && (
            <div>
              <label htmlFor="auth-otp" className="block text-xs font-bold text-[#4A281E] mb-1">
                Kode WhatsApp (6 digit)
              </label>
              <input
                id="auth-otp"
                ref={otpInput}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                placeholder={otpSent ? '6 digit' : 'Kirim OTP dahulu'}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905] tracking-widest tabular-nums"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-pass" className="block text-xs font-bold text-[#4A281E] mb-1">
              {mode === 'reset' ? 'Kata Sandi Baru' : 'Kata Sandi'}
            </label>
            <input
              id="auth-pass"
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={6}
              placeholder={mode === 'login' ? 'Kata sandi' : 'Minimal 6 karakter'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
            />
          </div>

          {statusMsg && (
            <p className="text-xs font-bold text-[#0F766E]" role="status">
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p className="text-xs font-bold text-[#851827]" role="alert">
              {errorMsg}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-primary-brand w-full text-sm" aria-busy={busy}>
            {busy && !sending
              ? 'Memproses...'
              : mode === 'login'
                ? 'Masuk'
                : mode === 'register'
                  ? 'Verifikasi & Daftar'
                  : 'Simpan Kata Sandi Baru'}
          </button>
        </form>
      </div>
    </Modal>
  );
}
