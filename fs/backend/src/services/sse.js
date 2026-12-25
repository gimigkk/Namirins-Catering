const KEEPALIVE_MS = 25000;

export function createSseHub() {
  const clients = new Set();
  let closed = false;

  function remove(client) {
    if (!clients.delete(client)) return;
    globalThis.clearInterval(client.keepalive);
  }

  function handler(req, res) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    // A request that was still signing in when shutdown began must not keep the server open.
    if (closed) {
      res.end();
      return;
    }
    res.write(': connected\n\n');

    const client = { res, keepalive: null };
    client.keepalive = globalThis.setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        remove(client);
        return;
      }
      try {
        res.write(': keepalive\n\n');
      } catch {
        remove(client);
      }
    }, KEEPALIVE_MS);
    client.keepalive.unref?.();
    clients.add(client);

    const cleanup = () => remove(client);
    req.on?.('close', cleanup);
    res.on?.('close', cleanup);
    res.on?.('error', cleanup);
  }

  function publish(type, data) {
    const frame = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of [...clients]) {
      if (client.res.writableEnded || client.res.destroyed) {
        remove(client);
        continue;
      }
      try {
        client.res.write(frame);
      } catch {
        remove(client);
      }
    }
  }

  function clientCount() {
    return clients.size;
  }

  function close() {
    closed = true;
    for (const client of [...clients]) {
      remove(client);
      if (!client.res.writableEnded && !client.res.destroyed) client.res.end();
    }
  }

  return { handler, publish, clientCount, close };
}
