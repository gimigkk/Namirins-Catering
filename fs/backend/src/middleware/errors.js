export function errorHandler(error, _req, res, next) {
  if (res.headersSent) return next(error);
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Terjadi kesalahan pada server.';
  if (error.type === 'entity.parse.failed') {
    status = 400; code = 'INVALID_JSON'; message = 'Format JSON tidak valid.';
  } else if (error.type === 'entity.too.large') {
    status = 413; code = 'PAYLOAD_TOO_LARGE'; message = 'Ukuran permintaan terlalu besar.';
  } else if (error.type === 'encoding.unsupported' || error.type === 'charset.unsupported') {
    status = 415; code = 'UNSUPPORTED_ENCODING'; message = 'Encoding permintaan tidak didukung.';
  }
  res.status(status).json({ error: { code, message, details: {} } });
}
