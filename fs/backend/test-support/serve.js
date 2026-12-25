import { once } from 'node:events';

/**
 * Listen on a free local port that fetch accepts. Windows hands out ports from 1024 up, and fetch refuses
 * some of them (6000, 6666, 10080, ...) with "bad port", which made about one full run in eight fail there.
 */
export async function listenSafely(app) {
  const refused = [];
  try {
    for (;;) {
      const server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      if (server.address().port > 10080) return server;
      // Keep the port taken, so that the next attempt gets another one. A bare server has to let go of it first.
      if (server === app) await new Promise((resolve) => server.close(resolve));
      else refused.push(server);
    }
  } finally {
    for (const server of refused) server.close();
  }
}
