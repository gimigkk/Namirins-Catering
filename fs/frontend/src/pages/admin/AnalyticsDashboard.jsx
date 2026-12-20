import React, { useEffect, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { api, extractApiError } from '../../lib/api.js';
import {
  buildForecastRows,
  CANONICAL_DORMS,
  describeAccuracy,
  describeForecastBanner,
  describeJobStatus,
  describeSkipSummary,
  formatDateRange,
  formatDayWithWeekday,
  formatDecimal,
  formatInt,
  formatMetricPercent,
  formatPercent,
  formatShortDate,
  formatWibDateTime,
  sessionShortLabel,
  sourceMeta,
  summarizeForecastByDorm,
  summarizeForecastRows,
} from './analyticsPresentation.js';

const field = 'min-h-[42px] rounded-lg border border-[#DFE6EF] bg-white px-2.5 text-sm text-[#111827] min-w-0';

const technicalStateLabel = {
  empty: 'Belum ada data',
  pending: 'Menunggu data lengkap',
  stale: 'Periode sudah lewat (menunggu pembaruan)',
  error: 'Gagal memuat data',
  ready: 'Tersedia',
};

function useAnalytics(load, dependencies) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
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
    // The dependency list consists of the request parameters, not the render-time callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, refresh]);

  return { data, error, loading, retry: () => setRefresh((v) => v + 1) };
}

function RequestState({ request }) {
  return (
    <>
      {request.loading && <p role="status" className="text-sm text-[#526071]">Memuat data…</p>}
      {request.error && (
        <p role="alert" className="text-sm text-[#C42424]">
          {request.error} {request.data && ' · Menampilkan data terakhir.'}{' '}
          <button type="button" className="underline font-semibold" onClick={request.retry}>
            Coba lagi
          </button>
        </p>
      )}
    </>
  );
}

function SourceBadge({ source }) {
  const meta = sourceMeta(source);
  const palette = meta.tone === 'amber'
    ? 'bg-[#FEF3C7] text-[#92400E]'
    : 'bg-[#E6F6F4] text-[#0F766E]';
  return (
    <span className={`inline-block rounded-md px-2.5 py-1 text-[11px] font-extrabold ${palette}`}>
      {meta.label}
    </span>
  );
}

function MetricCard({ title, value, subtext }) {
  return (
    <div className="min-w-0 rounded-xl bg-[#F4F7FC] p-3">
      <div className="text-xs text-[#526071] leading-snug">{title}</div>
      <div className="mt-0.5 text-lg sm:text-xl font-extrabold text-[#111827] tabular-nums break-words">
        {value}
      </div>
      {subtext && <div className="mt-0.5 text-[11px] text-[#526071] truncate">{subtext}</div>}
    </div>
  );
}

function ForecastPanel() {
  const [selection, setSelection] = useState('');
  const [week, setWeek] = useState('all');
  const [dorm, setDorm] = useState('all');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const forecast = useAnalytics(
    () => api.getDemandForecast({ ...(selection && { edition_id: selection }), week }),
    [selection, week],
  );
  const history = useAnalytics(api.getForecastEditions, []);
  const job = useAnalytics(api.getForecastJob, []);
  const edition = forecast.data?.edition;
  const evaluation = useAnalytics(
    () => (edition ? api.getForecastEvaluation(edition.id) : Promise.resolve({ data: null })),
    [edition?.id],
  );

  const activeJob = ['QUEUED', 'RUNNING', 'RETRY_WAIT'].includes(job.data?.job?.status);
  const metrics = evaluation.data?.evaluation?.metrics;
  const displayRows = buildForecastRows(forecast.data?.rows ?? [], forecast.data?.predictions ?? [], dorm);
  const summary = summarizeForecastRows(displayRows);
  const dormTotals = summarizeForecastByDorm(forecast.data?.predictions ?? []);
  const banner = describeForecastBanner(
    edition,
    forecast.data?.state,
    job.data?.operational_history_days,
    job.data?.next_automatic_at,
  );
  const accuracyText = describeAccuracy(metrics);
  const jobText = describeJobStatus(job.data?.job, job.data?.next_automatic_at);

  async function trigger() {
    if (
      !window.confirm(
        'Hitung ulang perkiraan porsi untuk sisa periode berjalan? Pesanan dan jadwal pelanggan tidak akan berubah.',
      )
    ) {
      return;
    }
    setSubmitting(true);
    setNotice('');
    try {
      await api.triggerForecast({ confirmed: true, request_key: crypto.randomUUID() });
      setNotice('Permintaan pembaruan perkiraan diterima. Hasil akan tampil otomatis.');
      job.retry();
    } catch (e) {
      setNotice(extractApiError(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="surface-card p-4 sm:p-5 space-y-4 min-w-0" aria-labelledby="ds-forecast-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="ds-forecast-title" className="font-extrabold text-base text-[#111827]">
            Perkiraan Porsi Masak
          </h2>
          <p className="text-xs text-[#526071] mt-0.5">
            Total belanja bahan dan perkiraan kebutuhan porsi Pagi &amp; Sore per hari.
          </p>
        </div>
        {edition && <SourceBadge source={edition.source} />}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <select
          aria-label="Periode perkiraan"
          className={`${field} col-span-2 sm:col-span-1`}
          value={selection}
          onChange={(e) => setSelection(e.target.value)}
        >
          <option value="">Perkiraan terbaru</option>
          {history.data?.editions?.map((e) => (
            <option value={e.id} key={e.id}>
              {formatDateRange(e.cycle_start, e.cycle_end)} · {sourceMeta(e.source).shortLabel}
            </option>
          ))}
        </select>
        <select
          aria-label="Tampilan minggu"
          className={field}
          value={week}
          onChange={(e) => setWeek(e.target.value)}
        >
          <option value="all">Semua hari</option>
          <option value="1">Minggu 1</option>
          <option value="2">Minggu 2</option>
        </select>
        <select
          aria-label="Lokasi perkiraan"
          className={field}
          value={dorm}
          onChange={(e) => setDorm(e.target.value)}
        >
          <option value="all">Semua lokasi</option>
          {CANONICAL_DORMS.map((v) => (
            <option value={v} key={v}>{v}</option>
          ))}
        </select>
      </div>

      <RequestState request={forecast} />
      <RequestState request={history} />

      {edition ? (
        <>
          {banner && (
            <div
              className={`rounded-xl border p-3 space-y-2 text-xs ${
                banner.tone === 'amber'
                  ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                  : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              }`}
            >
              <p className="font-bold">{banner.title}</p>
              <p className="leading-relaxed">{banner.body}</p>
              {banner.progress && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span>Progres pengumpulan catatan dapur asli</span>
                    <span className="tabular-nums">
                      {formatInt(banner.progress.current)} / {formatInt(banner.progress.target)} hari
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#FDE68A] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#D97706] transition-all"
                      style={{ width: `${Math.max(banner.progress.percent, banner.progress.current > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <p className="text-xs font-semibold text-[#334155]">
            Periode tampil: {formatDateRange(edition.cycle_start, edition.cycle_end)}
            {dorm !== 'all' ? ` · ${dorm}` : ''}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <MetricCard
              title="Total porsi periode"
              value={summary.hasAnyPrediction ? `${formatInt(summary.totalPortions)} porsi` : '—'}
              subtext={
                summary.hasAnyPrediction
                  ? `Pagi ${formatInt(summary.totalMorning)} · Sore ${formatInt(summary.totalAfternoon)}`
                  : 'Belum ada perkiraan'
              }
            />
            <MetricCard
              title="Rata-rata / hari aktif"
              value={summary.avgDailyTotal == null ? '—' : `${formatInt(summary.avgDailyTotal)} porsi`}
              subtext={summary.activeDays > 0 ? `${formatInt(summary.activeDays)} hari aktif` : 'Belum ada porsi'}
            />
            <MetricCard
              title="Puncak Makan Pagi"
              value={summary.maxMorning ? `${formatInt(summary.maxMorning.value)} porsi` : '—'}
              subtext={summary.maxMorning ? formatDayWithWeekday(summary.maxMorning.date) : 'Tidak ada jadwal'}
            />
            <MetricCard
              title="Puncak Makan Sore"
              value={summary.maxAfternoon ? `${formatInt(summary.maxAfternoon.value)} porsi` : '—'}
              subtext={summary.maxAfternoon ? formatDayWithWeekday(summary.maxAfternoon.date) : 'Tidak ada jadwal'}
            />
          </div>

          {summary.busiestDay && (
            <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3 text-xs text-[#1E3A8A] space-y-1">
              <p className="font-bold">Ringkasan untuk rencana belanja &amp; tenaga dapur</p>
              <p className="leading-relaxed">
                Hari terpadat: <strong>{formatDayWithWeekday(summary.busiestDay.date)} ({formatInt(summary.busiestDay.total)} porsi)</strong>
                {summary.lightestDay && (
                  <> · Hari teringan: <strong>{formatDayWithWeekday(summary.lightestDay.date)} ({formatInt(summary.lightestDay.total)} porsi)</strong></>
                )}
                {summary.closedDays > 0 && ` · ${formatInt(summary.closedDays)} hari libur (0 porsi)`}.
              </p>
              {dorm === 'all' && dormTotals.some((d) => d.total > 0) && (
                <p className="text-[11px] text-[#1E40AF]">
                  Rincian total lokasi:{' '}
                  {dormTotals.map((d) => `${d.dorm} ${formatInt(d.total)}`).join(' · ')} porsi.
                </p>
              )}
            </div>
          )}

          <div className="h-[250px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={displayRows} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="forecast_date" tickFormatter={formatShortDate} tick={{ fill: '#526071', fontSize: 10 }} />
                <YAxis tick={{ fill: '#526071', fontSize: 11 }} />
                <Tooltip
                  labelFormatter={formatDayWithWeekday}
                  formatter={(value, name) => [`${formatInt(value)} porsi`, name]}
                  contentStyle={{ borderRadius: 12, borderColor: '#DFE6EF', fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="morning" name="Makan Pagi" fill="#125CE0" radius={[6, 6, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="afternoon" name="Makan Sore" fill="#141A24" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="text-xs text-[#526071]">
            Jumlah masak hari ini tetap ikuti tab <strong className="text-[#111827]">Manifes</strong>.
          </p>

          <details className="rounded-xl border border-[#DFE6EF] bg-[#F8FAFC] p-3 text-xs text-[#334155]">
            <summary className="cursor-pointer font-bold text-[#111827]">
              Lihat angka perkiraan per hari {dorm !== 'all' ? `(${dorm})` : ''}
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-xs text-left text-[#111827]">
                <thead>
                  <tr className="text-[#526071]">
                    <th className="py-1.5 pr-2">Tanggal</th>
                    <th className="py-1.5 px-2 text-right">Pagi</th>
                    <th className="py-1.5 px-2 text-right">Sore</th>
                    <th className="py-1.5 pl-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.daily.map((row) => (
                    <tr key={row.forecast_date} className="border-t border-[#E2E8F0]">
                      <td className="py-1.5 pr-2 font-medium">{formatDayWithWeekday(row.forecast_date)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">
                        {row.morning == null ? '—' : formatInt(row.morning)}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums">
                        {row.afternoon == null ? '—' : formatInt(row.afternoon)}
                      </td>
                      <td className="py-1.5 pl-2 text-right font-semibold tabular-nums">
                        {row.total == null
                          ? '—'
                          : row.isClosedOrZero
                            ? 'Libur (0)'
                            : `${formatInt(row.total)} porsi`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <RequestState request={evaluation} />
          <div className="rounded-xl bg-[#F4F7FC] p-3 text-xs text-[#334155] space-y-1">
            <p className="font-bold text-[#111827]">Ketepatan perkiraan</p>
            {accuracyText ? (
              <p>{accuracyText}</p>
            ) : (
              <p className="text-[#526071]">
                Tingkat ketepatan dihitung otomatis setelah tanggal makan pada periode ini selesai.
              </p>
            )}
          </div>

          <details className="rounded-xl border border-[#DFE6EF] p-3 text-xs text-[#334155] space-y-2">
            <summary className="cursor-pointer font-semibold text-[#526071]">
              Detail teknis &amp; statistik model (untuk tim &amp; evaluasi)
            </summary>
            <div className="mt-2 space-y-1.5 text-[#526071]">
              <p>
                Model: <strong className="text-[#111827]">{edition.model_name}</strong> · Sumber:{' '}
                {edition.source} · Status: {technicalStateLabel[forecast.data.state] ?? forecast.data.state}
              </p>
              <p>
                Siklus: {edition.cycle_start} – {edition.cycle_end} · Origin: {edition.origin} · Cakupan:{' '}
                {edition.coverage.published_slots}/{edition.coverage.expected_slots} slot
              </p>
              <p>
                Terbit: {formatWibDateTime(edition.published_at)} · Data latih:{' '}
                {edition.training_start ?? '—'} – {edition.training_end ?? '—'}
              </p>
              {edition.comparison?.holdout?.models && (
                <div className="pt-1 border-t border-[#E2E8F0] space-y-0.5">
                  <p className="font-semibold text-[#334155]">Perbandingan holdout model:</p>
                  {Object.entries(edition.comparison.holdout.models).map(([name, report]) => (
                    <p key={name}>
                      {name}: MAE {formatDecimal(report.total?.mae, 3)} · RMSE{' '}
                      {formatDecimal(report.total?.rmse, 3)} · MAPE{' '}
                      {formatMetricPercent(report.total?.mape_percent)}
                    </p>
                  ))}
                </div>
              )}
              {metrics ? (
                <div className="pt-1 border-t border-[#E2E8F0] space-y-0.5">
                  <p className="font-semibold text-[#334155]">Evaluasi aktual edisi ini:</p>
                  <p>
                    Total: MAE {formatDecimal(metrics.total?.mae, 3)} porsi · RMSE{' '}
                    {formatDecimal(metrics.total?.rmse, 3)} porsi · MAPE{' '}
                    {formatMetricPercent(metrics.total?.mape_percent)}
                  </p>
                  {['week_one', 'week_two'].map((key, i) => (
                    <p key={key}>
                      Minggu {i + 1}: MAE {formatDecimal(metrics[key]?.mae, 3)}, RMSE{' '}
                      {formatDecimal(metrics[key]?.rmse, 3)}, MAPE{' '}
                      {formatMetricPercent(metrics[key]?.mape_percent)}, {metrics[key]?.actual_count ?? 0} slot (
                      {metrics[key]?.mape_excluded_zero_count ?? 0} aktual nol).
                    </p>
                  ))}
                </div>
              ) : (
                <p>
                  Evaluasi aktual: menunggu (
                  {evaluation.data?.expected_count != null
                    ? `${evaluation.data.available_count}/${evaluation.data.expected_count} slot`
                    : 'belum tersedia'}
                  ).
                </p>
              )}
              <p className="pt-1 border-t border-[#E2E8F0]">
                Job terakhir: {job.data?.job?.status ?? 'Belum ada'}
                {job.data?.job?.error_code ? ` · ${job.data.job.error_code}` : ''}
                {activeJob && job.data?.job?.next_attempt_at
                  ? ` · Coba ulang ${formatWibDateTime(job.data.job.next_attempt_at)}`
                  : ''}
              </p>
            </div>
          </details>
        </>
      ) : (
        !forecast.loading && (
          <p className="text-sm text-[#526071]">Belum ada perkiraan porsi yang diterbitkan.</p>
        )
      )}

      <div className="border-t border-[#DFE6EF] pt-3 space-y-2">
        <RequestState request={job} />
        <p className="text-xs text-[#526071]">{jobText}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={activeJob || submitting}
            className="btn-primary-blue text-sm disabled:opacity-50"
            onClick={trigger}
          >
            {submitting ? 'Memproses…' : 'Perbarui perkiraan'}
          </button>
          <span className="text-[11px] text-[#526071]">
            Aman — tidak mengubah pesanan pelanggan.
          </span>
        </div>
        {notice && (
          <p role="status" className="text-xs font-medium text-[#111827]">
            {notice}
          </p>
        )}
      </div>
    </section>
  );
}

function SkipPanel() {
  const [source, setSource] = useState('');
  const [period, setPeriod] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dorm, setDorm] = useState('all');
  const [session, setSession] = useState('all');

  const validRange = period !== 'custom' || (from && to && from <= to);
  const request = useAnalytics(
    () =>
      validRange
        ? api.getSkipMetrics({
            ...(source && { source }),
            ...(period === 'custom' ? { from, to } : period === 'all' ? {} : { days: period }),
            dorm_cluster: dorm,
            session,
          })
        : Promise.resolve({ data: null }),
    [source, period, from, to, dorm, session],
  );

  const data = request.data;
  const skipInfo = describeSkipSummary(data);
  const breakdown = data?.breakdown ?? [];
  const hasZeroScheduleRow = breakdown.some((row) => row.scheduled_count === 0);
  const groups = [...new Set(breakdown.map((row) => row.dorm_cluster))].map((name) => ({
    dorm: name,
    ...Object.fromEntries(
      breakdown
        .filter((r) => r.dorm_cluster === name)
        .map((r) => [r.session, r.skip_rate == null ? null : r.skip_rate * 100]),
    ),
  }));

  function changeSource(value) {
    setSource(value);
    setPeriod(value === 'synthetic' ? 'all' : '7');
  }

  const activeSource = source || data?.source;

  return (
    <section className="surface-card p-4 sm:p-5 space-y-4 min-w-0" aria-labelledby="ds-skip-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="ds-skip-title" className="font-extrabold text-base text-[#111827]">
            Kebiasaan Libur (Skip) Pelanggan
          </h2>
          <p className="text-xs text-[#526071] mt-0.5">
            Seberapa sering pelanggan membatalkan makan agar dapur tidak masak berlebih.
          </p>
        </div>
        {data && <SourceBadge source={data.source} />}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${field} px-3 font-semibold ${
            activeSource === 'operational' ? 'ring-2 ring-[#0F766E] bg-[#F0FDFA]' : ''
          }`}
          aria-pressed={activeSource === 'operational'}
          onClick={() => changeSource('operational')}
        >
          Data Asli Dapur
        </button>
        <button
          type="button"
          className={`${field} px-3 font-semibold ${
            activeSource === 'synthetic' ? 'ring-2 ring-[#D97706] bg-[#FFFBEB]' : ''
          }`}
          aria-pressed={activeSource === 'synthetic'}
          onClick={() => changeSource('synthetic')}
        >
          Data Contoh (Simulasi)
        </button>
      </div>

      {data?.source === 'synthetic' && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
          Ini adalah <strong>data contoh (simulasi)</strong> untuk gambaran pola awal, bukan transaksi pelanggan asli Namirims.
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <select
          aria-label="Rentang waktu"
          className={field}
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
        >
          {(period === 'all' || source === 'synthetic' || data?.source === 'synthetic') && (
            <option value="all">
              {data?.source === 'operational' ? '7 hari terakhir' : 'Seluruh data contoh'}
            </option>
          )}
          <option value="7">7 hari terakhir</option>
          <option value="14">14 hari terakhir</option>
          <option value="30">30 hari terakhir</option>
          <option value="custom">Pilih tanggal</option>
        </select>
        <select
          aria-label="Lokasi"
          className={field}
          value={dorm}
          onChange={(e) => setDorm(e.target.value)}
        >
          {['all', ...CANONICAL_DORMS].map((v) => (
            <option value={v} key={v}>
              {v === 'all' ? 'Semua lokasi' : v}
            </option>
          ))}
        </select>
        <select
          aria-label="Waktu makan"
          className={field}
          value={session}
          onChange={(e) => setSession(e.target.value)}
        >
          <option value="all">Semua waktu</option>
          <option value="morning">Makan Pagi</option>
          <option value="afternoon">Makan Sore</option>
        </select>
        {period === 'custom' && (
          <>
            <input
              type="date"
              aria-label="Tanggal awal"
              className={field}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <input
              type="date"
              aria-label="Tanggal akhir"
              className={field}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </>
        )}
      </div>

      {!validRange && <p className="text-sm text-[#C42424]">Pilih rentang tanggal yang valid.</p>}
      <RequestState request={request} />

      {data && skipInfo && (
        <>
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-[#334155]">{skipInfo.periodText}</p>
            {skipInfo.truncatedPeriodNote && (
              <p className="text-[#526071]">{skipInfo.truncatedPeriodNote}</p>
            )}
          </div>

          {data.coverage.complete_days === 0 ? (
            <div className="rounded-xl border border-[#DFE6EF] bg-[#F8FAFC] p-4 text-sm text-[#526071]">
              {data.source === 'operational'
                ? 'Belum ada hari dengan catatan dapur lengkap. Data akan muncul otomatis setelah sesi makan selesai.'
                : 'Belum ada data contoh yang dimuat.'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard
                  title="Persentase Skip"
                  value={formatPercent(data.totals.skip_rate)}
                  subtext={
                    skipInfo.scheduled > 0 && skipInfo.skipped > 0
                      ? `±${Math.round((skipInfo.skipped / skipInfo.scheduled) * 100)} dari 100 porsi`
                      : 'Dari total jadwal'
                  }
                />
                <MetricCard
                  title="Rata-rata skip / hari aktif"
                  value={
                    skipInfo.avgSkippedPerActiveDay == null
                      ? '—'
                      : `${formatDecimal(skipInfo.avgSkippedPerActiveDay, 1)} porsi`
                  }
                  subtext={
                    skipInfo.activeScheduledDays > 0
                      ? `Dari ${formatInt(skipInfo.activeScheduledDays)} hari ada jadwal`
                      : 'Belum ada jadwal'
                  }
                />
                <MetricCard title="Total dibatalkan (skip)" value={`${formatInt(data.totals.skipped_count)} porsi`} />
                <MetricCard title="Total terjadwal" value={`${formatInt(data.totals.scheduled_count)} porsi`} />
              </div>

              <p className="text-xs text-[#334155] leading-relaxed">{skipInfo.plainRateSentence}</p>

              {skipInfo.scheduled === 0 ? (
                <div className="rounded-xl border border-[#DFE6EF] bg-[#F8FAFC] p-3 text-xs text-[#526071]">
                  Tidak ada jadwal makan pada filter ini.
                </div>
              ) : !skipInfo.hasAnySkip ? (
                <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-3.5 text-xs text-[#065F46] space-y-1">
                  <p className="font-bold">Belum ada pelanggan yang skip pada periode ini</p>
                  <p className="leading-relaxed">
                    Seluruh {formatInt(skipInfo.scheduled)} porsi terjadwal tetap dimasak. Grafik pola skip akan otomatis muncul begitu ada pelanggan yang mengajukan libur makan.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-[#334155]">Tren persentase skip harian</p>
                    <div className="h-[210px] w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={data.trend.map((r) => ({
                            ...r,
                            rate: r.skip_rate == null ? null : r.skip_rate * 100,
                          }))}
                          margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                          <XAxis
                            dataKey="metric_date"
                            tickFormatter={formatShortDate}
                            tick={{ fill: '#526071', fontSize: 10 }}
                          />
                          <YAxis unit="%" tick={{ fill: '#526071', fontSize: 10 }} />
                          <Tooltip
                            labelFormatter={formatDayWithWeekday}
                            formatter={(v) => [`${formatDecimal(v, 2)}%`, 'Persentase skip']}
                            contentStyle={{ borderRadius: 12, borderColor: '#DFE6EF', fontSize: 12 }}
                          />
                          <Line
                            isAnimationActive={false}
                            name="Persentase skip"
                            type="monotone"
                            dataKey="rate"
                            stroke="#125CE0"
                            strokeWidth={2}
                            dot={false}
                            connectNulls={false}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="text-xs font-bold text-[#334155]">Perbandingan skip per lokasi &amp; waktu</p>
                    <div className="h-[210px] w-full min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={groups}
                          layout="vertical"
                          margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                          <XAxis type="number" unit="%" tick={{ fill: '#526071', fontSize: 11 }} />
                          <YAxis
                            type="category"
                            dataKey="dorm"
                            width={88}
                            tick={{ fill: '#111827', fontSize: 11, fontWeight: 700 }}
                          />
                          <Tooltip
                            formatter={(v, name) => [`${formatDecimal(v, 2)}%`, name]}
                            contentStyle={{ borderRadius: 12, borderColor: '#DFE6EF', fontSize: 12 }}
                          />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar
                            isAnimationActive={false}
                            dataKey="morning"
                            name="Makan Pagi"
                            fill="#125CE0"
                            radius={[0, 6, 6, 0]}
                          />
                          <Bar
                            isAnimationActive={false}
                            dataKey="afternoon"
                            name="Makan Sore"
                            fill="#C42424"
                            radius={[0, 6, 6, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left text-[#111827]">
                  <thead>
                    <tr className="text-[#526071]">
                      <th className="py-1.5 pr-2">Lokasi &amp; waktu</th>
                      <th className="py-1.5 px-2 text-right">Skip</th>
                      <th className="py-1.5 px-2 text-right">Terjadwal</th>
                      <th className="py-1.5 pl-2 text-right">Persentase</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((r) => (
                      <tr key={r.dorm_cluster + r.session} className="border-t border-[#DFE6EF]">
                        <td className="py-1.5 pr-2">
                          {r.dorm_cluster} · {sessionShortLabel(r.session)}
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{formatInt(r.skipped_count)}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums">{formatInt(r.scheduled_count)}</td>
                        <td className="py-1.5 pl-2 text-right font-semibold tabular-nums">
                          {formatPercent(r.skip_rate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {hasZeroScheduleRow && (
                  <p className="mt-1 text-[11px] text-[#526071]">
                    Tanda &ldquo;—&rdquo; berarti tidak ada jadwal pada lokasi &amp; waktu tersebut.
                  </p>
                )}
              </div>

              {skipInfo.advice && (
                <div
                  className={`rounded-xl border p-3 text-xs leading-relaxed ${
                    skipInfo.advice.tone === 'blue'
                      ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A]'
                      : skipInfo.advice.tone === 'teal'
                        ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                        : 'bg-[#F8FAFC] border-[#DFE6EF] text-[#526071]'
                  }`}
                >
                  {skipInfo.advice.text}
                </div>
              )}
            </>
          )}

          <details className="rounded-xl border border-[#DFE6EF] p-3 text-xs text-[#334155]">
            <summary className="cursor-pointer font-semibold text-[#526071]">
              Detail teknis cakupan data (untuk tim &amp; evaluasi)
            </summary>
            <div className="mt-2 space-y-1 text-[#526071]">
              <p>
                Sumber: {data.source} · Status: {technicalStateLabel[data.state] ?? data.state}
              </p>
              <p>
                Periode diminta: {data.requested_period.from ?? '—'} – {data.requested_period.to ?? '—'}
              </p>
              <p>
                Periode efektif: {data.effective_period.from ?? '—'} – {data.effective_period.to ?? '—'}
              </p>
              <p>
                Cakupan: {data.coverage.complete_days}/{data.coverage.expected_days} hari lengkap
              </p>
              <p>
                Pembaruan terakhir: {formatWibDateTime(data.last_refreshed_at)}
                {data.refresh ? ` · Refresh ${data.refresh.status}` : ''}
              </p>
              {data.coverage.missing_dates.length > 0 && (
                <p>
                  Tanggal belum lengkap ({data.coverage.missing_dates.length}):{' '}
                  {data.coverage.missing_dates.join(', ')}
                </p>
              )}
            </div>
          </details>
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
