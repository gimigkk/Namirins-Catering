import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, ChevronDown, Flame, Layers, TrendingUp } from 'lucide-react';
import { api, extractApiError } from '../../lib/api.js';
import { Modal } from '../../components/Modal.jsx';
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

// Clean silk-paper control matching Autumn toolbar (no thick dark brown wireframe boxes)
const controlField =
  'min-h-[38px] rounded-[8px] border border-[#e2dbd1] bg-white px-3 text-[13px] font-medium text-[#2c1d1a] min-w-0 hover:border-[#c4b6a6] transition-colors';

const technicalStateLabel = {
  empty: 'Belum ada data',
  pending: 'Menunggu data lengkap',
  stale: 'Periode sudah lewat',
  error: 'Gagal memuat data',
  ready: 'Tersedia',
};

// Miron terracotta ramp — muted warm paper -> deep wine
const HEATMAP_SHADES = ['#f2ede6', '#edd0c4', '#de9c84', '#c56547', '#7b1d22'];

function heatmapColorForRate(rate) {
  if (rate == null || rate <= 0) return HEATMAP_SHADES[0];
  if (rate < 0.05) return HEATMAP_SHADES[1];
  if (rate < 0.1) return HEATMAP_SHADES[2];
  if (rate < 0.16) return HEATMAP_SHADES[3];
  return HEATMAP_SHADES[4];
}

// Deterministic preview fixtures (zero 401 polls)
function buildPreviewForecastData(week = 'all') {
  const allRows = [
    { forecast_date: '2026-12-20', morning: 0, afternoon: 0 },
    { forecast_date: '2026-12-21', morning: 46, afternoon: 52 },
    { forecast_date: '2026-12-22', morning: 42, afternoon: 48 },
    { forecast_date: '2026-12-23', morning: 44, afternoon: 49 },
    { forecast_date: '2026-12-24', morning: 38, afternoon: 41 },
    { forecast_date: '2026-12-25', morning: 30, afternoon: 34 },
    { forecast_date: '2026-12-26', morning: 36, afternoon: 38 },
    { forecast_date: '2026-12-27', morning: 0, afternoon: 0 },
    { forecast_date: '2026-12-28', morning: 48, afternoon: 54 },
    { forecast_date: '2026-12-29', morning: 45, afternoon: 50 },
    { forecast_date: '2026-12-30', morning: 50, afternoon: 56 },
    { forecast_date: '2026-12-31', morning: 34, afternoon: 36 },
    { forecast_date: '2027-01-01', morning: 28, afternoon: 30 },
    { forecast_date: '2027-01-02', morning: 38, afternoon: 42 },
  ];
  const rows = week === '1' ? allRows.slice(0, 7) : week === '2' ? allRows.slice(7, 14) : allRows;
  const predictions = [];
  const shares = [0.46, 0.31, 0.23];
  for (const row of rows) {
    CANONICAL_DORMS.forEach((dorm, idx) => {
      const m = idx === 2
        ? Math.max(0, row.morning - Math.round(row.morning * shares[0]) - Math.round(row.morning * shares[1]))
        : Math.round(row.morning * shares[idx]);
      const a = idx === 2
        ? Math.max(0, row.afternoon - Math.round(row.afternoon * shares[0]) - Math.round(row.afternoon * shares[1]))
        : Math.round(row.afternoon * shares[idx]);
      predictions.push({ forecast_date: row.forecast_date, dorm_cluster: dorm, session: 'morning', predicted_portions: m });
      predictions.push({ forecast_date: row.forecast_date, dorm_cluster: dorm, session: 'afternoon', predicted_portions: a });
    });
  }
  return {
    state: 'ready',
    edition: {
      id: 'preview-ed-1',
      source: 'operational',
      cycle_start: '2026-12-20',
      cycle_end: '2027-01-02',
      model_name: 'LightGBM (Contoh)',
      origin: '2026-12-19',
      coverage: { published_slots: 28, expected_slots: 28 },
      published_at: '2026-12-19T05:00:00+07:00',
      training_start: '2026-09-20',
      training_end: '2026-12-18',
    },
    rows,
    predictions,
  };
}

const PREVIEW_HISTORY = {
  editions: [
    {
      id: 'preview-ed-1',
      source: 'operational',
      cycle_start: '2026-12-20',
      cycle_end: '2027-01-02',
    },
  ],
};

const PREVIEW_JOB = {
  operational_history_days: 90,
  next_automatic_at: '2027-01-03T19:00:00+07:00',
  job: { status: 'SUCCEEDED' },
};

const PREVIEW_EVALUATION = {
  evaluation: {
    metrics: {
      total: { mae: 3.8, rmse: 5.1, mape_percent: 6.4 },
      week_one: { mae: 3.5, rmse: 4.7, mape_percent: 5.9, actual_count: 14, mape_excluded_zero_count: 2 },
      week_two: { mae: 4.1, rmse: 5.5, mape_percent: 6.9, actual_count: 14, mape_excluded_zero_count: 2 },
    },
  },
};

function buildPreviewSkipData({ source, period, dorm, session }) {
  const effectiveSource = source === 'synthetic' ? 'synthetic' : 'operational';
  const baseBreakdown = effectiveSource === 'synthetic'
    ? [
        { dorm_cluster: 'Asrama IPB', session: 'morning', scheduled_count: 1120, skipped_count: 84 },
        { dorm_cluster: 'Asrama IPB', session: 'afternoon', scheduled_count: 1180, skipped_count: 142 },
        { dorm_cluster: 'Asrama Cifor', session: 'morning', scheduled_count: 740, skipped_count: 42 },
        { dorm_cluster: 'Asrama Cifor', session: 'afternoon', scheduled_count: 790, skipped_count: 89 },
        { dorm_cluster: 'Kost', session: 'morning', scheduled_count: 510, skipped_count: 48 },
        { dorm_cluster: 'Kost', session: 'afternoon', scheduled_count: 560, skipped_count: 102 },
      ]
    : [
        { dorm_cluster: 'Asrama IPB', session: 'morning', scheduled_count: 410, skipped_count: 22 },
        { dorm_cluster: 'Asrama IPB', session: 'afternoon', scheduled_count: 440, skipped_count: 46 },
        { dorm_cluster: 'Asrama Cifor', session: 'morning', scheduled_count: 270, skipped_count: 12 },
        { dorm_cluster: 'Asrama Cifor', session: 'afternoon', scheduled_count: 295, skipped_count: 34 },
        { dorm_cluster: 'Kost', session: 'morning', scheduled_count: 190, skipped_count: 14 },
        { dorm_cluster: 'Kost', session: 'afternoon', scheduled_count: 215, skipped_count: 39 },
      ];

  const breakdown = baseBreakdown
    .filter((r) => (dorm === 'all' || r.dorm_cluster === dorm) && (session === 'all' || r.session === session))
    .map((r) => ({ ...r, skip_rate: r.scheduled_count > 0 ? r.skipped_count / r.scheduled_count : null }));

  const scheduled = breakdown.reduce((s, r) => s + r.scheduled_count, 0);
  const skipped = breakdown.reduce((s, r) => s + r.skipped_count, 0);
  const dayCount = period === '7' ? 7 : period === '14' ? 14 : 28;
  const startDay = new Date(Date.UTC(2026, 11, 19 - (dayCount - 1)));
  const trend = Array.from({ length: dayCount }, (_, i) => {
    const d = new Date(startDay);
    d.setUTCDate(startDay.getUTCDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const isSunday = d.getUTCDay() === 0;
    if (isSunday) {
      return { metric_date: iso, complete: true, scheduled_count: 0, skipped_count: 0, skip_rate: null };
    }
    const daySched = Math.max(12, Math.round(scheduled / Math.max(1, dayCount - 4)));
    const wave = [0.04, 0.08, 0.13, 0.06, 0.17, 0.09, 0.11, 0.03, 0.15, 0.07, 0.19, 0.1][i % 12];
    const daySkip = Math.min(daySched, Math.round(daySched * wave));
    return {
      metric_date: iso,
      complete: true,
      scheduled_count: daySched,
      skipped_count: daySkip,
      skip_rate: daySched > 0 ? daySkip / daySched : null,
    };
  });

  const fromIso = trend[0]?.metric_date ?? '2026-11-22';
  const toIso = trend[trend.length - 1]?.metric_date ?? '2026-12-19';
  return {
    source: effectiveSource,
    state: 'ready',
    requested_period: { from: fromIso, to: toIso },
    effective_period: { from: fromIso, to: toIso },
    coverage: { complete_days: dayCount, expected_days: dayCount, missing_dates: [] },
    totals: {
      scheduled_count: scheduled,
      skipped_count: skipped,
      skip_rate: scheduled > 0 ? skipped / scheduled : null,
    },
    trend,
    breakdown,
    recommendation_eligible: true,
    last_refreshed_at: '2026-12-19T12:00:00+07:00',
  };
}

function useAnalytics(load, dependencies, previewValue = null, isPreviewMode = false) {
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

function RequestState({ request }) {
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

// Faithful Autumn square dot-matrix column (dense uniform rounded squares, quiet #efece7 background grid)
function AutumnDotShape(props) {
  const { x, y, width, height, fill, background, payload, dataKey } = props;
  if (width <= 0) return null;
  const dot = width >= 36 ? 6 : 5;
  const gap = 2;
  const step = dot + gap;
  const cols = Math.max(2, Math.min(5, Math.floor((width + gap) / step)));
  const groupW = cols * dot + (cols - 1) * gap;
  const startX = x + (width - groupW) / 2;

  const bgDots = [];
  if (dataKey === 'morning' && background && background.height > 0) {
    const bgRows = Math.floor(background.height / step);
    const bgBottom = background.y + background.height;
    for (let r = 0; r < bgRows; r += 1) {
      const cy = bgBottom - dot - r * step;
      for (let c = 0; c < cols; c += 1) {
        bgDots.push(
          <rect
            key={`bg-${r}-${c}`}
            x={startX + c * step}
            y={cy}
            width={dot}
            height={dot}
            rx={1.5}
            fill="#f1ede7"
          />,
        );
      }
    }
  }

  const val = Number(payload?.[dataKey] ?? 0);
  if (!val || height <= 0) return bgDots.length ? <g>{bgDots}</g> : null;

  const rows = Math.max(1, Math.round(height / step));
  const bottom = y + height;
  const fgDots = [];
  for (let r = 0; r < rows; r += 1) {
    const cy = bottom - dot - r * step;
    if (cy < y - 2) break;
    for (let c = 0; c < cols; c += 1) {
      fgDots.push(
        <rect
          key={`fg-${r}-${c}`}
          x={startX + c * step}
          y={cy}
          width={dot}
          height={dot}
          rx={1.5}
          fill={fill}
        />,
      );
    }
  }

  return (
    <g>
      {bgDots}
      {fgDots}
    </g>
  );
}

// Autumn floating white card tooltip with dark date chip feel
function ForecastTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  const total = Number(row?.morning ?? 0) + Number(row?.afternoon ?? 0);
  return (
    <div className="rounded-[10px] bg-white border border-[#e3dcd3] px-3.5 py-2.5 shadow-[0_8px_24px_rgba(36,20,16,0.12)]">
      <p className="text-[11px] font-medium text-[#826f65]">{formatDayWithWeekday(label)}</p>
      <p className="kpi-num text-[20px] font-bold text-[#241715] leading-tight mt-0.5">
        {formatInt(total)} porsi
      </p>
      <p className="text-[11px] text-[#6d594e] tabular-nums mt-1">
        Pagi {formatInt(row?.morning ?? 0)} · Sore {formatInt(row?.afternoon ?? 0)}
      </p>
    </div>
  );
}

function ForecastPanel({ isPreviewMode = false }) {
  const [selection, setSelection] = useState('');
  const [week, setWeek] = useState('all');
  const [dorm, setDorm] = useState('all');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const previewForecast = useMemo(
    () => (isPreviewMode ? buildPreviewForecastData(week) : null),
    [isPreviewMode, week],
  );
  const forecast = useAnalytics(
    () => api.getDemandForecast({ ...(selection && { edition_id: selection }), week }),
    [selection, week],
    previewForecast,
    isPreviewMode,
  );
  const history = useAnalytics(api.getForecastEditions, [], PREVIEW_HISTORY, isPreviewMode);
  const job = useAnalytics(api.getForecastJob, [], PREVIEW_JOB, isPreviewMode);
  const edition = forecast.data?.edition;
  const evaluation = useAnalytics(
    () => (edition ? api.getForecastEvaluation(edition.id) : Promise.resolve({ data: null })),
    [edition?.id],
    PREVIEW_EVALUATION,
    isPreviewMode,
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

  async function confirmTrigger() {
    setConfirmOpen(false);
    if (isPreviewMode) {
      setNotice('Mode contoh: pembaruan perkiraan disimulasikan — tidak mengubah pesanan pelanggan.');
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
    <div className="space-y-4 min-w-0">
      {/* Autumn outer filter row — clean silk paper controls ABOVE the white card */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-[8px] border border-[#e3dcd3] bg-white p-0.5"
            role="group"
            aria-label="Tampilan minggu"
          >
            {[
              { id: 'all', label: 'Semua hari' },
              { id: '1', label: 'Minggu 1' },
              { id: '2', label: 'Minggu 2' },
            ].map((opt) => {
              const active = week === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setWeek(opt.id)}
                  className={`min-h-[34px] px-3 rounded-[6px] text-[12px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#2c1d1a] text-white'
                      : 'text-[#6d594e] hover:text-[#2c1d1a]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Periode perkiraan"
            className={`${controlField} max-w-[240px] truncate`}
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
          >
            <option value="">Perkiraan terbaru</option>
            {history.data?.editions?.map((e) => (
              <option value={e.id} key={e.id}>
                {formatShortDate(e.cycle_start)} – {formatShortDate(e.cycle_end)} · {sourceMeta(e.source).shortLabel}
              </option>
            ))}
          </select>
        </div>

        <select
          aria-label="Lokasi perkiraan"
          className={`${controlField} self-start sm:self-auto sm:w-auto`}
          value={dorm}
          onChange={(e) => setDorm(e.target.value)}
        >
          <option value="all">Semua lokasi</option>
          {CANONICAL_DORMS.map((v) => (
            <option value={v} key={v}>{v}</option>
          ))}
        </select>
      </div>

      {/* Main Autumn Card: Dot-Matrix Trend + Attached 4-Col Hairline KPI Strip */}
      <section className="surface-card rounded-[16px] overflow-hidden min-w-0" aria-labelledby="ds-forecast-title">
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div>
              <h2 id="ds-forecast-title" className="text-[15px] font-semibold text-[#241715]">
                Perkiraan Porsi Masak
              </h2>
              <p className="text-[12px] text-[#7c6a60] mt-0.5 tabular-nums">
                {edition
                  ? `${formatDateRange(edition.cycle_start, edition.cycle_end)}${dorm !== 'all' ? ` · ${dorm}` : ''} · ${sourceMeta(edition.source).label}`
                  : 'Rencana belanja bahan dan perkiraan porsi Pagi & Sore per hari.'}
              </p>
            </div>

            <div className="inline-flex items-center gap-4 text-[12px] font-medium text-[#56433a]">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[2px] bg-[#6b1520]" aria-hidden="true" />
                Pagi
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[2px] bg-[#c8542a]" aria-hidden="true" />
                Sore
              </span>
            </div>
          </div>

          <RequestState request={forecast} />
          <RequestState request={history} />

          {/* Safety warning banner ONLY when using synthetic/simulation data (never green slop banner on live data!) */}
          {edition && banner && banner.tone === 'amber' && (
            <div className="rounded-[10px] bg-[#faf3e6] px-3.5 py-2.5 space-y-2 text-xs text-[#70460b]">
              <p className="font-semibold">{banner.title}</p>
              <p className="leading-relaxed">
                {banner.body.replace(/tab Manifes/g, 'halaman Daftar Masak')}
              </p>
              {banner.progress && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
                    <span>Pengumpulan catatan dapur asli</span>
                    <span>{formatInt(banner.progress.current)} / {formatInt(banner.progress.target)} hari</span>
                  </div>
                  <div
                    className="h-1.5 w-full rounded-full bg-[#e9dcc4] overflow-hidden"
                    role="progressbar"
                    aria-label="Progres pengumpulan catatan dapur"
                    aria-valuenow={banner.progress.percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-[#821422]"
                      style={{ width: `${Math.max(banner.progress.percent, banner.progress.current > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {edition ? (
            <div className="h-[248px] w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={displayRows}
                  margin={{ top: 8, right: 6, left: -20, bottom: 0 }}
                  barCategoryGap="14%"
                >
                  <CartesianGrid strokeDasharray="2 3" stroke="#eee9e2" vertical={false} />
                  <XAxis
                    dataKey="forecast_date"
                    tickFormatter={formatShortDate}
                    interval="preserveStartEnd"
                    minTickGap={16}
                    axisLine={{ stroke: '#e6dfd5' }}
                    tickLine={false}
                    tick={{ fill: '#826f65', fontSize: 11 }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#826f65', fontSize: 11 }}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(36, 23, 21, 0.03)' }}
                    content={<ForecastTooltip />}
                  />
                  <Bar
                    isAnimationActive={false}
                    stackId="meals"
                    dataKey="morning"
                    name="Makan Pagi"
                    fill="#6b1520"
                    background={{ fill: 'transparent' }}
                    shape={<AutumnDotShape dataKey="morning" />}
                  />
                  <Bar
                    isAnimationActive={false}
                    stackId="meals"
                    dataKey="afternoon"
                    name="Makan Sore"
                    fill="#c8542a"
                    shape={<AutumnDotShape dataKey="afternoon" />}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            !forecast.loading && (
              <p className="text-sm text-[#755347]">Belum ada perkiraan porsi yang diterbitkan.</p>
            )
          )}
        </div>

        {/* Autumn Attached 4-Column Hairline KPI Strip — crisp dark icon box + clean sans numerals */}
        {edition && (
          <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-[#361413]/15 divide-x divide-y sm:divide-y-0 divide-[#ece6dd]">
            <div className="p-4 sm:p-5 bg-[#faf8f5]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#56433a]">
                <span className="size-6 rounded-[6px] bg-[#241715] text-white inline-flex items-center justify-center shrink-0">
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Total periode</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#241715] leading-tight mt-3">
                {summary.hasAnyPrediction ? formatInt(summary.totalPortions) : '—'}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] tabular-nums mt-1">
                {summary.hasAnyPrediction
                  ? `Pagi ${formatInt(summary.totalMorning)} · Sore ${formatInt(summary.totalAfternoon)}`
                  : 'Belum ada data'}
              </p>
            </div>

            <div className="p-4 sm:p-5 bg-white">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#7c6a60]">
                <span className="size-6 rounded-[6px] bg-[#f2ede7] text-[#56433a] inline-flex items-center justify-center shrink-0">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Rata-rata / hari</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#241715] leading-tight mt-3">
                {summary.avgDailyTotal == null ? '—' : formatInt(summary.avgDailyTotal)}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] tabular-nums mt-1">
                {summary.activeDays > 0 ? `${formatInt(summary.activeDays)} hari aktif` : 'Belum ada porsi'}
              </p>
            </div>

            <div className="p-4 sm:p-5 bg-white">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#7c6a60]">
                <span className="size-6 rounded-[6px] bg-[#f2ede7] text-[#6b1520] inline-flex items-center justify-center shrink-0">
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Puncak pagi</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#241715] leading-tight mt-3">
                {summary.maxMorning ? formatInt(summary.maxMorning.value) : '—'}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] mt-1">
                {summary.maxMorning ? formatDayWithWeekday(summary.maxMorning.date) : '—'}
              </p>
            </div>

            <div className="p-4 sm:p-5 bg-white">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#7c6a60]">
                <span className="size-6 rounded-[6px] bg-[#f2ede7] text-[#c8542a] inline-flex items-center justify-center shrink-0">
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Puncak sore</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#241715] leading-tight mt-3">
                {summary.maxAfternoon ? formatInt(summary.maxAfternoon.value) : '—'}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] mt-1">
                {summary.maxAfternoon ? formatDayWithWeekday(summary.maxAfternoon.date) : '—'}
              </p>
            </div>
          </div>
        )}

        {/* Quiet Inline Footer inside card — NO nested bordered cards & FIXED items-start on details! */}
        <div className="px-5 sm:px-6 py-4 border-t border-[#ece6dd] space-y-3">
          {edition && summary.busiestDay && (
            <p className="text-[13px] text-[#56433a] leading-relaxed">
              Hari terpadat <strong className="text-[#241715] font-semibold">{formatDayWithWeekday(summary.busiestDay.date)} ({formatInt(summary.busiestDay.total)} porsi)</strong>
              {summary.lightestDay && (
                <>, teringan <strong className="text-[#241715] font-semibold">{formatDayWithWeekday(summary.lightestDay.date)} ({formatInt(summary.lightestDay.total)} porsi)</strong></>
              )}
              {summary.closedDays > 0 && `, ${formatInt(summary.closedDays)} hari libur`}.
              {dorm === 'all' && dormTotals.some((d) => d.total > 0) && (
                <span className="block sm:inline sm:ml-2 text-[#7c6a60] tabular-nums">
                  ({dormTotals.map((d) => `${d.dorm} ${formatInt(d.total)}`).join(' · ')})
                </span>
              )}
            </p>
          )}

          {edition && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 items-start border-t border-[#f0ebe3] pt-1">
              <details className="group border-b border-[#f0ebe3] md:border-b-0">
                <summary className="cursor-pointer min-h-[44px] flex items-center justify-between gap-2 text-[13px] font-semibold text-[#241715] list-none">
                  <span>Lihat angka perkiraan per hari {dorm !== 'all' ? `(${dorm})` : ''}</span>
                  <ChevronDown className="w-4 h-4 text-[#826f65] group-open:rotate-180 transition-transform shrink-0" aria-hidden="true" />
                </summary>
                <div className="pb-3 overflow-x-auto">
                  <table className="w-full text-xs text-left text-[#241715]">
                    <thead>
                      <tr className="text-[#826f65] border-b border-[#ece6dd]">
                        <th className="py-1.5 pr-2 font-medium">Tanggal</th>
                        <th className="py-1.5 px-2 text-right font-medium">Pagi</th>
                        <th className="py-1.5 px-2 text-right font-medium">Sore</th>
                        <th className="py-1.5 pl-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.daily.map((row) => (
                        <tr key={row.forecast_date} className="border-b border-[#f4efe8] last:border-b-0">
                          <td className="py-1.5 pr-2">{formatDayWithWeekday(row.forecast_date)}</td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-[#56433a]">
                            {row.morning == null ? '—' : formatInt(row.morning)}
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums text-[#56433a]">
                            {row.afternoon == null ? '—' : formatInt(row.afternoon)}
                          </td>
                          <td className="py-1.5 pl-2 text-right font-semibold tabular-nums">
                            {row.total == null
                              ? '—'
                              : row.isClosedOrZero
                                ? 'Libur'
                                : `${formatInt(row.total)}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>

              <details className="group">
                <summary className="cursor-pointer min-h-[44px] flex items-center justify-between gap-2 text-[13px] font-medium text-[#7c6a60] hover:text-[#241715] list-none">
                  <span>Detail teknis &amp; statistik model</span>
                  <ChevronDown className="w-4 h-4 text-[#826f65] group-open:rotate-180 transition-transform shrink-0" aria-hidden="true" />
                </summary>
                <div className="pb-3 space-y-1.5 text-xs text-[#6d594e]">
                  <RequestState request={evaluation} />
                  {accuracyText && <p className="text-[#241715] font-medium">{accuracyText}</p>}
                  <p>
                    Model: <strong className="text-[#241715]">{edition.model_name}</strong> · {edition.source} · {technicalStateLabel[forecast.data.state] ?? forecast.data.state}
                  </p>
                  <p>
                    Siklus: {edition.cycle_start} – {edition.cycle_end} · Cakupan: {edition.coverage.published_slots}/{edition.coverage.expected_slots} slot
                  </p>
                  {metrics && (
                    <p className="tabular-nums">
                      MAE {formatDecimal(metrics.total?.mae, 3)} · RMSE {formatDecimal(metrics.total?.rmse, 3)} · MAPE {formatMetricPercent(metrics.total?.mape_percent)}
                    </p>
                  )}
                </div>
              </details>
            </div>
          )}

          <div className="pt-3 border-t border-[#f0ebe3] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="space-y-0.5">
              <RequestState request={job} />
              <p className="text-xs text-[#7c6a60]">
                {jobText} Jumlah masak hari ini tetap ikuti halaman <strong className="text-[#241715]">Daftar Masak</strong>.
              </p>
            </div>
            <button
              type="button"
              disabled={activeJob || submitting}
              className="btn-primary-blue text-xs min-h-[40px] px-4 shrink-0 self-start sm:self-auto disabled:opacity-50"
              onClick={() => setConfirmOpen(true)}
            >
              {submitting ? 'Memproses…' : 'Perbarui perkiraan'}
            </button>
          </div>
          {notice && (
            <p role="status" className="text-xs font-medium text-[#2f6849]">
              {notice}
            </p>
          )}
        </div>
      </section>

      <Modal
        open={confirmOpen}
        onClose={() => !submitting && setConfirmOpen(false)}
        title="Perbarui Perkiraan Porsi?"
        subtitle="Hitung ulang perkiraan untuk sisa periode berjalan."
      >
        <div className="space-y-4">
          <p className="text-sm text-[#563127]">
            Aman — proses ini tidak mengubah pesanan, kuota, maupun jadwal pengantaran pelanggan.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmOpen(false)} className="btn-ghost min-h-[44px]">
              Batal
            </button>
            <button type="button" onClick={confirmTrigger} className="btn-primary-blue text-sm min-h-[44px]">
              Ya, Perbarui
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function SkipPanel({ isPreviewMode = false }) {
  const [source, setSource] = useState('');
  const [period, setPeriod] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dorm, setDorm] = useState('all');
  const [session, setSession] = useState('all');
  const [chartMode, setChartMode] = useState('percent');

  const validRange = period !== 'custom' || (from && to && from <= to);
  const previewSkip = useMemo(
    () => (isPreviewMode ? buildPreviewSkipData({ source, period, dorm, session }) : null),
    [isPreviewMode, source, period, dorm, session],
  );
  const request = useAnalytics(
    () => (
      validRange
        ? api.getSkipMetrics({
            ...(source && { source }),
            ...(period === 'custom' ? { from, to } : period === 'all' ? {} : { days: period }),
            dorm_cluster: dorm,
            session,
          })
        : Promise.resolve({ data: null })
    ),
    [source, period, from, to, dorm, session],
    previewSkip,
    isPreviewMode,
  );

  const data = request.data;
  const skipInfo = describeSkipSummary(data);
  const breakdown = data?.breakdown ?? [];
  const hasZeroScheduleRow = breakdown.some((row) => row.scheduled_count === 0);

  const totalScheduled = Number(data?.totals?.scheduled_count ?? 0);
  const totalSkipped = Number(data?.totals?.skipped_count ?? 0);
  const totalCooked = Math.max(0, totalScheduled - totalSkipped);
  const attendedPct = totalScheduled > 0 ? Math.round((totalCooked / totalScheduled) * 100) : 0;
  const skipMorning = breakdown
    .filter((r) => r.session === 'morning')
    .reduce((sum, r) => sum + Number(r.skipped_count ?? 0), 0);
  const skipAfternoon = breakdown
    .filter((r) => r.session === 'afternoon')
    .reduce((sum, r) => sum + Number(r.skipped_count ?? 0), 0);

  const dormChartData = [...new Set(breakdown.map((row) => row.dorm_cluster))].map((name) => {
    const rows = breakdown.filter((r) => r.dorm_cluster === name);
    const m = rows.find((r) => r.session === 'morning');
    const a = rows.find((r) => r.session === 'afternoon');
    return {
      dorm: name,
      morning: chartMode === 'percent' ? (m?.skip_rate == null ? 0 : Number((m.skip_rate * 100).toFixed(1))) : Number(m?.skipped_count ?? 0),
      afternoon: chartMode === 'percent' ? (a?.skip_rate == null ? 0 : Number((a.skip_rate * 100).toFixed(1))) : Number(a?.skipped_count ?? 0),
    };
  });

  const dormMatrix = CANONICAL_DORMS
    .filter((name) => dorm === 'all' || name === dorm)
    .map((name) => ({
      dorm: name,
      morning: breakdown.find((r) => r.dorm_cluster === name && r.session === 'morning') ?? null,
      afternoon: breakdown.find((r) => r.dorm_cluster === name && r.session === 'afternoon') ?? null,
    }));

  const trendCells = (data?.trend ?? []).slice(-28);

  function changeSource(value) {
    setSource(value);
    setPeriod(value === 'synthetic' ? 'all' : '7');
  }

  const activeSource = source || data?.source;

  return (
    <div className="space-y-4 min-w-0" aria-labelledby="ds-skip-title">
      {/* Clean outer header & controls — exact Autumn / Statistics 79% rhythm */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 pt-2">
        <div>
          <h2 id="ds-skip-title" className="text-[16px] font-semibold text-[#241715]">
            Kebiasaan Libur (Skip) Pelanggan
          </h2>
          <p className="text-[12px] text-[#7c6a60] mt-0.5">
            {skipInfo?.periodText || 'Proporsi porsi dimasak vs skip agar dapur tidak masak berlebih.'}
          </p>
        </div>

        {/* Clean monochrome segmented control (NO green/amber outlined pill slop) */}
        <div className="inline-flex rounded-[8px] border border-[#e3dcd3] bg-white p-0.5 self-start sm:self-auto">
          <button
            type="button"
            className={`min-h-[34px] px-3 rounded-[6px] text-[12px] font-semibold whitespace-nowrap transition-colors ${
              activeSource === 'operational'
                ? 'bg-[#2c1d1a] text-white'
                : 'text-[#6d594e] hover:text-[#2c1d1a]'
            }`}
            aria-pressed={activeSource === 'operational'}
            onClick={() => changeSource('operational')}
          >
            Data Asli Dapur
          </button>
          <button
            type="button"
            className={`min-h-[34px] px-3 rounded-[6px] text-[12px] font-semibold whitespace-nowrap transition-colors ${
              activeSource === 'synthetic'
                ? 'bg-[#2c1d1a] text-white'
                : 'text-[#6d594e] hover:text-[#2c1d1a]'
            }`}
            aria-pressed={activeSource === 'synthetic'}
            onClick={() => changeSource('synthetic')}
          >
            Data Contoh (Simulasi)
          </button>
        </div>
      </div>

      {/* Flat inline filter row */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
        <select
          aria-label="Rentang waktu"
          className={`${controlField} w-full sm:w-auto`}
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
          className={`${controlField} w-full sm:w-auto`}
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
          className={`${controlField} w-full sm:w-auto`}
          value={session}
          onChange={(e) => setSession(e.target.value)}
        >
          <option value="all">Semua waktu</option>
          <option value="morning">Makan Pagi</option>
          <option value="afternoon">Makan Sore</option>
        </select>
        {period === 'custom' && (
          <>
            <input type="date" aria-label="Tanggal awal" className={controlField} value={from} onChange={(e) => setFrom(e.target.value)} />
            <input type="date" aria-label="Tanggal akhir" className={controlField} value={to} onChange={(e) => setTo(e.target.value)} />
          </>
        )}
      </div>

      {data?.source === 'synthetic' && (
        <p className="rounded-[10px] bg-[#faf3e6] px-3.5 py-2 text-xs text-[#70460b]">
          <strong>Data contoh (simulasi)</strong> — untuk gambaran pola awal, bukan transaksi asli Namirims.
        </p>
      )}

      {!validRange && <p className="text-sm text-[#9e1c14]">Pilih rentang tanggal yang valid.</p>}
      <RequestState request={request} />

      {data && skipInfo && (
        data.coverage.complete_days === 0 ? (
          <div className="surface-card rounded-[16px] p-5 text-sm text-[#755347]">
            {data.source === 'operational'
              ? 'Belum ada hari dengan catatan dapur lengkap. Data akan muncul otomatis setelah sesi makan selesai.'
              : 'Belum ada data contoh yang dimuat.'}
          </div>
        ) : (
          /* 2 separate calm cards side-by-side — exact Statistics 79% + Miron rhythm (NO box-in-box!) */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {/* LEFT CARD: Faithful Statistics 79% Editorial Proportion & Sharp Stacked Bars */}
            <section className="surface-card rounded-[16px] p-5 sm:p-6 space-y-5">
              <div className="space-y-3 pb-5 border-b border-[#ece6dd]">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-semibold text-[#241715]">Dimasak penuh</p>
                    <p className="text-[13px] text-[#7c6a60] tabular-nums mt-0.5">
                      {formatInt(totalCooked)} dari {formatInt(totalScheduled)} porsi
                    </p>
                  </div>
                  <p className="kpi-serif text-[42px] sm:text-[48px] font-normal text-[#241715] leading-none shrink-0 whitespace-nowrap">
                    {attendedPct}%
                  </p>
                </div>

                {/* Sharp 0px-radius flat color strip matching Statistics 79% */}
                <div
                  className="h-4 w-full flex overflow-hidden bg-[#efeae2]"
                  role="progressbar"
                  aria-label="Proporsi porsi dimasak vs skip"
                  aria-valuenow={attendedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  {totalCooked > 0 && (
                    <div
                      style={{ width: `${(totalCooked / Math.max(1, totalScheduled)) * 100}%` }}
                      className="h-full bg-[#241715]"
                      title={`Dimasak: ${formatInt(totalCooked)} porsi`}
                    />
                  )}
                  {skipMorning > 0 && (
                    <div
                      style={{ width: `${(skipMorning / Math.max(1, totalScheduled)) * 100}%` }}
                      className="h-full bg-[#e0a23b]"
                      title={`Skip Pagi: ${formatInt(skipMorning)} porsi`}
                    />
                  )}
                  {skipAfternoon > 0 && (
                    <div
                      style={{ width: `${(skipAfternoon / Math.max(1, totalScheduled)) * 100}%` }}
                      className="h-full bg-[#c8542a]"
                      title={`Skip Sore: ${formatInt(skipAfternoon)} porsi`}
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-5 gap-y-1 text-[12px] text-[#56433a] tabular-nums">
                  <span>Dimasak <strong className="text-[#241715] font-semibold">{formatInt(totalCooked)}</strong></span>
                  <span>Skip Pagi <strong className="text-[#241715] font-semibold">{formatInt(skipMorning)}</strong></span>
                  <span>Skip Sore <strong className="text-[#241715] font-semibold">{formatInt(skipAfternoon)}</strong></span>
                  <span className="sm:ml-auto text-[#7c6a60]">Total {formatInt(totalScheduled)}</span>
                </div>
              </div>

              {skipInfo.hasAnySkip && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-[#241715]">Perbandingan per lokasi</h3>
                    {/* Statistics 79% plain-text Percent / Number toggle */}
                    <div className="inline-flex items-center gap-3 text-[13px]">
                      <button
                        type="button"
                        aria-pressed={chartMode === 'percent'}
                        onClick={() => setChartMode('percent')}
                        className={`min-h-[36px] transition-colors ${
                          chartMode === 'percent' ? 'font-semibold text-[#241715]' : 'font-normal text-[#9c8c83] hover:text-[#241715]'
                        }`}
                      >
                        Persen
                      </button>
                      <button
                        type="button"
                        aria-pressed={chartMode === 'count'}
                        onClick={() => setChartMode('count')}
                        className={`min-h-[36px] transition-colors ${
                          chartMode === 'count' ? 'font-semibold text-[#241715]' : 'font-normal text-[#9c8c83] hover:text-[#241715]'
                        }`}
                      >
                        Porsi
                      </button>
                    </div>
                  </div>

                  <div className="h-[220px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dormChartData} margin={{ top: 8, right: 6, left: -16, bottom: 0 }} barSize={22}>
                        <CartesianGrid strokeDasharray="0" stroke="#f0ebe3" vertical={false} />
                        <XAxis
                          dataKey="dorm"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: '#241715', fontSize: 12, fontWeight: 500 }}
                        />
                        <YAxis
                          orientation="right"
                          unit={chartMode === 'percent' ? '%' : ''}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: '#826f65', fontSize: 11 }}
                        />
                        <Tooltip
                          formatter={(value, name) => [
                            chartMode === 'percent' ? `${formatDecimal(value, 1)}%` : `${formatInt(value)} porsi`,
                            name,
                          ]}
                          contentStyle={{
                            borderRadius: 10,
                            borderColor: '#e3dcd3',
                            backgroundColor: '#ffffff',
                            color: '#241715',
                            fontSize: 12,
                            boxShadow: '0 8px 24px rgba(36,20,16,0.1)',
                          }}
                        />
                        <Bar isAnimationActive={false} stackId="skip" dataKey="morning" name="Skip Pagi" fill="#241715" radius={0} />
                        <Bar isAnimationActive={false} stackId="skip" dataKey="afternoon" name="Skip Sore" fill="#c8542a" radius={0} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#ece6dd] space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#826f65]">
                  Pola terbesar
                </p>
                <p className="text-[13px] font-semibold text-[#241715] leading-snug">
                  {skipInfo.plainRateSentence}
                </p>
                {skipInfo.advice && (
                  <p className="text-[12px] text-[#6d594e] leading-relaxed">
                    {skipInfo.advice.text.charAt(0).toUpperCase() + skipInfo.advice.text.slice(1)}
                  </p>
                )}
              </div>
            </section>

            {/* RIGHT CARD: Faithful Miron Terracotta Heatmap + Quiet Hairline Table */}
            <section className="surface-card rounded-[16px] p-5 sm:p-6 space-y-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-[#241715]">Peta intensitas skip</h3>
                  <div className="inline-flex items-center gap-1 text-[11px] text-[#826f65]">
                    <span>Sedikit</span>
                    {HEATMAP_SHADES.map((color) => (
                      <span
                        key={color}
                        className="size-2.5 rounded-[2px]"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                    ))}
                    <span>Banyak</span>
                  </div>
                </div>

                {/* Dorm x Session matrix */}
                <div className="space-y-1.5" role="img" aria-label="Peta intensitas skip per lokasi dan sesi">
                  <div className="grid grid-cols-[1fr_72px_72px] gap-1.5 text-[11px] font-medium text-[#826f65] px-1">
                    <span>Lokasi</span>
                    <span className="text-center">Pagi</span>
                    <span className="text-center">Sore</span>
                  </div>
                  {dormMatrix.map((row) => (
                    <div key={row.dorm} className="grid grid-cols-[1fr_72px_72px] gap-1.5 items-center">
                      <span className="text-[13px] font-medium text-[#241715] px-1 truncate">
                        {row.dorm}
                      </span>
                      {[row.morning, row.afternoon].map((cell, idx) => {
                        const rate = cell?.skip_rate ?? null;
                        const bg = heatmapColorForRate(rate);
                        const dark = rate != null && rate >= 0.1;
                        const sessLabel = idx === 0 ? 'Pagi' : 'Sore';
                        return (
                          <div
                            key={sessLabel}
                            title={`${row.dorm} ${sessLabel}: ${cell ? `${cell.skipped_count}/${cell.scheduled_count} (${formatPercent(rate)})` : 'Tidak ada jadwal'}`}
                            aria-label={`${row.dorm} ${sessLabel}: ${cell ? formatPercent(rate) : 'tidak ada jadwal'}`}
                            style={{ backgroundColor: bg }}
                            className={`h-9 rounded-[6px] flex items-center justify-center text-[12px] font-semibold tabular-nums ${
                              dark ? 'text-white' : 'text-[#241715]'
                            }`}
                          >
                            {rate == null ? '—' : `${Math.round(rate * 100)}%`}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {/* Miron 28-Day Square Grid */}
                {trendCells.length > 0 && (
                  <div className="pt-3 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#826f65]">
                      {trendCells.length} hari terakhir
                    </p>
                    <div className="grid grid-cols-7 sm:grid-cols-14 gap-1">
                      {trendCells.map((day) => {
                        const label = `${formatDayWithWeekday(day.metric_date)}: ${
                          day.scheduled_count === 0
                            ? 'Libur'
                            : `${day.skipped_count}/${day.scheduled_count} skip (${formatPercent(day.skip_rate)})`
                        }`;
                        return (
                          <span
                            key={day.metric_date}
                            title={label}
                            aria-label={label}
                            style={{ backgroundColor: heatmapColorForRate(day.skip_rate) }}
                            className="aspect-square rounded-[4px] block"
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Clean Hairline Table directly inside card (no extra border box!) */}
              <div className="overflow-x-auto border-t border-[#ece6dd] pt-3">
                <table className="w-full text-[12px] text-left text-[#241715]">
                  <thead>
                    <tr className="text-[#826f65] border-b border-[#ece6dd]">
                      <th className="py-2 pr-2 font-medium">Lokasi &amp; waktu</th>
                      <th className="py-2 px-2 text-right font-medium">Skip</th>
                      <th className="py-2 px-2 text-right font-medium">Jadwal</th>
                      <th className="py-2 pl-2 text-right font-medium">Persen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((r) => (
                      <tr key={r.dorm_cluster + r.session} className="border-b border-[#f4efe8] last:border-b-0">
                        <td className="py-2 pr-2">
                          {r.dorm_cluster}, {sessionShortLabel(r.session)}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-[#56433a]">{formatInt(r.skipped_count)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-[#56433a]">{formatInt(r.scheduled_count)}</td>
                        <td className="py-2 pl-2 text-right font-semibold tabular-nums">
                          {formatPercent(r.skip_rate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {hasZeroScheduleRow && (
                  <p className="pt-2 text-[11px] text-[#826f65]">
                    Tanda &ldquo;—&rdquo; berarti tidak ada jadwal pada lokasi &amp; waktu tersebut.
                  </p>
                )}
              </div>

              <details className="group border-t border-[#ece6dd]">
                <summary className="cursor-pointer min-h-[44px] flex items-center justify-between gap-2 text-[12px] font-medium text-[#7c6a60] hover:text-[#241715] list-none">
                  <span>Detail teknis cakupan data</span>
                  <ChevronDown className="w-4 h-4 group-open:rotate-180 transition-transform shrink-0" aria-hidden="true" />
                </summary>
                <div className="pb-2 space-y-1 text-[12px] text-[#6d594e]">
                  <p>Sumber: {data.source} · Status: {technicalStateLabel[data.state] ?? data.state}</p>
                  <p>Periode efektif: {data.effective_period.from ?? '—'} – {data.effective_period.to ?? '—'}</p>
                  <p>Cakupan: {data.coverage.complete_days}/{data.coverage.expected_days} hari lengkap</p>
                  <p>Pembaruan terakhir: {formatWibDateTime(data.last_refreshed_at)}</p>
                </div>
              </details>
            </section>
          </div>
        )
      )}
    </div>
  );
}

export function AnalyticsDashboard({ isPreviewMode = false }) {
  return (
    <div className="space-y-6 min-w-0">
      <ForecastPanel isPreviewMode={isPreviewMode} />
      <SkipPanel isPreviewMode={isPreviewMode} />
    </div>
  );
}
