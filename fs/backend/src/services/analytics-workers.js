import { reconcileAnalytics, refreshNextSnapshot } from './analytics-snapshots.js';
import { evaluateDueForecasts, runDs, runNextForecast, scheduleForecast } from './analytics-forecast.js';
import { todayWib } from './wib.js';

export function startAnalyticsWorkers(db, logger = console, run = runDs) {
  let stopped = false;
  let observedSchedule = null;
  // A model run may take two minutes. Shutdown ends it and the job is retried after the restart.
  const shutdown = new globalThis.AbortController();
  const worker = (command, payload) => run(command, payload, { signal: shutdown.signal });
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
    const now = new Date();
    const today = todayWib(now);
    if (observedSchedule?.day !== today) {
      observedSchedule = await reconcileAnalytics(db, now, observedSchedule);
    }
    for (let i = 0; i < 24; i++) if (!await refreshNextSnapshot(db)) break;
  });
  const stopForecasts = loop(async () => {
    await scheduleForecast(db);
    if (!stopped) await runNextForecast(db, { worker, signal: shutdown.signal });
    if (!stopped) await evaluateDueForecasts(db, worker);
  });
  return { async stop() { stopped = true; shutdown.abort(); await Promise.all([stopSnapshots(),stopForecasts()]); } };
}
