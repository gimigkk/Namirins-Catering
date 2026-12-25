import { CANONICAL_DORMS } from './analyticsPresentation.js';

// Deterministic preview fixtures (zero 401 polls)
export function buildPreviewForecastData(week = 'all') {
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

export const PREVIEW_HISTORY = {
  editions: [
    {
      id: 'preview-ed-1',
      source: 'operational',
      cycle_start: '2026-12-20',
      cycle_end: '2027-01-02',
    },
  ],
};

export const PREVIEW_JOB = {
  operational_history_days: 90,
  next_automatic_at: '2027-01-03T19:00:00+07:00',
  job: { status: 'SUCCEEDED' },
};

export const PREVIEW_EVALUATION = {
  evaluation: {
    metrics: {
      total: { mae: 3.8, rmse: 5.1, mape_percent: 6.4 },
      week_one: { mae: 3.5, rmse: 4.7, mape_percent: 5.9, actual_count: 14, mape_excluded_zero_count: 2 },
      week_two: { mae: 4.1, rmse: 5.5, mape_percent: 6.9, actual_count: 14, mape_excluded_zero_count: 2 },
    },
  },
};

export function buildPreviewSkipData({ source, period, dorm, session }) {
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
