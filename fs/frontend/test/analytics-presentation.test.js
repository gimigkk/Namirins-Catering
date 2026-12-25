import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import {
  buildForecastRows,
  buildHomeAnalyticsSummary,
  describeAccuracy,
  describeForecastBanner,
  describeJobStatus,
  describeSkipSummary,
  formatDateRange,
  formatDayWithWeekday,
  formatDecimal,
  formatFullDate,
  formatInt,
  formatMetricPercent,
  formatPercent,
  formatShortDate,
  formatWibDateTime,
  sourceMeta,
  summarizeForecastByDorm,
  summarizeForecastRows,
} from '../src/pages/admin/customers/analytics/analyticsPresentation.js';

test('formatInt and formatPercent use consistent Indonesian formatting', () => {
  assert.equal(formatInt(1122), '1.122');
  assert.equal(formatInt(10787), '10.787');
  assert.equal(formatInt(0), '0');
  assert.equal(formatInt(null), '—');

  assert.equal(formatPercent(null), '—');
  assert.equal(formatPercent(0), '0%');
  assert.equal(formatPercent(120 / 1122), '10,70%');
  assert.equal(formatPercent(919 / 10787), '8,52%');
});

test('buildForecastRows and summarizeForecastByDorm filter per dorm without losing null slots', () => {
  const rows = [
    { forecast_date: '2026-12-07', morning: 85, afternoon: 64 },
    { forecast_date: '2026-12-21', morning: null, afternoon: 55 },
  ];
  const predictions = [
    { forecast_date: '2026-12-07', session: 'morning', dorm_cluster: 'Asrama IPB', predicted_portions: 38 },
    { forecast_date: '2026-12-07', session: 'afternoon', dorm_cluster: 'Asrama IPB', predicted_portions: 25 },
    { forecast_date: '2026-12-07', session: 'morning', dorm_cluster: 'Kost', predicted_portions: 21 },
    { forecast_date: '2026-12-07', session: 'afternoon', dorm_cluster: 'Kost', predicted_portions: 17 },
    { forecast_date: '2026-12-21', session: 'afternoon', dorm_cluster: 'Kost', predicted_portions: 15 },
  ];

  assert.deepEqual(buildForecastRows(rows, predictions, 'all'), rows);
  assert.deepEqual(buildForecastRows(rows, predictions, 'Kost'), [
    { forecast_date: '2026-12-07', morning: 21, afternoon: 17 },
    { forecast_date: '2026-12-21', morning: null, afternoon: 15 },
  ]);

  const byDorm = summarizeForecastByDorm(predictions);
  assert.deepEqual(byDorm.find((d) => d.dorm === 'Asrama IPB'), { dorm: 'Asrama IPB', morning: 38, afternoon: 25, total: 63 });
  assert.deepEqual(byDorm.find((d) => d.dorm === 'Kost'), { dorm: 'Kost', morning: 21, afternoon: 32, total: 53 });
  assert.deepEqual(byDorm.find((d) => d.dorm === 'Asrama Cifor'), { dorm: 'Asrama Cifor', morning: 0, afternoon: 0, total: 0 });
});

test('summarizeForecastRows calculates period totals, busiest/lightest days, and closed/null slots', () => {
  const rows = [
    { forecast_date: '2026-12-07', morning: 85, afternoon: 64 },
    { forecast_date: '2026-12-08', morning: 81, afternoon: 60 },
    { forecast_date: '2026-12-13', morning: 0, afternoon: 0 },
    { forecast_date: '2026-12-21', morning: null, afternoon: 55 },
  ];
  const summary = summarizeForecastRows(rows);
  assert.equal(summary.activeDays, 3);
  assert.equal(summary.closedDays, 1);
  assert.equal(summary.totalMorning, 166);
  assert.equal(summary.totalAfternoon, 179);
  assert.equal(summary.totalPortions, 345);
  assert.equal(summary.avgDailyTotal, 115);
  assert.deepEqual(summary.maxMorning, { value: 85, date: '2026-12-07' });
  assert.deepEqual(summary.maxAfternoon, { value: 64, date: '2026-12-07' });
  assert.equal(summary.busiestDay.date, '2026-12-07');
  assert.equal(summary.busiestDay.total, 149);
  assert.equal(summary.lightestDay.date, '2026-12-21');
  assert.equal(summary.lightestDay.total, 55);
  assert.equal(summary.daily[2].isClosedOrZero, true);
});

test('describeForecastBanner gives explicit safety directive for simulation and operational modes', () => {
  const simBanner = describeForecastBanner(
    { source: 'synthetic', source_reason: 'historical_seed', cycle_start: '2026-12-07', cycle_end: '2026-12-13' },
    'stale',
    2,
    '2026-12-20T19:00:00.000Z',
  );
  assert.equal(simBanner.tone, 'amber');
  assert.match(simBanner.body, /Jangan gunakan angka contoh ini untuk belanja riil/);
  assert.match(simBanner.body, /2 dari 84 hari/);
  assert.deepEqual(simBanner.progress, { current: 2, target: 84, percent: 2 });

  const incompleteBanner = describeForecastBanner(
    { source: 'synthetic', source_reason: 'operational_history_incomplete', cycle_start: '2027-01-04', cycle_end: '2027-01-17' },
    'ready',
    83,
    '2027-01-18T02:00:00+07:00',
  );
  assert.equal(incompleteBanner.tone, 'amber');
  assert.match(incompleteBanner.body, /Jangan gunakan angka contoh ini untuk belanja riil/);

  const opsBanner = describeForecastBanner(
    { source: 'operational', source_reason: null, cycle_start: '2027-04-12', cycle_end: '2027-04-25' },
    'ready',
    84,
    '2027-04-26T02:00:00+07:00',
  );
  assert.equal(opsBanner.tone, 'teal');
  assert.equal(opsBanner.progress, null);
});

test('describeAccuracy and describeJobStatus translate technical metrics into plain Indonesian', () => {
  assert.equal(describeAccuracy(null), null);
  assert.match(
    describeAccuracy({ total: { mae: 2.167, mape_percent: 12.27 } }),
    /Rata-rata perkiraan meleset sekitar ±2,2 porsi per sesi \(sekitar 12,3%\)\./,
  );
  assert.match(
    describeAccuracy({ total: { mae: 2.0, mape_percent: null } }),
    /Rata-rata perkiraan meleset sekitar ±2 porsi per sesi\./,
  );
  assert.match(describeJobStatus(null, '2026-12-20T19:00:00.000Z'), /21 Des 2026, 02\.00 WIB/);
  assert.match(describeJobStatus({ status: 'RUNNING' }, null), /Sedang menghitung/);
  assert.equal(formatDateRange('2026-12-21', '2027-01-03'), '21 Des 2026 – 3 Jan 2027');
});

test('describeSkipSummary computes daily skip impact on active scheduled days and hides zero-skip charts', () => {
  const zeroSkip = describeSkipSummary({
    source: 'operational',
    requested_period: { from: '2026-12-13', to: '2026-12-19' },
    effective_period: { from: '2026-12-18', to: '2026-12-19' },
    coverage: { complete_days: 2, expected_days: 2, missing_dates: [] },
    totals: { scheduled_count: 28, skipped_count: 0, skip_rate: 0 },
    trend: [
      { metric_date: '2026-12-18', complete: true, scheduled_count: 12, skipped_count: 0, skip_rate: 0 },
      { metric_date: '2026-12-19', complete: true, scheduled_count: 16, skipped_count: 0, skip_rate: 0 },
    ],
    breakdown: [
      { dorm_cluster: 'Kost', session: 'morning', scheduled_count: 14, skipped_count: 0, skip_rate: 0 },
      { dorm_cluster: 'Kost', session: 'afternoon', scheduled_count: 14, skipped_count: 0, skip_rate: 0 },
    ],
    recommendation_eligible: false,
  });
  assert.equal(zeroSkip.hasAnySkip, false);
  assert.equal(zeroSkip.activeScheduledDays, 2);
  assert.equal(zeroSkip.avgSkippedPerActiveDay, 0);
  assert.match(zeroSkip.truncatedPeriodNote, /18 Des 2026/);
  assert.match(zeroSkip.plainRateSentence, /belum ada pelanggan yang skip/i);

  const simTrend = [
    ...Array.from({ length: 72 }, (_, i) => ({ metric_date: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`, complete: true, scheduled_count: 150, skipped_count: 13, skip_rate: 13 / 150 })),
    ...Array.from({ length: 12 }, (_, i) => ({ metric_date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`, complete: true, scheduled_count: 0, skipped_count: 0, skip_rate: null })),
  ];
  const simSkip = describeSkipSummary({
    source: 'synthetic',
    requested_period: { from: '2026-09-14', to: '2026-12-06' },
    effective_period: { from: '2026-09-14', to: '2026-12-06' },
    coverage: { complete_days: 84, expected_days: 84, missing_dates: [] },
    totals: { scheduled_count: 10787, skipped_count: 919, skip_rate: 919 / 10787 },
    trend: simTrend,
    breakdown: [
      { dorm_cluster: 'Asrama IPB', session: 'morning', scheduled_count: 2766, skipped_count: 201, skip_rate: 201 / 2766 },
      { dorm_cluster: 'Kost', session: 'afternoon', scheduled_count: 1122, skipped_count: 120, skip_rate: 120 / 1122 },
    ],
    recommendation_eligible: true,
  });
  assert.equal(simSkip.hasAnySkip, true);
  assert.equal(simSkip.activeScheduledDays, 72);
  assert.equal(Math.round(simSkip.avgSkippedPerActiveDay * 10) / 10, 12.8);
  assert.match(simSkip.plainRateSentence, /12,8 porsi per hari aktif/);
  assert.match(simSkip.advice.text, /Kost – Sore \(120 dari 1\.122 porsi, 10,70%\)/);
  assert.match(simSkip.advice.text, /12\.00 WIB/);
  assert.match(simSkip.advice.text, /12,8 porsi\/hari/);
});

test('AnalyticsDashboard SSR renders plain-language headings, dorm filter, and controls cleanly', async (t) => {
  const vite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => vite.close());
  const { AnalyticsDashboard } = await vite.ssrLoadModule('/src/pages/admin/customers/analytics/AnalyticsDashboard.jsx');
  const html = renderToStaticMarkup(createElement(AnalyticsDashboard));
  assert.ok(html.includes('Perkiraan Porsi Masak'));
  assert.ok(html.includes('Kebiasaan Libur (Skip) Pelanggan'));
  assert.ok(html.includes('aria-label="Lokasi perkiraan"'));
  assert.ok(html.includes('Data Asli Dapur'));
  assert.ok(html.includes('Data Contoh (Simulasi)'));
  assert.ok(html.includes('Perbarui perkiraan'));
});

test('buildHomeAnalyticsSummary adapts cleanly between collecting (<84 days) and operational modes', () => {
  assert.equal(buildHomeAnalyticsSummary(), null);

  const collecting = buildHomeAnalyticsSummary({
    todayIso: '2026-12-20',
    forecast: {
      state: 'stale',
      edition: { source: 'synthetic', cycle_start: '2026-12-07', cycle_end: '2026-12-13' },
      rows: [
        { forecast_date: '2026-12-07', morning: 85, afternoon: 64 },
        { forecast_date: '2026-12-08', morning: 81, afternoon: 60 },
      ],
    },
    job: { operational_history_days: 2, next_automatic_at: '2026-12-20T19:00:00.000Z' },
    skips: {
      source: 'operational',
      effective_period: { from: '2026-12-18', to: '2026-12-19' },
      coverage: { complete_days: 2, expected_days: 2, missing_dates: [] },
      totals: { scheduled_count: 28, skipped_count: 0, skip_rate: 0 },
      trend: [],
      breakdown: [],
      recommendation_eligible: false,
    },
  });
  assert.equal(collecting.mode, 'collecting');
  assert.equal(collecting.skipHighlight.isOperational, true);
  assert.equal(collecting.skipHighlight.rateText, '0%');
  assert.equal(collecting.skipHighlight.detail, '0 dari 28 porsi');
  assert.deepEqual(collecting.progress, { current: 2, target: 84, percent: 2 });
  assert.match(collecting.safetyNote, /Manifes/);
  assert.match(collecting.forecastSnippet, /rata-rata 145 porsi\/hari/);

  const operational = buildHomeAnalyticsSummary({
    todayIso: '2027-04-12',
    forecast: {
      state: 'ready',
      edition: { source: 'operational', cycle_start: '2027-04-12', cycle_end: '2027-04-25' },
      rows: [
        { forecast_date: '2027-04-12', morning: null, afternoon: 60 },
        { forecast_date: '2027-04-13', morning: 85, afternoon: 64 },
        { forecast_date: '2027-04-14', morning: 75, afternoon: 55 },
      ],
    },
    job: { operational_history_days: 84, next_automatic_at: '2027-04-26T02:00:00+07:00' },
    skips: {
      source: 'operational',
      effective_period: { from: '2027-04-05', to: '2027-04-11' },
      coverage: { complete_days: 7, expected_days: 7, missing_dates: [] },
      totals: { scheduled_count: 1000, skipped_count: 90, skip_rate: 0.09 },
      trend: [{ metric_date: '2027-04-10', complete: true, scheduled_count: 150, skipped_count: 15, skip_rate: 0.1 }],
      breakdown: [
        { dorm_cluster: 'Asrama IPB', session: 'morning', scheduled_count: 500, skipped_count: 30, skip_rate: 0.06 },
        { dorm_cluster: 'Kost', session: 'afternoon', scheduled_count: 500, skipped_count: 60, skip_rate: 0.12 },
      ],
      recommendation_eligible: true,
    },
  });
  assert.equal(operational.mode, 'operational');
  assert.equal(operational.tomorrow.isExactTomorrow, true);
  assert.equal(operational.tomorrow.total, 149);
  assert.equal(operational.tomorrow.morning, 85);
  assert.equal(operational.tomorrow.afternoon, 64);
  assert.equal(operational.periodSummary.totalPortions, 339);
  assert.match(operational.skipWarning.text, /Kost – Sore/);
  assert.match(operational.skipWarning.text, /12\.00 WIB/);
});

test('HomePage SSR renders adaptive analytics summary card for collecting and operational states', async (t) => {
  const vite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => vite.close());
  const { HomePage } = await vite.ssrLoadModule('/src/pages/admin/home/HomePage.jsx');
  const baseProps = {
    weeklyLoad: [],
    todayStats: { morning: 8, afternoon: 8, skipsApproved: 0 },
    isPreviewMode: false,
    currentUser: { full_name: 'Admin' },
    drafts: [],
    customers: [],
    auditLogs: [],
    onOpenAnalytics: () => {},
  };

  const collectingHtml = renderToStaticMarkup(createElement(HomePage, {
    ...baseProps,
    analyticsOverview: {
      forecast: {
        state: 'stale',
        edition: { source: 'synthetic', cycle_start: '2026-12-07', cycle_end: '2026-12-13' },
        rows: [{ forecast_date: '2026-12-07', morning: 85, afternoon: 64 }],
      },
      job: { operational_history_days: 2, next_automatic_at: '2026-12-20T19:00:00.000Z' },
      skips: {
        source: 'operational',
        effective_period: { from: '2026-12-18', to: '2026-12-19' },
        coverage: { complete_days: 2, expected_days: 2, missing_dates: [] },
        totals: { scheduled_count: 28, skipped_count: 0, skip_rate: 0 },
        trend: [],
        breakdown: [],
        recommendation_eligible: false,
      },
    },
  }));
  assert.ok(collectingHtml.includes('Perkiraan Belanja &amp; Pola Skip'));
  assert.ok(collectingHtml.includes('Skip asli dapur'));
  assert.ok(collectingHtml.includes('0 dari 28 porsi'));
  assert.ok(collectingHtml.includes('2 / 84 hari'));
  assert.ok(collectingHtml.includes('Buka Prediksi'));

  const operationalHtml = renderToStaticMarkup(createElement(HomePage, {
    ...baseProps,
    analyticsOverview: {
      forecast: {
        state: 'ready',
        edition: { source: 'operational', cycle_start: '2026-12-20', cycle_end: '2027-01-02' },
        rows: [
          { forecast_date: '2026-12-20', morning: null, afternoon: 60 },
          { forecast_date: '2026-12-21', morning: 85, afternoon: 64 },
        ],
      },
      job: { operational_history_days: 84, next_automatic_at: '2027-01-03T19:00:00.000Z' },
      skips: null,
    },
  }));
  assert.ok(operationalHtml.includes('aria-label="Buka Prediksi"'));
  assert.ok(!operationalHtml.includes('Data Asli Dapur'));
  assert.ok(operationalHtml.includes('209 porsi'));
});

test('missing or broken numbers and dates show a dash, never NaN or Invalid Date', () => {
  for (const format of [formatDecimal, formatMetricPercent, formatInt, formatPercent]) {
    for (const value of [null, undefined, 'abc', NaN]) assert.equal(format(value), '—', `${format.name}(${value})`);
  }
  for (const format of [formatShortDate, formatFullDate, formatDayWithWeekday, formatWibDateTime]) {
    for (const value of [null, '', 'kemarin']) assert.equal(format(value), '—', `${format.name}(${value})`);
  }
  assert.equal(formatDateRange('2026-12-07', null), '—');
  assert.deepEqual([formatMetricPercent(0), formatMetricPercent(12.5), formatDecimal(1.257)], ['0%', '12,50%', '1,26']);
});

test('chart dates stay on the service date and job times stay in WIB for a browser in New York', (t) => {
  const original = process.env.TZ;
  t.after(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });
  process.env.TZ = 'America/New_York';
  assert.deepEqual([formatShortDate('2027-01-01'), formatFullDate('2027-01-01'), formatDayWithWeekday('2027-01-01')], ['1 Jan', '1 Jan 2027', 'Jum, 1 Jan']);
  assert.equal(formatDateRange('2027-01-01', '2027-01-01'), '1 Jan 2027');
  assert.equal(formatWibDateTime('2026-12-31T17:00:00Z'), '1 Jan 2027, 00.00 WIB');
});

test('simulated and real data can never carry the same label', () => {
  assert.deepEqual([sourceMeta('synthetic').label, sourceMeta('synthetic').tone], ['Data Contoh (Simulasi)', 'amber']);
  assert.deepEqual([sourceMeta('operational').label, sourceMeta('operational').tone], ['Data Asli Dapur', 'teal']);
});

test('an expired operational forecast tells the kitchen when the next one arrives', () => {
  const banner = describeForecastBanner({ source: 'operational' }, 'stale', 84, '2027-01-17T19:00:00Z');
  assert.match(banner.title, /periode sudah lewat/);
  assert.match(banner.body, /18 Jan 2027, 02\.00 WIB/);
  assert.equal(describeForecastBanner(null, 'empty'), null);
  assert.match(describeForecastBanner({ source: 'synthetic' }, 'ready', null).body, /pakai tab Manifes/);
});

test('every forecast job state explains what happens next', () => {
  const next = '2027-01-17T19:00:00Z';
  for (const [job, text] of [
    [{ status: 'QUEUED' }, /Sedang menghitung/], [{ status: 'RETRY_WAIT', next_attempt_at: '2027-01-04T03:30:00Z' }, /4 Jan 2027, 10\.30 WIB/],
    [{ status: 'SUCCEEDED' }, /selesai.*18 Jan 2027/], [{ status: 'FAILED' }, /belum berhasil.*18 Jan 2027/],
  ]) assert.match(describeJobStatus(job, next), text, job.status);
});

test('the home summary falls back to the next cooking day, and never to a day of an expired period', () => {
  const forecast = { state: 'ready', edition: { source: 'operational', cycle_start: '2027-01-04', cycle_end: '2027-01-17' }, rows: [
    { forecast_date: '2027-01-10', morning: 0, afternoon: 0 }, { forecast_date: '2027-01-11', morning: 30, afternoon: null },
  ] };
  const onSunday = buildHomeAnalyticsSummary({ forecast, todayIso: '2027-01-09' }).tomorrow;
  assert.deepEqual([onSunday.isExactTomorrow, onSunday.isClosedOrZero], [true, true], 'a closed tomorrow must be announced as closed');
  const later = buildHomeAnalyticsSummary({ forecast, todayIso: '2027-01-05' }).tomorrow;
  assert.deepEqual([later.isExactTomorrow, later.dateLabel, later.total, later.afternoon], [false, 'Sen, 11 Jan', 30, null]);
  const stale = buildHomeAnalyticsSummary({ forecast: { ...forecast, state: 'stale' }, job: { next_automatic_at: '2027-01-17T19:00:00Z' }, todayIso: '2027-01-20' });
  assert.equal(stale.tomorrow, null);
  assert.match(stale.staleNote, /18 Jan 2027/);
});
