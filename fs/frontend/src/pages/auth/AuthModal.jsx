import React, { useState } from 'react';
import namirimsLogo from '../../assets/namirims-logo.png';
import { Modal } from '../../components/Modal.jsx';
import { api, extractApiError, normalizePhone } from '../../lib/api.js';

export function AuthModal({ open, onClose, isPreviewMode, onAuthenticated, initialMode = 'login', adminOnly = false }) {
  const [mode, setMode] = useState(initialMode);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  async function handleRequestOtp() {
    const normalized = normalizePhone(phone);
    if (!normalized) {
      setErrorMsg('Masukkan nomor WhatsApp terlebih dahulu.');
      return;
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
        setStatusMsg('Kode OTP 6 digit telah dikirim ke WhatsApp Anda (berlaku 5 menit).');
      }
    } catch (err) {
      setErrorMsg(extractApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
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
      setErrorMsg(extractApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        mode === 'login'
          ? (adminOnly ? 'Masuk ke Portal Dapur' : 'Masuk ke Namirims')
          : mode === 'register'
            ? 'Daftar Akun Mahasiswa'
            : 'Atur Ulang Kata Sandi'
      }
      subtitle={mode === 'login' ? 'Gunakan nomor WhatsApp dan kata sandi akunmu.' : 'Verifikasi nomor WhatsApp dengan kode OTP.'}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#FFF8EB] border border-[#E8D6B5]">
          <img
            src={namirimsLogo}
            alt="Logo Namirims Catering"
            width={48}
            height={48}
            className="w-12 h-12 object-contain shrink-0 select-none"
          />
          <div>
            <p className="text-sm font-extrabold text-[#240905]">Namirims Catering</p>
            <p className="text-xs text-[#5C3A2E]">
              Asrama IPB, Asrama Cifor, &amp; Kost Mahasiswa
            </p>
          </div>
        </div>

<<<<<<< HEAD
        <div className={`grid ${adminOnly ? 'grid-cols-2' : 'grid-cols-3'} gap-1 p-1 rounded-xl bg-[#EDF2F8]`}>
=======
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#FFF8EB] border border-[#E8D6B5]" role="tablist">
>>>>>>> origin/landing-page
          {[
            { id: 'login', label: 'Masuk' },
            { id: 'register', label: 'Daftar' },
            { id: 'reset', label: 'Lupa Sandi' },
          ].filter((tab) => !adminOnly || tab.id !== 'register').map((tab) => (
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
                mode === tab.id ? 'bg-[#C81D08] text-white shadow-xs' : 'text-[#5C3A2E] hover:text-[#240905]'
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
                type="tel"
                autoComplete="tel"
                required
                placeholder="0812xxxxxxxx"
                value={phone}
<<<<<<< HEAD
                onChange={(e) => {
                  setPhone(e.target.value);
                  setOtpSent(false);
                  setOtp('');
                  setStatusMsg('');
                }}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-[#C5D1E0] text-sm"
=======
                onChange={(e) => setPhone(e.target.value)}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-[#D6BC8E] bg-white text-sm text-[#240905]"
>>>>>>> origin/landing-page
              />
              {mode !== 'login' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRequestOtp}
                  className="btn-ghost text-xs shrink-0"
                >
                  Kirim OTP
                </button>
              )}
            </div>
          </div>

          {mode !== 'login' && (
            <div>
              <label htmlFor="auth-otp" className="block text-xs font-bold text-[#4A281E] mb-1">
                Kode OTP WhatsApp (6 Digit)
              </label>
              <input
                id="auth-otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                placeholder={otpSent ? 'Masukkan 6 digit OTP' : 'Klik Kirim OTP dulu'}
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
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
              placeholder="Minimal 6 karakter"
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
            <p className="text-xs font-bold text-[#C81D08]" role="alert">
              {errorMsg}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-primary-brand w-full text-sm">
            {busy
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
