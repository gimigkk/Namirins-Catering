import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, extractApiError } from '../../lib/api.js';

const field = 'min-h-[42px] rounded-lg border border-[#DFE6EF] bg-white px-2 text-sm text-[#111827] min-w-0';
const percent = value => value == null ? '—' : `${(value * 100).toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`;
const number = value => value == null ? '—' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 });
const label = value => value ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z')) : '—';
const datetime = value => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(value)) + ' WIB' : '—';
const statusText = { empty: 'Belum ada data', pending: 'Menunggu data lengkap', stale: 'Data terakhir (pembaruan belum tersedia)', error: 'Gagal memuat data', ready: 'Data tersedia' };
const sourceText = source => source === 'synthetic' ? 'Simulasi (sintetis)' : 'Operasional';

function useAnalytics(load, dependencies) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let alive = true, busy = false;
    setData(null); setError(''); setLoading(true);
    async function run() {
      if (busy) return;
      busy = true;
      try {
        const result = await load();
        if (alive) { setData(result.data); setError(''); }
      } catch (e) {
        if (alive) setError(extractApiError(e, 'Gagal memuat analitik.'));
      } finally {
        busy = false;
        if (alive) setLoading(false);
      }
    }
    run();
    const id = setInterval(run, 15000);
    return () => { alive = false; clearInterval(id); };
    // The dependency list consists of the request parameters, not the render-time callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, refresh]);
  return { data, error, loading, retry: () => setRefresh(v => v + 1) };
}

function RequestState({ request }) {
  return (
    <>
      {request.loading && <p role="status" className="text-sm text-[#526071]">Memuat data…</p>}
      {request.error && (
        <p role="alert" className="text-sm text-[#C42424]">
          {request.error} {request.data && ' · Menampilkan data terakhir.'}{' '}
          <button type="button" className="underline font-semibold" onClick={request.retry}>Coba lagi</button>
        </p>
      )}
    </>
  );
}

function Source({ source }) {
  return <span className="inline-block rounded-md bg-[#E6F6F4] px-2.5 py-1 text-[11px] font-extrabold text-[#0F766E]">{sourceText(source)}</span>;
}

function Metric({ title, value }) {
  return (
    <div className="min-w-0 rounded-xl bg-[#F4F7FC] p-3">
      <div className="text-xs text-[#526071]">{title}</div>
      <div className="text-xl font-bold text-[#111827] break-words">{value}</div>
    </div>
  );
}

function ForecastPanel() {
  const [selection, setSelection] = useState(''), [week, setWeek] = useState('all'), [notice, setNotice] = useState(''), [submitting, setSubmitting] = useState(false);
  const forecast = useAnalytics(() => api.getDemandForecast({ ...(selection && { edition_id: selection }), week }), [selection, week]);
  const history = useAnalytics(api.getForecastEditions, []);
  const job = useAnalytics(api.getForecastJob, []);
  const edition = forecast.data?.edition;
  const evaluation = useAnalytics(() => edition ? api.getForecastEvaluation(edition.id) : Promise.resolve({ data: null }), [edition?.id]);
  const active = ['QUEUED', 'RUNNING', 'RETRY_WAIT'].includes(job.data?.job?.status);
  const metrics = evaluation.data?.evaluation?.metrics;

  async function trigger() {
    if (!window.confirm('Latih ulang forecast menggunakan sisa siklus berjalan?')) return;
    setSubmitting(true); setNotice('');
    try {
      await api.triggerForecast({ confirmed: true, request_key: crypto.randomUUID() });
      setNotice('Job retraining diterima.');
      job.retry();
    } catch (e) {
      setNotice(extractApiError(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="surface-card p-4 sm:p-5 space-y-4 min-w-0" aria-labelledby="ds-forecast-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ds-forecast-title" className="font-extrabold text-base text-[#111827]">Estimasi kebutuhan porsi</h2>
        {edition && <Source source={edition.source} />}
      </div>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Edisi forecast" className={`${field} max-w-full`} value={selection} onChange={e => setSelection(e.target.value)}>
          <option value="">Edisi terbaru</option>
          {history.data?.editions?.map(e => (
            <option value={e.id} key={e.id}>
              {label(e.cycle_start)}–{label(e.cycle_end)} · {sourceText(e.source)} · {datetime(e.published_at)}
            </option>
          ))}
        </select>
        <select aria-label="Minggu forecast" className={field} value={week} onChange={e => setWeek(e.target.value)}>
          <option value="all">Semua minggu</option>
          <option value="1">Minggu 1</option>
          <option value="2">Minggu 2</option>
        </select>
      </div>
      <RequestState request={forecast} />
      <RequestState request={history} />
      {edition ? (
        <>
          <p className="text-xs text-[#526071]">{edition.cycle_start} – {edition.cycle_end} · Model {edition.model_name} · {edition.coverage.published_slots}/{edition.coverage.expected_slots} slot</p>
          <p className="text-xs text-[#526071]">Origin {edition.origin} · Terbit {datetime(edition.published_at)} · Latih {edition.training_start ?? '—'} – {edition.training_end ?? '—'} · {statusText[forecast.data.state]}</p>
          {edition.source === 'synthetic' && job.data?.operational_history_days != null && (
            <p className="text-xs text-[#526071]">Histori operasional {job.data.operational_history_days}/84 hari minimum.</p>
          )}
          {edition.source_reason === 'operational_history_incomplete' && (
            <p className="text-xs text-amber-700">Fallback simulasi karena histori operasional belum lengkap.</p>
          )}
          <div className="h-[260px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={forecast.data.rows} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="forecast_date" tickFormatter={label} tick={{ fill: '#526071', fontSize: 10 }} />
                <YAxis tick={{ fill: '#526071', fontSize: 11 }} />
                <Tooltip labelFormatter={label} contentStyle={{ borderRadius: 12, borderColor: '#DFE6EF', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="morning" name="Pagi (porsi)" fill="#125CE0" radius={[6, 6, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="afternoon" name="Sore (porsi)" fill="#141A24" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-[#526071]">Slot tanpa prediksi ditampilkan kosong; porsi dapur hari ini mengikuti daftar masak.</p>
          {edition.comparison?.holdout?.models && (
            <details className="text-xs text-[#334155]">
              <summary className="cursor-pointer font-semibold">Evaluasi historis model (holdout)</summary>
              {Object.entries(edition.comparison.holdout.models).map(([name, report]) => (
                <p key={name}>{name} · MAE {number(report.total?.mae)} · RMSE {number(report.total?.rmse)} · MAPE {number(report.total?.mape_percent)}%</p>
              ))}
            </details>
          )}
          <RequestState request={evaluation} />
          {metrics ? (
            <>
              <div className="grid grid-cols-3 gap-2">
                <Metric title="MAE (porsi)" value={number(metrics.total?.mae)} />
                <Metric title="RMSE (porsi)" value={number(metrics.total?.rmse)} />
                <Metric title="MAPE" value={metrics.total?.mape_percent == null ? '—' : number(metrics.total.mape_percent) + '%'} />
              </div>
              <details className="text-sm text-[#334155]">
                <summary className="cursor-pointer font-semibold">Rincian evaluasi per minggu</summary>
                {['week_one', 'week_two'].map((key, i) => (
                  <p key={key}>
                    Minggu {i + 1}: MAE {number(metrics[key]?.mae)}, RMSE {number(metrics[key]?.rmse)}, MAPE {number(metrics[key]?.mape_percent)}%, {metrics[key]?.actual_count ?? 0} slot ({metrics[key]?.mape_excluded_zero_count ?? 0} aktual nol).
                  </p>
                ))}
              </details>
            </>
          ) : (
            <p className="text-sm text-[#526071]">
              Menunggu data aktual {evaluation.data?.expected_count != null ? `(${evaluation.data.available_count}/${evaluation.data.expected_count} slot)` : ''}
            </p>
          )}
        </>
      ) : !forecast.loading && <p className="text-sm text-[#526071]">Belum ada edisi forecast.</p>}
      <div className="border-t border-[#DFE6EF] pt-3 space-y-2">
        <RequestState request={job} />
        <p className="text-xs text-[#526071]">
          Job {job.data?.job?.status ?? 'Belum ada'} · Jadwal berikut {datetime(job.data?.next_automatic_at)}
          {active ? ` · Retry ${datetime(job.data?.job?.next_attempt_at)}` : ''}
          {job.data?.job?.error_code ? ` · ${job.data.job.error_code}` : ''}
        </p>
        <button type="button" disabled={active || submitting} className="btn-primary-blue text-sm disabled:opacity-50" onClick={trigger}>
          {submitting ? 'Memulai…' : 'Latih ulang'}
        </button>
        {notice && <p role="status" className="text-sm text-[#111827]">{notice}</p>}
      </div>
    </section>
  );
}

function SkipPanel() {
  const [source, setSource] = useState(''), [period, setPeriod] = useState('all'), [from, setFrom] = useState(''), [to, setTo] = useState(''), [dorm, setDorm] = useState('all'), [session, setSession] = useState('all');
  const validRange = period !== 'custom' || (from && to && from <= to);
  const request = useAnalytics(
    () => validRange
      ? api.getSkipMetrics({ ...(source && { source }), ...(period === 'custom' ? { from, to } : period === 'all' ? {} : { days: period }), dorm_cluster: dorm, session })
      : Promise.resolve({ data: null }),
    [source, period, from, to, dorm, session],
  );
  const data = request.data;
  const breakdown = data?.breakdown ?? [];
  const groups = [...new Set(breakdown.map(row => row.dorm_cluster))].map(name => ({
    dorm: name,
    ...Object.fromEntries(breakdown.filter(r => r.dorm_cluster === name).map(r => [r.session, r.skip_rate == null ? null : r.skip_rate * 100])),
  }));
  const valid = breakdown.filter(r => r.scheduled_count > 0);
  const max = valid.length ? Math.max(...valid.map(r => r.skip_rate)) : null;
  const top = valid.filter(r => r.skip_rate === max);

  function changeSource(value) { setSource(value); setPeriod(value === 'synthetic' ? 'all' : '7'); }

  return (
    <section className="surface-card p-4 sm:p-5 space-y-4 min-w-0" aria-labelledby="ds-skip-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ds-skip-title" className="font-extrabold text-base text-[#111827]">Pola skip historis</h2>
        {data && <Source source={data.source} />}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${field} px-3 font-semibold ${(source || data?.source) === 'operational' ? 'ring-2 ring-[#0F766E]' : ''}`}
          aria-pressed={(source || data?.source) === 'operational'}
          onClick={() => changeSource('operational')}
        >
          Operasional
        </button>
        <button
          type="button"
          className={`${field} px-3 font-semibold ${(source || data?.source) === 'synthetic' ? 'ring-2 ring-[#0F766E]' : ''}`}
          aria-pressed={(source || data?.source) === 'synthetic'}
          onClick={() => changeSource('synthetic')}
        >
          Simulasi
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <select aria-label="Periode skip" className={field} value={period} onChange={e => setPeriod(e.target.value)}>
          {(period === 'all' || source === 'synthetic' || data?.source === 'synthetic') && (
            <option value="all">{data?.source === 'operational' ? 'Default 7 hari' : 'Seluruh simulasi'}</option>
          )}
          <option value="7">7 hari</option>
          <option value="14">14 hari</option>
          <option value="30">30 hari</option>
          <option value="custom">Rentang kustom</option>
        </select>
        <select aria-label="Klaster" className={field} value={dorm} onChange={e => setDorm(e.target.value)}>
          {['all', 'Asrama IPB', 'Asrama Cifor', 'Kost'].map(v => <option value={v} key={v}>{v === 'all' ? 'Semua klaster' : v}</option>)}
        </select>
        <select aria-label="Sesi" className={field} value={session} onChange={e => setSession(e.target.value)}>
          <option value="all">Semua sesi</option>
          <option value="morning">Pagi</option>
          <option value="afternoon">Sore</option>
        </select>
        {period === 'custom' && (
          <>
            <input type="date" aria-label="Tanggal awal" className={field} value={from} onChange={e => setFrom(e.target.value)} />
            <input type="date" aria-label="Tanggal akhir" className={field} value={to} onChange={e => setTo(e.target.value)} />
          </>
        )}
      </div>
      {!validRange && <p className="text-sm text-[#C42424]">Pilih rentang tanggal yang valid.</p>}
      <RequestState request={request} />
      {data && (
        <>
          <p className="text-xs text-[#526071]">{data.requested_period.from ?? '—'} – {data.requested_period.to ?? '—'} · {data.coverage.complete_days}/{data.coverage.expected_days} hari lengkap · {statusText[data.state]}</p>
          <p className="text-xs text-[#526071]">Periode efektif {data.effective_period.from ?? '—'} – {data.effective_period.to ?? '—'}</p>
          <p className="text-xs text-[#526071]">Pembaruan {datetime(data.last_refreshed_at)} {data.refresh ? `· Refresh ${data.refresh.status}` : ''}</p>
          {data.coverage.missing_dates.length > 0 && (
            <details className="text-xs text-[#526071]">
              <summary>{data.coverage.missing_dates.length} tanggal belum lengkap</summary>
              {data.coverage.missing_dates.join(', ')}
            </details>
          )}
          {data.coverage.complete_days === 0 ? (
            <p className="text-sm text-[#526071]">{data.source === 'operational' ? 'Menunggu finalisasi hari lengkap.' : 'Belum ada data simulasi.'}</p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                <Metric title="Skip rate" value={percent(data.totals.skip_rate)} />
                <Metric title="Skip (porsi)" value={number(data.totals.skipped_count)} />
                <Metric title="Jadwal (porsi)" value={number(data.totals.scheduled_count)} />
              </div>
              {data.totals.scheduled_count === 0 && <p className="text-sm text-[#526071]">Tidak ada jadwal.</p>}
              <div className="h-[220px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.trend.map(r => ({ ...r, rate: r.skip_rate == null ? null : r.skip_rate * 100 }))} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="metric_date" tickFormatter={label} tick={{ fill: '#526071', fontSize: 10 }} />
                    <YAxis unit="%" tick={{ fill: '#526071', fontSize: 10 }} />
                    <Tooltip labelFormatter={label} formatter={v => `${number(v)}%`} contentStyle={{ borderRadius: 12, borderColor: '#DFE6EF', fontSize: 12 }} />
                    <Line isAnimationActive={false} name="Skip rate" type="monotone" dataKey="rate" stroke="#125CE0" strokeWidth={2} dot={false} connectNulls={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <div className="h-[220px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={groups} layout="vertical" margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                    <XAxis type="number" unit="%" tick={{ fill: '#526071', fontSize: 11 }} />
                    <YAxis type="category" dataKey="dorm" width={88} tick={{ fill: '#111827', fontSize: 11, fontWeight: 700 }} />
                    <Tooltip formatter={v => `${number(v)}%`} contentStyle={{ borderRadius: 12, borderColor: '#DFE6EF', fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar isAnimationActive={false} dataKey="morning" name="Pagi" fill="#125CE0" radius={[0, 6, 6, 0]} />
                    <Bar isAnimationActive={false} dataKey="afternoon" name="Sore" fill="#C42424" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left text-[#111827]">
                  <thead>
                    <tr className="text-[#526071]">
                      <th className="py-1.5">Klaster/sesi</th>
                      <th className="py-1.5">Skip</th>
                      <th className="py-1.5">Jadwal</th>
                      <th className="py-1.5">Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map(r => (
                      <tr key={r.dorm_cluster + r.session} className="border-t border-[#DFE6EF]">
                        <td className="py-1.5">{r.dorm_cluster} · {r.session === 'morning' ? 'Pagi' : 'Sore'}</td>
                        <td className="py-1.5">{r.skipped_count}</td>
                        <td className="py-1.5">{r.scheduled_count}</td>
                        <td className="py-1.5 font-semibold">{percent(r.skip_rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.source === 'synthetic' && (
                <p className="text-xs text-[#526071]">Hasil simulasi berbasis asumsi generator, belum menggambarkan pola operasional asli.</p>
              )}
              {data.recommendation_eligible && top.length > 0 ? (
                <p className="text-xs text-[#526071]">
                  {data.source === 'synthetic' ? 'Dalam simulasi' : 'Dalam periode terpilih'},{' '}
                  {top.length > 1 ? 'kategori dengan rasio skip tertinggi yang setara' : 'rasio skip tertinggi tercatat pada'}{' '}
                  {top.map(r => `${r.dorm_cluster} ${r.session === 'morning' ? 'pagi' : 'sore'} (${r.skipped_count}/${r.scheduled_count} jadwal; ${percent(r.skip_rate)})`).join(', ')}. Tinjau konfirmasi sebelum cutoff sesi.
                </p>
              ) : (
                <p className="text-xs text-[#526071]">Perbandingan pola memerlukan minimal tujuh tanggal lengkap dan dua kategori dengan jadwal.</p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}

export function AnalyticsDashboard() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0 items-start">
      <ForecastPanel />
      <SkipPanel />
    </div>
  );
}
