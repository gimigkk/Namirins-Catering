export function normalizePhone(phone) {
  return phone.replace(/\D/g, '').replace(/^0/, '62');
}
