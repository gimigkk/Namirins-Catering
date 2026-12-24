export function normalizePhone(phone) {
  return typeof phone === 'string' ? phone.replace(/\D/g, '').replace(/^0/, '62') : '';
}
