import React from 'react';
import { Panel } from '../../../components/Panel.jsx';
import { IconArrowUpRight } from '../../../components/Icons.jsx';
import { formatInt } from '../customers/analytics/analyticsPresentation.js';

export function AnalyticsSummaryCard({ analyticsSummary, isPreviewMode, onOpenAnalytics }) {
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
          bodyClassName="home-analytics-body"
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
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-0 sm:divide-x sm:divide-[#e6e6e6]">
                  <div className="min-w-0 sm:pr-4">
                    <p className="text-[11px] font-medium text-[#755347]">
                      {analyticsSummary.tomorrow?.isExactTomorrow ? 'Perkiraan besok' : 'Perkiraan terdekat'}
                    </p>
                    {analyticsSummary.tomorrow ? (
                      <>
                        <p className="mt-0.5 text-lg font-bold text-[#361413] tabular-nums leading-snug">
                          {analyticsSummary.tomorrow.isClosedOrZero
                            ? 'Libur (0 porsi)'
                            : `~${formatInt(analyticsSummary.tomorrow.total)} porsi`}
                        </p>
                        <p className="text-[11.5px] text-[#755347] tabular-nums">
                          {analyticsSummary.tomorrow.dateLabel}, Pagi{' '}
                          {analyticsSummary.tomorrow.morning == null ? '—' : formatInt(analyticsSummary.tomorrow.morning)}, Sore{' '}
                          {analyticsSummary.tomorrow.afternoon == null ? '—' : formatInt(analyticsSummary.tomorrow.afternoon)}
                        </p>
                      </>
                    ) : (
                      <p className="mt-0.5 text-xs text-[#755347]">
                        {analyticsSummary.staleNote ?? 'Menunggu periode perkiraan berikutnya.'}
                      </p>
                    )}
                  </div>

                  <div className="min-w-0 pt-3 border-t border-[#e6e6e6] sm:pt-0 sm:border-t-0 sm:pl-4">
                    <p className="text-[11px] font-medium text-[#755347]">
                      Total belanja ({analyticsSummary.periodSummary.rangeText})
                    </p>
                    <p className="mt-0.5 text-lg font-bold text-[#361413] tabular-nums leading-snug">
                      {formatInt(analyticsSummary.periodSummary.totalPortions)} porsi
                    </p>
                    {analyticsSummary.periodSummary.busiestDay && (
                      <p className="text-[11.5px] text-[#755347] truncate">
                        Terpadat: {analyticsSummary.periodSummary.busiestDay}
                      </p>
                    )}
                  </div>
                </div>

                {analyticsSummary.skipWarning && (
                  <p className="rounded-xl bg-[#fbf1ef] px-3.5 py-2.5 text-xs text-[#5e2923] leading-relaxed">
                    {analyticsSummary.skipWarning.text}
                  </p>
                )}
              </div>
            )}
        </Panel>
  );
}
