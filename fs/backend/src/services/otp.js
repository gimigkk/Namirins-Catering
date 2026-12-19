import { randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';

function rateLimited() {
  return Object.assign(new Error('Terlalu banyak permintaan OTP.'), { status: 429, code: 'RATE_LIMITED' });
}

export function createIpLimiter() {
  const requests = new Map();
  const windowMs = 15 * 60 * 1000;
  let nextCleanup = 0;
  return (req, _res, next) => {
    const now = Date.now();
    const cutoff = now - windowMs;
    if (now >= nextCleanup) {
      for (const [ip, times] of requests) {
        if (times.at(-1) <= cutoff) requests.delete(ip);
      }
      nextCleanup = now + windowMs;
    }
    const times = (requests.get(req.ip) ?? []).filter(time => time > cutoff);
    if (times.length >= 10) throw rateLimited();
    requests.set(req.ip, [...times, now]);
    next();
  };
}

// Serialize issuance and verification across purposes for each phone.
async function withPhoneLock(db, phone, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('otp:' || $1::text))", [phone]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function bypass(config) {
  return config.nodeEnv !== 'production' && config.devOtpBypass === true;
}

export async function requestOtp({ db, config, ae }, { phone, purpose }) {
  const code = bypass(config) ? '000000' : String(randomInt(1, 1000000)).padStart(6, '0');
  const send = await withPhoneLock(db, phone, async client => {
    const recent = await client.query(
      "SELECT 1 FROM phone_otps WHERE phone = $1 AND created_at > NOW() - INTERVAL '60 seconds' LIMIT 1",
      [phone],
    );
    if (recent.rows.length) throw rateLimited();
    // Record unknown resets too so repeat requests cannot reveal account existence.
    const known = purpose === 'REGISTER' ||
      (await client.query('SELECT id FROM users WHERE phone = $1', [phone])).rows.length > 0;
    const hash = await bcrypt.hash(known ? code : String(randomInt(1000000, 10000000)), 10);
    await client.query(
      `INSERT INTO phone_otps (phone, purpose, code_hash, expires_at, attempts)
       VALUES ($1, $2, $3, NOW() + INTERVAL '5 minutes', 0)`,
      [phone, purpose, hash],
    );
    return known && !bypass(config);
  });
  if (!send) return;
  let timer;
  try {
    await Promise.race([
      ae.sendWaMessage({ chatId: phone + '@c.us', text: `Kode OTP Namirims: ${code}. Berlaku 5 menit. Jangan bagikan kode ini.` }),
      new Promise((_, reject) => { timer = setTimeout(reject, 5000); }),
    ]);
  } catch {
    if (purpose === 'RESET_PASSWORD') return;
    throw Object.assign(new Error('Gagal mengirim OTP.'), { status: 503, code: 'AE_UNAVAILABLE' });
  } finally {
    clearTimeout(timer);
  }
}

export async function withVerifiedOtp({ db, config }, { phone, otp_code }, purpose, mutate) {
  const result = await withPhoneLock(db, phone, async client => {
    // Always inspect the newest row, even when consumed, to prevent reviving older codes.
    const { rows: [otp] } = await client.query(
      `SELECT id, code_hash, attempts, consumed_at, expires_at <= clock_timestamp() AS expired
       FROM phone_otps WHERE phone = $1 AND purpose = $2 ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [phone, purpose],
    );
    if (!otp || otp.consumed_at || otp.expired || otp.attempts >= 5) return null;
    if ((otp_code === '000000' && !bypass(config)) || !await bcrypt.compare(otp_code, otp.code_hash)) {
      await client.query('UPDATE phone_otps SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
      return null; // Commit the failed attempt before reporting the error.
    }
    const consumed = await client.query(
      'UPDATE phone_otps SET consumed_at = clock_timestamp() WHERE id = $1 AND expires_at > clock_timestamp() RETURNING id',
      [otp.id],
    );
    if (!consumed.rows.length) return null;
    return mutate(client);
  });
  if (!result) {
    throw Object.assign(new Error('OTP tidak valid atau kedaluwarsa.'), { status: 400, code: 'INVALID_OTP' });
  }
  return result;
}
