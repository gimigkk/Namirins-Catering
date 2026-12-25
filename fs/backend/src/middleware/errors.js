// NUL characters, out-of-range numbers and impossible dates.
const INPUT_SQLSTATES = new Set(['22021', '22P05', '22003', '22007', '22008']);

// PostgreSQL adds this context only when a value we bound is unreadable. Overflows in our own SQL lack it and stay 500.
// 22P02 is also what an id we forgot to validate raises, so it counts only for text inside JSON, such as half an emoji.
const isUnreadableInput = (error) => (INPUT_SQLSTATES.has(error?.code) || (error?.code === '22P02' && /^JSON data/.test(error.where ?? '')))
  && /portal parameter \$\d+/.test(error.where ?? '');

export function errorHandler(error, _req, res, next) {
  if (res.headersSent) return next(error);
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Terjadi kesalahan pada server.';
  let details = {};
  if (error?.type === 'entity.parse.failed') {
    status = 400; code = 'INVALID_JSON'; message = 'Format JSON tidak valid.';
  } else if (error?.type === 'entity.too.large') {
    status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Ukuran permintaan terlalu besar.';
  } else if (error?.type === 'encoding.unsupported' || error?.type === 'charset.unsupported') {
    status = 415; code = 'UNSUPPORTED_ENCODING'; message = 'Encoding permintaan tidak didukung.';
  } else if (isUnreadableInput(error)) {
    status = 400; code = 'INVALID_INPUT'; message = 'Data tidak valid.';
  } else if (
    // Express and body-parser: malformed URL encoding, aborted or truncated bodies.
    error?.status >= 400 && error.status < 500 && (error.type || typeof error.code !== 'string')
  ) {
    status = error.status; code = 'INVALID_REQUEST'; message = 'Permintaan tidak valid.';
  } else if (
    Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
    && typeof error.code === 'string' && error.code
  ) {
    status = error.status;
    code = error.code;
    if (typeof error.message === 'string' && error.message) message = error.message;
    if (error.details && typeof error.details === 'object' && !Array.isArray(error.details)) details = error.details;
  }
  res.status(status).json({ error: { code, message, details } });
}
