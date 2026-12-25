import React, { useEffect, useState } from 'react';
import { extractApiError } from '../../../../lib/api.js';

export const technicalStateLabel = {
  empty: 'Belum ada data',
  pending: 'Menunggu data lengkap',
  stale: 'Periode sudah lewat',
  error: 'Gagal memuat data',
  ready: 'Tersedia',
};

export function useAnalytics(load, dependencies, previewValue = null, isPreviewMode = false) {
  const [data, setData] = useState(isPreviewMode ? previewValue : null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!isPreviewMode);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (isPreviewMode) {
      setData(previewValue);
      setError('');
      setLoading(false);
      return undefined;
    }
    let alive = true;
    let busy = false;
    setData(null);
    setError('');
    setLoading(true);
    async function run() {
      if (busy) return;
      busy = true;
      try {
        const result = await load();
        if (alive) {
          setData(result.data);
          setError('');
        }
      } catch (e) {
        if (alive) setError(extractApiError(e, 'Gagal memuat data analitik.'));
      } finally {
        busy = false;
        if (alive) setLoading(false);
      }
    }
    run();
    const id = setInterval(run, 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, refresh, isPreviewMode]);

  return { data, error, loading, retry: () => setRefresh((v) => v + 1) };
}

export function RequestState({ request }) {
  return (
    <>
      {request.loading && <p role="status" className="text-sm text-[#755347]">Memuat data…</p>}
      {request.error && (
        <p role="alert" className="text-sm text-[#9e1c14]">
          {request.error} {request.data && '— menampilkan data terakhir.'}{' '}
          <button
            type="button"
            className="inline-flex items-center min-h-[44px] px-1 underline font-semibold text-[#821422]"
            onClick={request.retry}
          >
            Coba lagi
          </button>
        </p>
      )}
    </>
  );
}
