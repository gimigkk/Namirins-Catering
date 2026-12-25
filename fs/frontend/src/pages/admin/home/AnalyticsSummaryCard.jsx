import React from 'react';
import { Panel } from '../../../components/Panel.jsx';
import { IconArrowUpRight } from '../../../components/Icons.jsx';
import { formatInt } from '../customers/analytics/analyticsPresentation.js';

const FORECAST_CELL_ROWS = 12;
const SKIP_METER_CELLS = 20;

function computeCellCounts(bar, maxTotal) {
  if (bar.isClosed || bar.total <= 0) {
    return { morningCells: 0, afternoonCells: 0 };
  }
  const totalCells = Math.max(1, Math.min(FORECAST_CELL_ROWS, Math.round((bar.total / maxTotal) * FORECAST_CELL_ROWS)));
  if (bar.morning > 0 && bar.afternoon > 0 && totalCells >= 2) {
    const morningCells = Math.max(1, Math.min(totalCells - 1, Math.round((bar.morning / bar.total) * totalCells)));
    return { morningCells, afternoonCells: totalCells - morningCells };
  }
  if (bar.morning > 0) return { morningCells: totalCells, afternoonCells: 0 };
  return { morningCells: 0, afternoonCells: totalCells };
}

function ForecastMiniBars({ bars = [] }) {
  if (!bars.length) return null;
  const maxTotal = Math.max(...bars.map((b) => b.total), 1);

  return (
    <div className="home-mini-bars" role="img" aria-label="Grafik perkiraan porsi per hari">
      {bars.map((bar) => {
        const { morningCells, afternoonCells } = computeCellCounts(bar, maxTotal);
        const filledCells = morningCells + afternoonCells;
        return (
          <div
            key={bar.date}
            className="home-mini-bar-col"
            data-peak={bar.isPeak ? 'true' : undefined}
            data-closed={bar.isClosed ? 'true' : undefined}
            title={`${bar.dateLabel}: ${formatInt(bar.total)} porsi (Pagi ${formatInt(bar.morning)}, Sore ${formatInt(bar.afternoon)})`}
          >
            <span className="home-mini-bar-val">
              {bar.isClosed ? '–' : formatInt(bar.total)}
            </span>
            <div className="home-mini-bar-cells" aria-hidden="true">
              {Array.from({ length: FORECAST_CELL_ROWS }, (_, idx) => {
                let kind = bar.isClosed ? 'closed' : 'empty';
                if (idx < morningCells) kind = 'morning';
                else if (idx < filledCells) kind = 'afternoon';
                return <span key={idx} className="home-mini-cell" data-kind={kind} />;
              })}
            </div>
            <span className="home-mini-bar-day">{bar.dayLabel}</span>
          </div>
        );
      })}
    </div>
  );
}

export function AnalyticsSummaryCard({ analyticsSummary, isPreviewMode, onOpenAnalytics }) {
  const hotspots = analyticsSummary?.skipHotspots || [];
  const dailyBars = analyticsSummary?.dailyBars || [];
  const topCutoff = hotspots[0]?.cutoff;

  return (
    <Panel
      headingId="home-analytics-title"
      title="Perkiraan Belanja & Pola Skip"
      meta={
        onOpenAnalytics ? (
          <button
            type="button"
            onClick={onOpenAnalytics}
            aria-label="Buka Prediksi"
            title="Buka Prediksi"
            className="home-analytics-open"
          >
            <span>Prediksi</span>
            <IconArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        ) : null
      }
      className="home-card lg:col-span-2"
      bodyClassName={
        analyticsSummary?.mode === 'operational'
          ? 'home-analytics-body home-analytics-body--flush'
          : 'home-analytics-body'
      }
    >
      {isPreviewMode && !analyticsSummary ? (
        <p className="text-xs text-[#755347]">
          Masuk dengan akun Admin untuk melihat ringkasan perkiraan porsi dan pola skip dapur secara langsung.
        </p>
      ) : !analyticsSummary ? (
        <p className="text-xs text-[#755347]">
          Ringkasan prediksi belum dimuat. Buka halaman Prediksi Dapur untuk melihat status terbaru.
        </p>
      ) : analyticsSummary.mode === 'collecting' ? (
        <div className="space-y-3">
          {analyticsSummary.skipHighlight && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[#361413]">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#755347]">
                  {analyticsSummary.skipHighlight.label}, {analyticsSummary.skipHighlight.period}
                </p>
                <p className="text-xs text-[#563127]">{analyticsSummary.skipHighlight.detail}</p>
              </div>
              <span className="text-lg font-bold tabular-nums text-[#361413]">
                {analyticsSummary.skipHighlight.rateText}
              </span>
            </div>
          )}

          {analyticsSummary.progress && (
            <div className="rounded-xl bg-[#faf3e6] px-3.5 py-2.5 space-y-1.5 text-xs text-[#6d3e14]">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>Catatan dapur asli menuju prediksi otomatis</span>
                <span className="tabular-nums">
                  {formatInt(analyticsSummary.progress.current)} / {formatInt(analyticsSummary.progress.target)} hari
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#eddab5] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#b87518]"
                  style={{
                    width: `${Math.max(
                      analyticsSummary.progress.percent,
                      analyticsSummary.progress.current > 0 ? 4 : 0,
                    )}%`,
                  }}
                />
              </div>
              <p className="text-[11px] leading-relaxed">{analyticsSummary.safetyNote}</p>
            </div>
          )}

          {analyticsSummary.forecastSnippet && (
            <p className="text-xs text-[#755347] leading-relaxed">
              {analyticsSummary.forecastSnippet}
            </p>
          )}
        </div>
      ) : (
        <div className="home-analytics-split">
          {/* LEFT: 7-day forecast headline + stacked mini bar chart */}
          <div className="home-analytics-col">
            <div className="home-analytics-kpis">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#755347]">
                  Total belanja ({analyticsSummary.periodSummary.rangeText})
                </p>
                <p className="text-xl font-bold text-[#361413] tabular-nums leading-tight mt-0.5">
                  {formatInt(analyticsSummary.periodSummary.totalPortions)} porsi
                </p>
              </div>
              <div className="home-analytics-tomorrow">
                <p className="text-[11px] font-medium text-[#755347]">
                  {analyticsSummary.tomorrow?.isExactTomorrow ? 'Besok' : 'Terdekat'}
                </p>
                {analyticsSummary.tomorrow ? (
                  <p className="text-[13px] font-bold text-[#361413] tabular-nums leading-tight mt-0.5">
                    {analyticsSummary.tomorrow.isClosedOrZero
                      ? 'Libur (0)'
                      : `~${formatInt(analyticsSummary.tomorrow.total)} porsi`}
                  </p>
                ) : (
                  <p className="text-xs text-[#755347] mt-0.5">Menunggu</p>
                )}
              </div>
            </div>

            {dailyBars.length > 0 ? (
              <ForecastMiniBars bars={dailyBars} />
            ) : analyticsSummary.staleNote ? (
              <p className="text-xs text-[#755347]">{analyticsSummary.staleNote}</p>
            ) : null}

            {(analyticsSummary.periodSummary.busiestDay || dailyBars.length > 0) && (
              <div className="home-mini-footer">
                {analyticsSummary.periodSummary.busiestDay ? (
                  <p className="text-[11.5px] text-[#755347] m-0 tabular-nums">
                    Terpadat: <strong className="text-[#361413]">{analyticsSummary.periodSummary.busiestDay}</strong>
                  </p>
                ) : <span />}
                {dailyBars.length > 0 && (
                  <div className="home-mini-legend" aria-hidden="true">
                    <span><i className="home-mini-dot-morning" />Pagi</span>
                    <span><i className="home-mini-dot-afternoon" />Sore</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT: Skip hotspot horizontal meters */}
          <div className="home-analytics-col home-analytics-skip-col">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-[11px] font-medium text-[#755347] m-0">
                Pola skip tertinggi
              </p>
              {analyticsSummary.skipHighlight && (
                <span className="text-[11px] font-semibold text-[#5c473e] tabular-nums">
                  Rata-rata {analyticsSummary.skipHighlight.rateText}
                </span>
              )}
            </div>

            {hotspots.length > 0 ? (
              <div className="home-skip-meters">
                {hotspots.map((spot) => {
                  const filledCells =
                    spot.rate > 0
                      ? Math.max(1, Math.min(SKIP_METER_CELLS, Math.round(spot.rate * SKIP_METER_CELLS)))
                      : 0;
                  return (
                    <div key={spot.label} className="home-skip-meter-row">
                      <div className="home-skip-meter-head">
                        <span className="home-skip-meter-label">{spot.label}</span>
                        <span className="home-skip-meter-val">
                          {spot.rateText} <span className="text-[#7c6a60] font-normal">({spot.detail})</span>
                        </span>
                      </div>
                      <div className="home-skip-meter-cells" aria-hidden="true">
                        {Array.from({ length: SKIP_METER_CELLS }, (_, idx) => (
                          <span
                            key={idx}
                            className="home-skip-meter-cell"
                            data-filled={idx < filledCells ? 'true' : undefined}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#755347] m-0 leading-relaxed">
                {analyticsSummary.skipWarning?.text || 'Belum ada pola skip menonjol pada periode ini.'}
              </p>
            )}

            {topCutoff && (
              <p className="home-skip-cutoff">
                Tunggu batas skip {topCutoff} sebelum masak porsi akhir.
              </p>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}
