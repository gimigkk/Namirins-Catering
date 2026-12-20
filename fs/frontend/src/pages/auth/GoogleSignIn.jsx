import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = window.setTimeout(fail, 10000);
    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error('Google tidak dapat dimuat.'));
    }
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timeout);
      if (!window.google?.accounts?.id) return fail();
      resolve(window.google.accounts.id);
    };
    script.src = 'https://accounts.google.com/gsi/client?hl=id';
    script.async = true;
    document.head.append(script);
  });
}

export function GoogleSignIn({ onResult }) {
  const host = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const container = host.current;
    let submitted = false;

    async function signIn({ credential }) {
      if (signal.aborted || submitted) return;
      submitted = true;
      setState('signing-in');
      try {
        const { data } = await api.googleLogin(credential, signal);
        if (!signal.aborted) onResult(data);
      } catch (err) {
        if (!signal.aborted) {
          setState('error');
          setError(err.response?.data?.error?.message || 'Gagal masuk dengan Google.');
        }
      }
    }

    async function mount() {
      const { data } = await api.googleConfig(signal);
      if (signal.aborted) return;
      if (!data.client_id) return setState('disabled');
      const googleId = await loadGoogle();
      if (signal.aborted) return;
      googleId.initialize({ client_id: data.client_id, nonce: data.nonce, callback: signIn });
      googleId.renderButton(container, {
        type: 'standard', shape: 'pill', size: 'large', text: 'continue_with',
        width: Math.min(400, container.clientWidth), locale: 'id',
      });
      setState('ready');
    }

    mount().catch(() => {
      if (!signal.aborted) {
        setState('error');
        setError('Google belum bisa diakses. Kamu tetap bisa masuk dengan nomor WhatsApp.');
      }
    });
    return () => {
      controller.abort();
      container?.replaceChildren();
    };
  }, [attempt, onResult]);

  if (state === 'disabled') return null;
  return (
    <>
      <div ref={host} className={state === 'ready' || state === 'loading' ? 'w-full' : 'hidden'} />
      {state === 'error' ? (
        <div>
          <p role="alert" className="text-sm text-[#C42424]">{error}</p>
          <button type="button" className="min-h-11 text-sm font-bold text-[#861826]"
            onClick={() => { setState('loading'); setAttempt((value) => value + 1); }}>
            Coba lagi dengan Google
          </button>
        </div>
      ) : state !== 'ready' && (
        <p role="status" className="text-sm text-[#73554a]">
          {state === 'loading' ? 'Memuat Google…' : 'Memeriksa akun…'}
        </p>
      )}
      <div className="my-4 flex items-center gap-3 text-xs text-[#73554a]">
        <hr className="grow border-[#ebd4b9]" />atau<hr className="grow border-[#ebd4b9]" />
      </div>
    </>
  );
}
