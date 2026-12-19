import { expirePastScheduled } from './deliveries.js';
import { todayWib } from './wib.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function msUntilNextMidnightWib(now = new Date()) {
  return DAY_MS - ((((now.getTime() + WIB_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS);
}

export function startMidnightCron({
  db,
  logger,
  expire = expirePastScheduled,
  today = todayWib,
}) {
  let timer = null;
  let stopped = false;

  async function run() {
    try {
      await expire(db, today());
    } catch (error) {
      if (logger?.error) logger.error('Midnight manifest cron failed.', error);
      else console.error('Midnight manifest cron failed.', error);
    }
  }

  function schedule() {
    if (stopped) return;
    timer = setTimeout(async () => {
      timer = null;
      await run();
      schedule();
    }, msUntilNextMidnightWib());
    if (typeof timer.unref === 'function') timer.unref();
  }

  schedule();

  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
