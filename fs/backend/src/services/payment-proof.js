import { randomBytes } from 'node:crypto';
import { todayWib } from './wib.js';

export const MAX_PROOF_BYTES = 3 * 1024 * 1024; // 3 MB
export const MAX_PENDING_SUBSCRIPTIONS = 3;
export const ALLOWED_PROOF_MIMES = ['image/jpeg', 'image/png', 'image/webp'];

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const DEFAULT_PAYMENT_INFO = Object.freeze({
  merchant_name: 'Namirims',
  nmid: 'ID1025382308589',
  qris_image_url: '/qris-namirims.jpg',
  is_placeholder: false,
  instructions: 'Scan QRIS resmi Namirims (A01) lalu bayar sesuai nominal tagihan.',
});

export function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
    && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function generateReferenceCode(now = new Date()) {
  const datePart = todayWib(now).replaceAll('-', '');
  const bytes = randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  }
  return `NMR-${datePart}-${suffix}`;
}

function safeQrisUrl(raw) {
  if (typeof raw !== 'string') return DEFAULT_PAYMENT_INFO.qris_image_url;
  const trimmed = raw.trim();
  if (/^\/[A-Za-z0-9._/-]+$/.test(trimmed) && !trimmed.startsWith('//')) return trimmed;
  if (/^https:\/\//.test(trimmed)) return trimmed;
  return DEFAULT_PAYMENT_INFO.qris_image_url;
}

export async function loadPaymentInfo(db, config = null) {
  let stored = null;
  try {
    const { rows } = await db.query("SELECT value FROM app_config WHERE key = 'payment_info'");
    if (rows[0]?.value && typeof rows[0].value === 'object' && !Array.isArray(rows[0].value)) {
      stored = rows[0].value;
    }
  } catch {
    stored = null;
  }
  const waRaw = stored?.whatsapp_phone ?? config?.waBusinessPhone ?? null;
  const waPhone = typeof waRaw === 'string' && /^62\d{8,13}$/.test(waRaw.trim()) ? waRaw.trim() : null;
  return {
    merchant_name: typeof stored?.merchant_name === 'string' && stored.merchant_name.trim()
      ? stored.merchant_name.trim().slice(0, 120)
      : DEFAULT_PAYMENT_INFO.merchant_name,
    nmid: typeof stored?.nmid === 'string' && stored.nmid.trim()
      ? stored.nmid.trim().slice(0, 64)
      : DEFAULT_PAYMENT_INFO.nmid,
    qris_image_url: stored?.qris_image_url ? safeQrisUrl(stored.qris_image_url) : DEFAULT_PAYMENT_INFO.qris_image_url,
    is_placeholder: typeof stored?.is_placeholder === 'boolean'
      ? stored.is_placeholder
      : DEFAULT_PAYMENT_INFO.is_placeholder,
    instructions: typeof stored?.instructions === 'string' && stored.instructions.trim()
      ? stored.instructions.trim().slice(0, 300)
      : DEFAULT_PAYMENT_INFO.instructions,
    whatsapp_phone: waPhone,
  };
}
