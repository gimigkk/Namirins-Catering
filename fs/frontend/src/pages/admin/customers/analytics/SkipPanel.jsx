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
import { ChevronDown } from 'lucide-react';
import { api } from '../../../../lib/api.js';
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
  CANONICAL_DORMS,
  describeSkipSummary,
  formatDayWithWeekday,
  formatDecimal,
  formatInt,
  formatPercent,
  formatWibDateTime,
  sessionShortLabel,
} from './analyticsPresentation.js';
import { buildPreviewSkipData } from './analyticsPreview.js';
import { RequestState, technicalStateLabel, useAnalytics } from './useAnalytics.jsx';

// Miron terracotta ramp — muted warm paper -> deep wine
const HEATMAP_SHADES = ['#f3f3f3', '#edd0c4', '#de9c84', '#c56547', '#7b1d22'];

function heatmapColorForRate(rate) {
  if (rate == null || rate <= 0) return HEATMAP_SHADES[0];
  if (rate < 0.05) return HEATMAP_SHADES[1];
  if (rate < 0.1) return HEATMAP_SHADES[2];
  if (rate < 0.16) return HEATMAP_SHADES[3];
  return HEATMAP_SHADES[4];
}

export function SkipPanel({ isPreviewMode = false }) {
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
    <div className="flex flex-col gap-[var(--panel-gap)] min-w-0" aria-labelledby="ds-skip-title">
      {/* Flat Skip Control Panel */}
      <Panel as="div" nested={false}>
        <div className="pred-skip-header">
          <div>
            <h2 id="ds-skip-title" className="text-[15px] font-semibold text-[#361413]">
              Kebiasaan Libur (Skip) Pelanggan
            </h2>
            <p className="text-[12px] text-[#7c6a60] mt-0.5">
              {skipInfo?.periodText || 'Proporsi porsi dimasak vs skip agar dapur tidak masak berlebih.'}
            </p>
          </div>

          <SegmentedControl
            mode="group"
            size="sm"
            ariaLabel="Sumber data skip"
            className="self-start sm:self-auto"
            value={activeSource}
            onChange={changeSource}
            options={[
              { id: 'operational', label: 'Data Asli Dapur' },
              { id: 'synthetic', label: 'Data Contoh (Simulasi)' },
            ]}
          />
        </div>

        <div className="pred-skip-filters">
          <Select
            value={data?.source === 'operational' && period === 'all' ? '7' : period}
            onValueChange={setPeriod}
          >
            <SelectTrigger size="sm" aria-label="Rentang waktu">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(source === 'synthetic' || data?.source === 'synthetic' || (period === 'all' && data?.source !== 'operational')) && (
                <SelectItem value="all">Seluruh data contoh</SelectItem>
              )}
              <SelectItem value="7">7 hari terakhir</SelectItem>
              <SelectItem value="14">14 hari terakhir</SelectItem>
              <SelectItem value="30">30 hari terakhir</SelectItem>
              <SelectItem value="custom">Pilih tanggal</SelectItem>
            </SelectContent>
          </Select>
          <Select value={dorm} onValueChange={setDorm}>
            <SelectTrigger size="sm" aria-label="Lokasi">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {['all', ...CANONICAL_DORMS].map((v) => (
                <SelectItem value={v} key={v}>
                  {v === 'all' ? 'Semua lokasi' : v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={session} onValueChange={setSession}>
            <SelectTrigger size="sm" aria-label="Waktu makan">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Semua waktu</SelectItem>
              <SelectItem value="morning">Makan Pagi</SelectItem>
              <SelectItem value="afternoon">Makan Sore</SelectItem>
            </SelectContent>
          </Select>
          {period === 'custom' && (
            <>
              <input type="date" aria-label="Tanggal awal" className="pred-select" value={from} onChange={(e) => setFrom(e.target.value)} />
              <input type="date" aria-label="Tanggal akhir" className="pred-select" value={to} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
        </div>
      </Panel>

      {data?.source === 'synthetic' && (
        <p className="rounded-xl bg-[#faf3e6] px-3.5 py-2 text-xs text-[#70460b]">
          <strong>Data contoh (simulasi)</strong> — untuk gambaran pola awal, bukan transaksi asli Namirims.
        </p>
      )}

      {!validRange && <p className="text-sm text-[#9e1c14]">Pilih rentang tanggal yang valid.</p>}
      <RequestState request={request} />

      {data && skipInfo && (
        data.coverage.complete_days === 0 ? (
          <Panel as="div" bodyPad="md" bodyClassName="text-sm text-[#755347]">
            {data.source === 'operational'
              ? 'Belum ada hari dengan catatan dapur lengkap. Data akan muncul otomatis setelah sesi makan selesai.'
              : 'Belum ada data contoh yang dimuat.'}
          </Panel>
        ) : (
          /* 2 matching frosted trays side-by-side */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-[var(--panel-gap)] items-start">
            {/* LEFT TRAY: Proportion & Location Bars */}
            <Panel bodyPad="lg" bodyClassName="space-y-5">
              <div className="space-y-3 pb-5 border-b border-[#e5e5e5]">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-semibold text-[#361413]">Dimasak penuh</p>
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
                  className="h-4 w-full flex overflow-hidden bg-[#efefef]"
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
                    <SegmentedControl
                      mode="group"
                      size="sm"
                      ariaLabel="Satuan grafik perbandingan"
                      value={chartMode}
                      onChange={setChartMode}
                      options={[
                        { id: 'percent', label: 'Persen' },
                        { id: 'count', label: 'Porsi' },
                      ]}
                    />
                  </div>

                  <div className="h-[192px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dormChartData} margin={{ top: 8, right: 2, left: 2, bottom: 2 }} barSize={28}>
                        <CartesianGrid strokeDasharray="0" stroke="#f2f2f2" vertical={false} />
                        <XAxis
                          dataKey="dorm"
                          interval={0}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: '#361413', fontSize: 12, fontWeight: 600 }}
                        />
                        <YAxis
                          orientation="right"
                          width={34}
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
                            borderColor: '#e2e2e2',
                            backgroundColor: '#ffffff',
                            color: '#361413',
                            fontSize: 12,
                            boxShadow: '0 8px 24px rgba(54,20,19,0.1)',
                          }}
                        />
                        <Bar isAnimationActive={false} stackId="skip" dataKey="morning" name="Skip Pagi" fill="#361413" radius={0} />
                        <Bar isAnimationActive={false} stackId="skip" dataKey="afternoon" name="Skip Sore" fill="#c46237" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#e5e5e5] space-y-1">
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
            </Panel>

            {/* RIGHT TRAY: Terracotta Heatmap + Quiet Hairline Table */}
            <Panel bodyPad="lg" bodyClassName="space-y-5">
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
              <div className="overflow-x-auto border-t border-[#e5e5e5] pt-3">
                <table className="w-full text-[12px] text-left text-[#241715]">
                  <thead>
                    <tr className="text-[#826f65] border-b border-[#e5e5e5]">
                      <th className="py-2 pr-2 font-medium">Lokasi &amp; waktu</th>
                      <th className="py-2 px-2 text-right font-medium">Skip</th>
                      <th className="py-2 px-2 text-right font-medium">Jadwal</th>
                      <th className="py-2 pl-2 text-right font-medium">Persen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((r) => (
                      <tr key={r.dorm_cluster + r.session} className="border-b border-[#f4f4f4] last:border-b-0">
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

              <details className="group border-t border-[#e5e5e5]">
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
            </Panel>
          </div>
        )
      )}
    </div>
  );
}
