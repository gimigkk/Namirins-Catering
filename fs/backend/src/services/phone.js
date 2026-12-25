export function normalizePhone(phone) {
  return typeof phone === 'string' ? phone.replace(/\D/g, '').replace(/^0/, '62') : '';
}

/** The rule of login and registration. Any other number would create an account nobody can enter. */
export const canLogIn = (phone) => /^62[0-9]{8,13}$/.test(phone);
