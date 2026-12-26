const DEFAULT_TIMEOUT_MS = 5000;
// A send runs under the chat lock, and others waiting for that lock give up after 5 s (db/pool.js).
// ae-api ends its own work sooner (ae/app/waha.py), so a slow send is not repeated while it still runs.
const SEND_TIMEOUT_MS = 4500;

function aeUnavailable() {
  return Object.assign(new Error('Layanan AE tidak tersedia.'), {
    status: 503,
    code: 'AE_UNAVAILABLE',
    details: {},
  });
}

export function createAeClient({ baseUrl, internalApiKey, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const root = String(baseUrl || '').replace(/\/+$/, '');
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS;

  async function request(path, { method = 'GET', body, limit = timeout } = {}) {
    let timer;
    let response;
    try {
      const headers = {
        'X-Internal-Api-Key': internalApiKey,
        Accept: 'application/json',
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      response = await Promise.race([
        fetch(`${root}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: globalThis.AbortSignal.timeout(limit),
        }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('AE request timed out')), limit);
        }),
      ]);
    } catch {
      throw aeUnavailable();
    } finally {
      clearTimeout(timer);
    }
    if (!response || response.ok === false) throw aeUnavailable();
    try {
      return await response.json();
    } catch {
      throw aeUnavailable();
    }
  }

  return {
    previewFaq: (body) => request('/internal/faq-preview', { method: 'POST', body, limit: 35000 }),
    sendWaMessage: ({ chatId, text, sendSeen = true }) =>
      request('/internal/wa/send', {
        method: 'POST',
        body: { chat_id: chatId, text, send_seen: sendSeen },
        limit: Math.min(timeout, SEND_TIMEOUT_MS),
      }),
    requestPairCode: (phoneNumber) =>
      request('/internal/wa/pair-code', {
        method: 'POST',
        body: { phone_number: phoneNumber },
      }),
    getQr: () => request('/internal/wa/qr'),
    getStatus: () => request('/internal/wa/status'),
    logout: () => request('/internal/wa/logout', { method: 'POST' }),
    health: () => request('/health'),
  };
}
