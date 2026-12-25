export const MIN_OPERATIONAL_DAYS = 84;
export const CANONICAL_DORMS = ['Asrama IPB', 'Asrama Cifor', 'Kost'];

function parseUtcDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return null;
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatInt(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return Math.round(Number(value)).toLocaleString('id-ID');
}

export function formatDecimal(value, digits = 2) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return Number(value).toLocaleString('id-ID', { maximumFractionDigits: digits });
}

export function formatPercent(ratio) {
  if (ratio == null || Number.isNaN(Number(ratio))) return '—';
  if (Number(ratio) === 0) return '0%';
  return `${(Number(ratio) * 100).toLocaleString('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function formatMetricPercent(percentValue) {
  if (percentValue == null || Number.isNaN(Number(percentValue))) return '—';
  if (Number(percentValue) === 0) return '0%';
  return `${Number(percentValue).toLocaleString('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function formatShortDate(isoDate) {
  const date = parseUtcDate(isoDate);
  if (!date) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

export function formatFullDate(isoDate) {
  const date = parseUtcDate(isoDate);
  if (!date) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatDayWithWeekday(isoDate) {
  const date = parseUtcDate(isoDate);
  if (!date) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

export function formatDateRange(from, to) {
  const start = parseUtcDate(from);
  const end = parseUtcDate(to);
  if (!start || !end) return '—';
  if (from === to) return formatFullDate(from);
  if (start.getUTCFullYear() === end.getUTCFullYear()) {
    return `${formatShortDate(from)} – ${formatFullDate(to)}`;
  }
  return `${formatFullDate(from)} – ${formatFullDate(to)}`;
}

export function formatWibDateTime(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  const datePart = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
  const timePart = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(parsed);
  return `${datePart}, ${timePart} WIB`;
}

export function sourceMeta(source) {
  if (source === 'synthetic') {
    return {
      label: 'Data Contoh (Simulasi)',
      shortLabel: 'Data Contoh',
      tone: 'amber',
    };
  }
  return {
    label: 'Data Asli Dapur',
    shortLabel: 'Data Asli',
    tone: 'teal',
  };
}

export function sessionLabel(session) {
  if (session === 'morning') return 'Makan Pagi';
  if (session === 'afternoon') return 'Makan Sore';
  return 'Semua waktu';
}

export function sessionShortLabel(session) {
  if (session === 'morning') return 'Pagi';
  if (session === 'afternoon') return 'Sore';
  return session;
}

export function buildForecastRows(rows = [], predictions = [], dorm = 'all') {
  if (dorm === 'all' || !Array.isArray(predictions) || predictions.length === 0) {
    return rows;
  }
  const byKey = new Map();
  for (const item of predictions) {
    if (item.dorm_cluster !== dorm) continue;
    const key = `${item.forecast_date}|${item.session}`;
    byKey.set(key, (byKey.get(key) ?? 0) + Number(item.predicted_portions ?? 0));
  }
  return rows.map((row) => ({
    forecast_date: row.forecast_date,
    morning: byKey.has(`${row.forecast_date}|morning`) ? byKey.get(`${row.forecast_date}|morning`) : null,
    afternoon: byKey.has(`${row.forecast_date}|afternoon`) ? byKey.get(`${row.forecast_date}|afternoon`) : null,
  }));
}

export function summarizeForecastByDorm(predictions = []) {
  const totals = new Map(CANONICAL_DORMS.map((dorm) => [dorm, { dorm, morning: 0, afternoon: 0, total: 0 }]));
  for (const item of predictions) {
    const entry = totals.get(item.dorm_cluster);
    if (!entry) continue;
    const count = Number(item.predicted_portions ?? 0);
    if (item.session === 'morning') entry.morning += count;
    else if (item.session === 'afternoon') entry.afternoon += count;
    entry.total += count;
  }
  return [...totals.values()];
}

export function summarizeForecastRows(rows = []) {
  let activeDays = 0;
  let closedDays = 0;
  let totalMorning = 0;
  let totalAfternoon = 0;
  let totalPortions = 0;
  let maxMorning = null;
  let maxAfternoon = null;
  let busiestDay = null;
  let lightestDay = null;
  let hasAnyPrediction = false;

  const daily = rows.map((row) => {
    const hasMorning = row.morning != null;
    const hasAfternoon = row.afternoon != null;
    if (hasMorning || hasAfternoon) hasAnyPrediction = true;
    const morning = hasMorning ? Number(row.morning) : null;
    const afternoon = hasAfternoon ? Number(row.afternoon) : null;
    const total = hasMorning || hasAfternoon ? (morning ?? 0) + (afternoon ?? 0) : null;
    const isClosedOrZero = morning === 0 && afternoon === 0;

    if (morning != null) totalMorning += morning;
    if (afternoon != null) totalAfternoon += afternoon;

    if (isClosedOrZero) {
      closedDays += 1;
    } else if (total != null && total > 0) {
      activeDays += 1;
      totalPortions += total;
      const point = { date: row.forecast_date, total, morning, afternoon };
      if (!busiestDay || total > busiestDay.total) busiestDay = point;
      if (!lightestDay || total < lightestDay.total) lightestDay = point;
    }

    if (morning != null && morning > 0 && (!maxMorning || morning > maxMorning.value)) {
      maxMorning = { value: morning, date: row.forecast_date };
    }
    if (afternoon != null && afternoon > 0 && (!maxAfternoon || afternoon > maxAfternoon.value)) {
      maxAfternoon = { value: afternoon, date: row.forecast_date };
    }

    return {
      ...row,
      morning,
      afternoon,
      total,
      isClosedOrZero,
    };
  });

  return {
    daily,
    activeDays,
    closedDays,
    totalMorning,
    totalAfternoon,
    totalPortions,
    avgDailyTotal: activeDays > 0 ? Math.round(totalPortions / activeDays) : null,
    maxMorning,
    maxAfternoon,
    busiestDay,
    lightestDay: busiestDay && lightestDay && busiestDay.date !== lightestDay.date ? lightestDay : null,
    hasAnyPrediction,
  };
}

export function describeForecastBanner(edition, state, historyDays, nextAutomaticAt) {
  if (!edition) return null;
  const clampedDays = historyDays == null
    ? null
    : Math.max(0, Math.min(MIN_OPERATIONAL_DAYS, Number(historyDays)));
  const progress = edition.source === 'synthetic' && clampedDays != null
    ? {
        current: clampedDays,
        target: MIN_OPERATIONAL_DAYS,
        percent: Math.round((clampedDays / MIN_OPERATIONAL_DAYS) * 100),
      }
    : null;

  if (edition.source === 'synthetic' && edition.source_reason === 'operational_history_incomplete') {
    return {
      tone: 'amber',
      title: 'Sementara memakai data contoh (simulasi)',
      body: 'Ada catatan harian dapur yang belum lengkap. Jangan gunakan angka contoh ini untuk belanja riil; gunakan tab Manifes sampai catatan dapur kembali lengkap.',
      progress,
    };
  }

  if (edition.source === 'synthetic') {
    const staleNote = state === 'stale'
      ? `Periode contoh ini sudah lewat (${formatDateRange(edition.cycle_start, edition.cycle_end)}); pembaruan otomatis berikutnya ${formatWibDateTime(nextAutomaticAt)}. `
      : '';
    const historyNote = clampedDays != null
      ? `Catatan asli dapur baru terkumpul ${formatInt(clampedDays)} dari ${MIN_OPERATIONAL_DAYS} hari. Jangan gunakan angka contoh ini untuk belanja riil — pakai tab Manifes sampai data asli cukup.`
      : 'Jangan gunakan angka contoh ini untuk belanja riil — pakai tab Manifes sampai catatan asli dapur cukup.';
    return {
      tone: 'amber',
      title: 'Masih memakai data contoh (simulasi)',
      body: `${staleNote}${historyNote}`,
      progress,
    };
  }

  return {
    tone: 'teal',
    title: state === 'stale'
      ? 'Perkiraan dari data asli (periode sudah lewat)'
      : 'Perkiraan dari data asli dapur',
    body: state === 'stale'
      ? `Pembaruan otomatis untuk periode berikutnya dijadwalkan pada ${formatWibDateTime(nextAutomaticAt)}.`
      : 'Dihitung dari catatan pengiriman aktual dapur Namirims. Gunakan total periode untuk belanja bahan baku dan ikuti tab Manifes untuk jumlah masak hari ini.',
    progress: null,
  };
}

export function describeAccuracy(metrics) {
  const total = metrics?.total;
  if (!total || total.mae == null) return null;
  const maeText = formatDecimal(total.mae, 1);
  if (total.mape_percent != null) {
    return `Rata-rata perkiraan meleset sekitar ±${maeText} porsi per sesi (sekitar ${formatDecimal(total.mape_percent, 1)}%). Siapkan cadangan bahan secukupnya.`;
  }
  return `Rata-rata perkiraan meleset sekitar ±${maeText} porsi per sesi. Siapkan cadangan bahan secukupnya.`;
}

export function describeJobStatus(job, nextAutomaticAt) {
  const nextLabel = formatWibDateTime(nextAutomaticAt);
  if (!job) {
    return `Diperbarui otomatis setiap 2 minggu, berikutnya ${nextLabel}.`;
  }
  if (job.status === 'QUEUED' || job.status === 'RUNNING') {
    return 'Sedang menghitung perkiraan baru… halaman akan ikut terbarui otomatis.';
  }
  if (job.status === 'RETRY_WAIT') {
    return `Menunggu data dapur lengkap; sistem akan mencoba lagi otomatis pada ${formatWibDateTime(job.next_attempt_at)}.`;
  }
  if (job.status === 'SUCCEEDED') {
    return `Pembaruan terakhir selesai. Jadwal otomatis berikutnya: ${nextLabel}.`;
  }
  return `Pembaruan terakhir belum berhasil. Anda bisa mencoba lagi nanti atau menunggu jadwal ${nextLabel}.`;
}

export function describeSkipSummary(data) {
  if (!data) return null;
  const scheduled = Number(data.totals?.scheduled_count ?? 0);
  const skipped = Number(data.totals?.skipped_count ?? 0);
  const hasAnySkip = skipped > 0;
  const completeDays = Number(data.coverage?.complete_days ?? 0);
  const trend = Array.isArray(data.trend) ? data.trend : [];
  const activeScheduledDays = trend.filter((row) => row.complete && Number(row.scheduled_count ?? 0) > 0).length;
  const avgSkippedPerActiveDay = activeScheduledDays > 0 ? skipped / activeScheduledDays : null;
  const effective = data.effective_period ?? {};
  const requested = data.requested_period ?? {};

  const periodText = effective.from && effective.to
    ? `Data ${formatDateRange(effective.from, effective.to)}, ${formatInt(completeDays)} hari tercatat lengkap`
    : `${formatInt(completeDays)} hari tercatat lengkap`;

  const truncatedPeriodNote = data.source === 'operational'
    && effective.from
    && requested.from
    && effective.from > requested.from
    ? `Menampilkan data sejak ${formatFullDate(effective.from)} (awal pencatatan dapur aktif).`
    : null;

  let plainRateSentence;
  if (scheduled === 0) {
    plainRateSentence = 'Belum ada jadwal makan pada periode dan filter yang dipilih.';
  } else if (skipped === 0) {
    plainRateSentence = `Dari ${formatInt(scheduled)} porsi terjadwal, belum ada pelanggan yang skip — seluruh porsi tetap dimasak.`;
  } else {
    const pct = (skipped / scheduled) * 100;
    const per100 = pct < 1 ? formatDecimal(pct, 1) : String(Math.round(pct));
    const dailyImpact = avgSkippedPerActiveDay != null
      ? ` atau rata-rata sekitar ${formatDecimal(avgSkippedPerActiveDay, 1)} porsi per hari aktif`
      : '';
    plainRateSentence = `Dari ${formatInt(scheduled)} porsi terjadwal, ${formatInt(skipped)} porsi dibatalkan (sekitar ${per100} dari setiap 100 porsi${dailyImpact}).`;
  }

  const breakdown = Array.isArray(data.breakdown) ? data.breakdown : [];
  const withSkips = breakdown.filter((row) => row.scheduled_count > 0 && row.skipped_count > 0);
  let advice = null;

  if (!data.recommendation_eligible) {
    advice = {
      tone: 'neutral',
      text: 'Saran pola akan muncul otomatis setelah terkumpul minimal 7 hari catatan lengkap pada sedikitnya 2 kelompok lokasi/waktu.',
    };
  } else if (withSkips.length === 0) {
    advice = {
      tone: 'teal',
      text: 'Belum ada pelanggan yang skip pada periode terpilih — seluruh jadwal berjalan penuh.',
    };
  } else {
    const maxRate = Math.max(...withSkips.map((row) => row.skip_rate));
    const topRows = withSkips.filter((row) => row.skip_rate === maxRate);
    const itemsText = topRows
      .map(
        (row) =>
          `${row.dorm_cluster} – ${sessionShortLabel(row.session)} (${formatInt(row.skipped_count)} dari ${formatInt(row.scheduled_count)} porsi, ${formatPercent(row.skip_rate)})`,
      )
      .join(', ');

    const sessions = new Set(topRows.map((row) => row.session));
    const dailySavedText = avgSkippedPerActiveDay != null
      ? ` sekitar ${formatDecimal(avgSkippedPerActiveDay, 1)} porsi/hari`
      : '';
    let cutoffTip = `Tunggu batas skip lewat (Pagi 00.00 WIB H-1, Sore 12.00 WIB) sebelum memasak porsi akhir agar tidak kelebihan${dailySavedText}.`;
    if (sessions.size === 1 && sessions.has('morning')) {
      cutoffTip = `Tunggu batas skip Makan Pagi pukul 00.00 WIB (H-1) sebelum menentukan porsi akhir agar tidak kelebihan${dailySavedText}.`;
    } else if (sessions.size === 1 && sessions.has('afternoon')) {
      cutoffTip = `Tunggu batas skip Makan Sore pukul 12.00 WIB sebelum memasak porsi akhir agar tidak kelebihan${dailySavedText}.`;
    }

    const prefix = data.source === 'synthetic' ? 'Gambaran data contoh: ' : '';
    const lead = topRows.length > 1 ? 'paling sering skip (setara) di ' : 'paling sering skip di ';
    const leadText = prefix ? `${prefix}${lead}` : `${lead[0].toUpperCase()}${lead.slice(1)}`;
    advice = {
      tone: 'blue',
      text: `${leadText}${itemsText}. ${cutoffTip}`,
    };
  }

  return {
    scheduled,
    skipped,
    hasAnySkip,
    activeScheduledDays,
    avgSkippedPerActiveDay,
    periodText,
    truncatedPeriodNote,
    plainRateSentence,
    advice,
  };
}

function nextIsoDate(isoDate) {
  const parsed = parseUtcDate(isoDate);
  if (!parsed) return null;
  parsed.setUTCDate(parsed.getUTCDate() + 1);
  return parsed.toISOString().slice(0, 10);
}

export function buildHomeAnalyticsSummary({ forecast = null, job = null, skips = null, todayIso = null } = {}) {
  if (!forecast && !job && !skips) return null;

  const edition = forecast?.edition ?? null;
  const rows = Array.isArray(forecast?.rows) ? forecast.rows : [];
  const forecastSummary = summarizeForecastRows(rows);
  const skipSummary = describeSkipSummary(skips);

  const hasSkipData = Boolean(skips && Number(skips.coverage?.complete_days ?? 0) > 0);
  const skipHighlight = hasSkipData
    ? {
        isOperational: skips.source === 'operational',
        label: skips.source === 'operational' ? 'Skip asli dapur' : 'Contoh skip (simulasi)',
        period: formatDateRange(skips.effective_period?.from, skips.effective_period?.to),
        rateText: formatPercent(skips.totals?.skip_rate),
        detail: `${formatInt(skips.totals?.skipped_count)} dari ${formatInt(skips.totals?.scheduled_count)} porsi`,
      }
    : null;

  if (!edition || edition.source !== 'operational') {
    const rawDays = job?.operational_history_days;
    const clampedDays = rawDays == null
      ? null
      : Math.max(0, Math.min(MIN_OPERATIONAL_DAYS, Number(rawDays)));
    const progress = clampedDays != null
      ? {
          current: clampedDays,
          target: MIN_OPERATIONAL_DAYS,
          percent: Math.round((clampedDays / MIN_OPERATIONAL_DAYS) * 100),
        }
      : null;

    const forecastSnippet = edition && forecastSummary.hasAnyPrediction
      ? `Contoh ${formatDateRange(edition.cycle_start, edition.cycle_end)}: rata-rata ${formatInt(forecastSummary.avgDailyTotal)} porsi/hari (total ${formatInt(forecastSummary.totalPortions)} porsi).`
      : null;

    return {
      mode: 'collecting',
      skipHighlight,
      progress,
      forecastSnippet,
      safetyNote: 'Sementara masih memakai data contoh, belanja riil tetap ikuti tab Manifes sampai catatan dapur asli mencapai 84 hari.',
      nextAutomaticText: job?.next_automatic_at ? formatWibDateTime(job.next_automatic_at) : null,
    };
  }

  const tomorrowIso = nextIsoDate(todayIso);
  let targetRow = tomorrowIso
    ? forecastSummary.daily.find((row) => row.forecast_date === tomorrowIso && row.total != null)
    : null;
  if (!targetRow && forecast?.state !== 'stale' && todayIso) {
    targetRow = forecastSummary.daily.find(
      (row) => row.forecast_date >= todayIso && row.total != null && row.total > 0,
    ) ?? null;
  }

  const tomorrow = targetRow
    ? {
        dateLabel: formatDayWithWeekday(targetRow.forecast_date),
        isExactTomorrow: targetRow.forecast_date === tomorrowIso,
        total: targetRow.total,
        morning: targetRow.morning,
        afternoon: targetRow.afternoon,
        isClosedOrZero: targetRow.isClosedOrZero,
      }
    : null;

  const periodSummary = {
    rangeText: formatDateRange(edition.cycle_start, edition.cycle_end),
    totalPortions: forecastSummary.totalPortions,
    busiestDay: forecastSummary.busiestDay
      ? `${formatDayWithWeekday(forecastSummary.busiestDay.date)} (${formatInt(forecastSummary.busiestDay.total)} porsi)`
      : null,
  };

  const dailyBars = forecastSummary.daily.slice(0, 14).map((row) => {
    const weekdayFull = formatDayWithWeekday(row.forecast_date);
    return {
      date: row.forecast_date,
      dayLabel: weekdayFull.split(',')[0] || row.forecast_date.slice(5),
      dateLabel: weekdayFull,
      morning: row.morning == null ? 0 : Number(row.morning),
      afternoon: row.afternoon == null ? 0 : Number(row.afternoon),
      total: row.total == null ? 0 : Number(row.total),
      isPeak: Boolean(forecastSummary.busiestDay && row.forecast_date === forecastSummary.busiestDay.date),
      isClosed: row.isClosedOrZero,
    };
  });

  const skipHotspots = skips?.recommendation_eligible && Array.isArray(skips?.breakdown)
    ? skips.breakdown
        .filter((r) => Number(r.scheduled_count) > 0 && Number(r.skipped_count) > 0)
        .sort((a, b) => Number(b.skip_rate) - Number(a.skip_rate))
        .slice(0, 3)
        .map((r) => ({
          label: `${r.dorm_cluster} · ${sessionShortLabel(r.session)}`,
          rate: Math.max(0, Math.min(1, Number(r.skip_rate))),
          rateText: formatPercent(r.skip_rate),
          detail: `${formatInt(r.skipped_count)}/${formatInt(r.scheduled_count)} porsi`,
          cutoff: r.session === 'morning' ? '00.00 WIB (H-1)' : '12.00 WIB',
        }))
    : [];

  return {
    mode: 'operational',
    state: forecast?.state ?? 'ready',
    tomorrow,
    staleNote: !tomorrow && job?.next_automatic_at
      ? `Periode perkiraan ini sudah lewat. Pembaruan berikutnya: ${formatWibDateTime(job.next_automatic_at)}.`
      : null,
    periodSummary,
    dailyBars,
    skipHighlight,
    skipHotspots,
    skipWarning: skipSummary?.advice ?? null,
  };
}
