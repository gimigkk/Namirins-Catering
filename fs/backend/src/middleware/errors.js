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
