import React, { useCallback, useState } from 'react';
import logo from '../../generated/namirims-logo-216.avif';
import { photo } from '../../lib/foodAssets';
import { IconArrowLeft } from '../../components/Icons.jsx';
import { AuthModal } from './AuthModal.jsx';
import { GoogleSignIn } from './GoogleSignIn.jsx';
import { WhatsAppLink } from './WhatsAppLink.jsx';

export function SignInPage({ adminLogin, onAuthenticated, onBack, packageCode, packages, notice }) {
  const selected = packageCode && packages.find((p) => p.code?.toUpperCase() === packageCode.toUpperCase());
  const [manual, setManual] = useState(adminLogin ? 'admin' : null);
  const [account, setAccount] = useState(null);
  const handleGoogle = useCallback((result) => {
    if (result.user) onAuthenticated(result.user);
    else setAccount(result);
  }, [onAuthenticated]);

  return (
    <main className="entry min-h-dvh w-full flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-[420px]" inert={Boolean(manual)}>
        <button type="button" className="mb-3 min-h-11 flex items-center gap-2 text-sm font-bold text-[#73554a]" onClick={onBack}>
          <IconArrowLeft className="w-4 h-4" /> Beranda
        </button>
        <div className="surface-card text-center overflow-hidden">
          <img {...photo('hero-2', '(max-width: 452px) 93vw, 420px')} alt="" className="w-full h-28 object-cover" />
          <div className="relative -mt-9 px-5 pb-5 sm:px-8 sm:pb-7">
            <img src={logo} alt="" width="72" height="72" className="mx-auto rounded-full bg-white p-1" />
            <p className="mt-2 mb-5 text-sm font-bold">Namirims Catering</p>
            {account ? (
              <WhatsAppLink account={account} onAuthenticated={onAuthenticated} onCancel={() => setAccount(null)} />
            ) : (
              <>
                <h1 className="text-[28px] font-extrabold tracking-tight">{selected ? 'Lanjutkan pesanan' : 'Masuk ke Namirims'}</h1>
                <p className="mt-2 mb-6 text-sm text-[#73554a]">
                  {selected ? selected.name + ' · Rp' + selected.price_idr.toLocaleString('id-ID') : 'Masuk untuk memesan paket dan mengatur jadwal makanmu.'}
                </p>
                {notice && <p role="status" className="-mt-2 mb-5 text-sm font-bold text-[#861826]">{notice}</p>}
                {!manual && <GoogleSignIn onResult={handleGoogle} />}
                <button type="button" onClick={() => setManual('student')} className="btn-primary-blue w-full text-sm">
                  Masuk dengan nomor WhatsApp
                </button>
                <p className="mt-3 text-sm text-[#73554a]">
                  Belum punya akun?{' '}
                  <button type="button" onClick={() => setManual('register')} className="min-h-11 font-bold text-[#861826]">
                    Daftar
                  </button>
                </p>
                <button type="button" onClick={() => setManual('admin')} className="min-h-11 text-sm font-semibold text-[#73554a]">
                  Masuk sebagai Admin
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {manual && (
        <AuthModal open adminOnly={manual === 'admin'} initialMode={manual === 'register' ? 'register' : 'login'}
          onClose={() => setManual(null)} onAuthenticated={onAuthenticated} />
      )}
    </main>
  );
}
