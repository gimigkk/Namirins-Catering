/**
 * Runs `load` one at a time. A call during a run is answered by one shared follow-up run, so fast triggers never
 * throw away a slow answer, and a caller that has just saved something always waits for data read after that.
 */
export function createRefresher(load) {
  let running = null;
  let followUp = null;

  function run() {
    running = (async () => {
      try {
        return await load();
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return function refresh() {
    if (!running) return run();
    followUp ??= running.catch(() => {}).then(() => {
      followUp = null;
      return running ?? run(); // someone else may have started one just now, which is also new enough
    });
    return followUp;
  };
}
