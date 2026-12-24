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
      refused.push(server); // stays open until the end, so the next attempt gets another port
    }
  } finally {
    for (const server of refused) server.close();
  }
}
