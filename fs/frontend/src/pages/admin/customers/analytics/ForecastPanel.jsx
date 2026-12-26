import React, { useMemo, useState } from 'react';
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
import { api, extractApiError } from '../../../../lib/api.js';
import { Modal } from '../../../../components/Modal.jsx';
import { Panel } from '../../../../components/Panel.jsx';
import { SegmentedControl } from '../../../../components/SegmentedControl.jsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/Select.jsx';
import {
  buildForecastRows,
  CANONICAL_DORMS,
  describeAccuracy,
  describeForecastBanner,
  describeJobStatus,
  formatDateRange,
  formatDayWithWeekday,
  formatDecimal,
  formatInt,
  formatMetricPercent,
  formatShortDate,
  formatWibDateTime,
  sourceMeta,
  summarizeForecastByDorm,
  summarizeForecastRows,
} from './analyticsPresentation.js';
import {
  buildPreviewForecastData,
  PREVIEW_EVALUATION,
  PREVIEW_HISTORY,
  PREVIEW_JOB,
} from './analyticsPreview.js';
import { RequestState, technicalStateLabel, useAnalytics } from './useAnalytics.jsx';

const LATEST_EDITION = '__latest__';

// Faithful Autumn square dot-matrix column (dense uniform rounded squares, quiet #f2f2f2 background grid)
// Faithful Autumn square dot-matrix column rendered via SVG <pattern> tiles (~98% fewer SVG DOM nodes than per-dot <rect>s)
function AutumnDotShape(props) {
  const { x, y, width, height, fill, background, payload, dataKey, index = 0 } = props;
  if (width <= 0) return null;
  const dot = width >= 36 ? 6 : 5;
  const gap = 2;
  const step = dot + gap;
  const cols = Math.max(2, Math.min(5, Math.floor((width + gap) / step)));
  const groupW = cols * dot + (cols - 1) * gap;
  const startX = x + (width - groupW) / 2;

  const hasBg = dataKey === 'morning' && background && background.height > 0;
  const bgRows = hasBg ? Math.floor(background.height / step) : 0;
  const bgH = bgRows > 0 ? bgRows * step - gap : 0;
  const bgTop = hasBg && bgRows > 0 ? background.y + background.height - bgH : 0;
  const bgPatId = `wdot-bg-${index}-${dot}`;

  const val = Number(payload?.[dataKey] ?? 0);
  const rows = val && height > 0 ? Math.max(1, Math.round(height / step)) : 0;
  const fgH = rows > 0 ? rows * step - gap : 0;
  const fgTop = rows > 0 ? y + height - fgH : 0;
  const fgPatId = `wdot-${dataKey}-${index}-${dot}`;

  if (bgRows === 0 && rows === 0) return null;

  return (
    <g>
      <defs>
        {bgRows > 0 && (
          <pattern
            id={bgPatId}
            width={step}
            height={step}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${startX}, ${bgTop})`}
          >
            <rect width={dot} height={dot} rx={1.5} fill="#f3f3f3" />
          </pattern>
        )}
        {rows > 0 && (
          <pattern
            id={fgPatId}
            width={step}
            height={step}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${startX}, ${fgTop})`}
          >
            <rect width={dot} height={dot} rx={1.5} fill={fill} />
          </pattern>
        )}
      </defs>
      {bgRows > 0 && (
        <rect x={startX} y={bgTop} width={groupW} height={bgH} fill={`url(#${bgPatId})`} />
      )}
      {rows > 0 && (
        <rect x={startX} y={fgTop} width={groupW} height={fgH} fill={`url(#${fgPatId})`} />
      )}
    </g>
  );
}

// Autumn floating white card tooltip with dark date chip feel
function ForecastTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  const total = Number(row?.morning ?? 0) + Number(row?.afternoon ?? 0);
  return (
    <div className="rounded-[10px] bg-white border border-[#e2e2e2] px-3.5 py-2.5 shadow-[0_8px_24px_rgba(36,20,16,0.12)]">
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

export function ForecastPanel({ isPreviewMode = false }) {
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
    <div className="min-w-0">
      {/* Unified 2-Layer Frosted Forecast Panel (custom toolbar header) */}
      <Panel
        headingId="ds-forecast-title"
        header={
          <div className="pred-toolbar">
            <SegmentedControl
              mode="group"
              size="sm"
              className="pred-week-tabs"
              ariaLabel="Tampilan minggu"
              value={week}
              onChange={setWeek}
              options={[
                { id: 'all', label: 'Semua hari' },
                { id: '1', label: 'Minggu 1' },
                { id: '2', label: 'Minggu 2' },
              ]}
            />

            <div className="pred-controls-pair">
              <Select
                value={selection || LATEST_EDITION}
                onValueChange={(v) => setSelection(v === LATEST_EDITION ? '' : v)}
              >
                <SelectTrigger size="sm" aria-label="Periode perkiraan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={LATEST_EDITION}>Perkiraan terbaru</SelectItem>
                  {history.data?.editions?.map((e) => (
                    <SelectItem value={String(e.id)} key={e.id}>
                      {formatShortDate(e.cycle_start)} – {formatShortDate(e.cycle_end)} · {sourceMeta(e.source).shortLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={dorm} onValueChange={setDorm}>
                <SelectTrigger size="sm" aria-label="Lokasi perkiraan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Semua lokasi</SelectItem>
                  {CANONICAL_DORMS.map((v) => (
                    <SelectItem value={v} key={v}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        }
      >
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
                  <CartesianGrid strokeDasharray="2 3" stroke="#efefef" vertical={false} />
                  <XAxis
                    dataKey="forecast_date"
                    tickFormatter={formatShortDate}
                    interval="preserveStartEnd"
                    minTickGap={16}
                    axisLine={{ stroke: '#e5e5e5' }}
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

        {/* Attached 4-Column Hairline KPI Strip (gap-px eliminates broken divide-x/y seams) */}
        {edition && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#e5e5e5] border-t border-[#e5e5e5]">
            <div className="p-4 sm:p-5 bg-[#ffffff]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#56433a]">
                <span className="size-6 rounded-[6px] bg-[#361413] text-white inline-flex items-center justify-center shrink-0">
                  <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Total periode</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#361413] leading-tight mt-3">
                {summary.hasAnyPrediction ? formatInt(summary.totalPortions) : '—'}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] tabular-nums mt-1">
                {summary.hasAnyPrediction
                  ? `Pagi ${formatInt(summary.totalMorning)} · Sore ${formatInt(summary.totalAfternoon)}`
                  : 'Belum ada data'}
              </p>
            </div>

            <div className="p-4 sm:p-5 bg-[#ffffff]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#7c6a60]">
                <span className="size-6 rounded-[6px] bg-[#f2f2f2] text-[#56433a] inline-flex items-center justify-center shrink-0">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Rata-rata / hari</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#361413] leading-tight mt-3">
                {summary.avgDailyTotal == null ? '—' : formatInt(summary.avgDailyTotal)}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] tabular-nums mt-1">
                {summary.activeDays > 0 ? `${formatInt(summary.activeDays)} hari aktif` : 'Belum ada porsi'}
              </p>
            </div>

            <div className="p-4 sm:p-5 bg-[#ffffff]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#7c6a60]">
                <span className="size-6 rounded-[6px] bg-[#f2f2f2] text-[#6b1520] inline-flex items-center justify-center shrink-0">
                  <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Puncak pagi</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#361413] leading-tight mt-3">
                {summary.maxMorning ? formatInt(summary.maxMorning.value) : '—'}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] mt-1">
                {summary.maxMorning ? formatDayWithWeekday(summary.maxMorning.date) : '—'}
              </p>
            </div>

            <div className="p-4 sm:p-5 bg-[#ffffff]">
              <div className="flex items-center gap-2 text-[12px] font-medium text-[#7c6a60]">
                <span className="size-6 rounded-[6px] bg-[#f2f2f2] text-[#c8542a] inline-flex items-center justify-center shrink-0">
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="truncate">Puncak sore</span>
              </div>
              <p className="kpi-num text-[26px] font-semibold text-[#361413] leading-tight mt-3">
                {summary.maxAfternoon ? formatInt(summary.maxAfternoon.value) : '—'}
              </p>
              <p className="text-[11px] font-medium text-[#7c6a60] mt-1">
                {summary.maxAfternoon ? formatDayWithWeekday(summary.maxAfternoon.date) : '—'}
              </p>
            </div>
          </div>
        )}

        {/* Quiet Inline Footer inside card — NO nested bordered cards & FIXED items-start on details! */}
        <div className="px-5 sm:px-6 py-4 border-t border-[#e5e5e5] space-y-3">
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
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 items-start border-t border-[#f2f2f2] pt-1">
              <details className="group border-b border-[#f2f2f2] md:border-b-0">
                <summary className="cursor-pointer min-h-[44px] flex items-center justify-between gap-2 text-[13px] font-semibold text-[#241715] list-none">
                  <span>Lihat angka perkiraan per hari {dorm !== 'all' ? `(${dorm})` : ''}</span>
                  <ChevronDown className="w-4 h-4 text-[#826f65] group-open:rotate-180 transition-transform shrink-0" aria-hidden="true" />
                </summary>
                <div className="pb-3 overflow-x-auto">
                  <table className="w-full text-xs text-left text-[#241715]">
                    <thead>
                      <tr className="text-[#826f65] border-b border-[#e5e5e5]">
                        <th className="py-1.5 pr-2 font-medium">Tanggal</th>
                        <th className="py-1.5 px-2 text-right font-medium">Pagi</th>
                        <th className="py-1.5 px-2 text-right font-medium">Sore</th>
                        <th className="py-1.5 pl-2 text-right font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.daily.map((row) => (
                        <tr key={row.forecast_date} className="border-b border-[#f4f4f4] last:border-b-0">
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

          <div className="pt-3 border-t border-[#f2f2f2] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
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
      </Panel>

      <Modal
        open={confirmOpen}
        onClose={() => !submitting && setConfirmOpen(false)}
        title="Perbarui Perkiraan Porsi?"
        subtitle="Hitung ulang perkiraan untuk sisa periode berjalan."
        footer={(
          <>
            <button type="button" onClick={() => setConfirmOpen(false)} className="btn-ghost min-h-[44px]">
              Batal
            </button>
            <button type="button" onClick={confirmTrigger} className="btn-primary-blue text-sm min-h-[44px]">
              Ya, Perbarui
            </button>
          </>
        )}
      >
        <p className="text-sm text-[#563127] m-0">
          Aman — proses ini tidak mengubah pesanan, kuota, maupun jadwal pengantaran pelanggan.
        </p>
      </Modal>
    </div>
  );
}
