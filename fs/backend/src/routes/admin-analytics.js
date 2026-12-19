import { Router } from 'express';

const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const FORECAST_QUERY = `
  SELECT
    to_char(forecast_date, 'YYYY-MM-DD') AS forecast_date,
    session,
    dorm_cluster,
    predicted_portions,
    ci_lower,
    ci_upper,
    model_name
  FROM ds_demand_forecasts
  WHERE forecast_date > (
    SELECT MAX(forecast_date) - $1::int FROM ds_demand_forecasts
  )
  ORDER BY forecast_date ASC, session ASC, dorm_cluster ASC
`;

const SKIPS_QUERY = `
  SELECT
    to_char(metric_date, 'YYYY-MM-DD') AS metric_date,
    dorm_cluster,
    session,
    scheduled_count,
    skipped_count,
    skip_rate,
    is_synthetic
  FROM ds_skip_metrics
  ORDER BY dorm_cluster ASC, metric_date ASC, session ASC
`;

function toIsoDate(value) {
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return null;
}

function parseIsoDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return {
    year,
    month,
    day,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

function formatDateRange(startIso, endIso) {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  const startLabel = `${start.day} ${MONTH_NAMES[start.month - 1]}`;
  const endLabel = `${end.day} ${MONTH_NAMES[end.month - 1]}`;
  if (startIso === endIso) return `${startLabel} ${start.year}`;
  if (start.year === end.year && start.month === end.month) {
    return `${start.day} - ${end.day} ${MONTH_NAMES[start.month - 1]} ${start.year}`;
  }
  if (start.year === end.year) return `${startLabel} - ${endLabel} ${start.year}`;
  return `${startLabel} ${start.year} - ${endLabel} ${end.year}`;
}

function skipPercent(skipped, scheduled) {
  if (scheduled <= 0) return 0;
  return Math.round((skipped / scheduled) * 1000) / 10;
}

function buildForecast(rows) {
  const byDate = new Map();
  const models = new Set();
  for (const row of rows) {
    const iso = toIsoDate(row.forecast_date ?? row.date);
    if (!iso) continue;
    if (row.model_name) models.add(row.model_name);
    if (!byDate.has(iso)) {
      byDate.set(iso, {
        iso,
        morning: 0,
        afternoon: 0,
        ciLow: null,
        ciHigh: null,
        ciLowComplete: true,
        ciHighComplete: true,
        models: new Set(),
      });
    }
    const day = byDate.get(iso);
    if (row.model_name) day.models.add(row.model_name);
    const portions = Number(row.predicted_portions) || 0;
    if (row.session === 'morning') day.morning += portions;
    else if (row.session === 'afternoon') day.afternoon += portions;
    if (row.ci_lower == null) day.ciLowComplete = false;
    else day.ciLow = (day.ciLow ?? 0) + Number(row.ci_lower);
    if (row.ci_upper == null) day.ciHighComplete = false;
    else day.ciHigh = (day.ciHigh ?? 0) + Number(row.ci_upper);
  }

  const ordered = [...byDate.values()].sort((a, b) => a.iso.localeCompare(b.iso));
  const forecastRows = ordered.map((day) => {
    const parts = parseIsoDate(day.iso);
    return {
      date: `${parts.day} ${MONTH_NAMES[parts.month - 1]}`,
      day: DAY_NAMES[parts.weekday],
      forecast_date: day.iso,
      morning: day.morning,
      afternoon: day.afternoon,
      total: day.morning + day.afternoon,
      ci_low: day.ciLowComplete ? day.ciLow : null,
      ci_high: day.ciHighComplete ? day.ciHigh : null,
      model_name: day.models.size ? [...day.models].join(', ') : null,
    };
  });

  return {
    rows: forecastRows,
    date_range: ordered.length
      ? formatDateRange(ordered[0].iso, ordered[ordered.length - 1].iso)
      : null,
    model_name: models.size ? [...models].join(', ') : null,
    synthetic: true,
    is_synthetic: true,
  };
}

function buildSkips(rows) {
  const byDorm = new Map();
  let minDate = null;
  let maxDate = null;
  let synthetic = true;
  for (const row of rows) {
    const dorm = row.dorm_cluster ?? row.dorm ?? 'ALL';
    if (!byDorm.has(dorm)) {
      byDorm.set(dorm, {
        morning: { scheduled: 0, skipped: 0 },
        afternoon: { scheduled: 0, skipped: 0 },
      });
    }
    const bucket = byDorm.get(dorm);
    if (row.session === 'morning' || row.session === 'afternoon') {
      bucket[row.session].scheduled += Number(row.scheduled_count) || 0;
      bucket[row.session].skipped += Number(row.skipped_count) || 0;
    }
    if (row.is_synthetic === false) synthetic = false;
    const iso = toIsoDate(row.metric_date ?? row.date);
    if (iso) {
      if (!minDate || iso < minDate) minDate = iso;
      if (!maxDate || iso > maxDate) maxDate = iso;
    }
  }

  const skipRows = [...byDorm.entries()].map(([dorm, bucket]) => ({
    dorm,
    morning_skip_pct: skipPercent(bucket.morning.skipped, bucket.morning.scheduled),
    afternoon_skip_pct: skipPercent(bucket.afternoon.skipped, bucket.afternoon.scheduled),
  }));

  return {
    rows: skipRows,
    period: minDate && maxDate ? formatDateRange(minDate, maxDate) : null,
    synthetic,
    is_synthetic: synthetic,
  };
}

export function createAdminAnalyticsRouter({ db, guards }) {
  const router = Router();
  router.use(guards.requireAdmin);

  router.get('/analytics/forecast', async (req, res) => {
    const rawDays = req.query.days ?? '7';
    const text = Array.isArray(rawDays) ? '' : String(rawDays);
    const days = Number(text);
    if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(days) || days > 2147483647) {
      res.status(400).json({
        error: {
          code: 'INVALID_DAYS',
          message: 'Parameter days harus berupa bilangan bulat positif.',
          details: {},
        },
      });
      return;
    }
    const { rows } = await db.query(FORECAST_QUERY, [days]);
    res.json(buildForecast(rows ?? []));
  });

  router.get('/analytics/skips', async (_req, res) => {
    const { rows } = await db.query(SKIPS_QUERY);
    res.json(buildSkips(rows ?? []));
  });

  return router;
}
