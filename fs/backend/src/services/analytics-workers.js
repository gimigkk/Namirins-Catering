import { reconcileAnalytics, refreshNextSnapshot } from './analytics-snapshots.js';
import { evaluateDueForecasts, runNextForecast, scheduleForecast } from './analytics-forecast.js';
import { todayWib } from './wib.js';

export function startAnalyticsWorkers(db, logger = console) {
  let stopped = false;
  let reconciledDay = null;
  function loop(work) {
    let timer;
    let active = Promise.resolve();
    const tick = () => {
      if (stopped) return;
      active = Promise.resolve().then(work).catch(() => logger.error('Analytics worker cycle failed.')).finally(() => {
        if (!stopped) { timer = setTimeout(tick, 15000); timer.unref?.(); }
      });
    };
    tick();
    return async () => { clearTimeout(timer); await active; };
  }
  const stopSnapshots = loop(async () => {
    const today = todayWib();
    if (reconciledDay !== today) { await reconcileAnalytics(db); reconciledDay = today; }
    for (let i = 0; i < 24; i++) if (!await refreshNextSnapshot(db)) break;
  });
  const stopForecasts = loop(async () => {
    await scheduleForecast(db);
    await runNextForecast(db);
    await evaluateDueForecasts(db);
  });
  return { async stop() { stopped = true; await Promise.all([stopSnapshots(),stopForecasts()]); } };
}
