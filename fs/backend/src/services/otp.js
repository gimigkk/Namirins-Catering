import { randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';

function rateLimited() {
  return Object.assign(new Error('Terlalu banyak permintaan. Coba lagi nanti.'), { status: 429, code: 'RATE_LIMITED' });
}

export function createIpLimiter({ max = 10, windowMs = 15 * 60 * 1000, keyFn = req => req.ip } = {}) {
  const requests = new Map();
  let nextCleanup = 0;
  return (req, _res, next) => {
    const now = Date.now();
    const cutoff = now - windowMs;
    if (now >= nextCleanup || requests.size > 5000) {
      for (const [key, times] of requests) {
        if (times.at(-1) <= cutoff) requests.delete(key);
      }
      nextCleanup = now + windowMs;
    }
    const key = keyFn(req);
    const times = (requests.get(key) ?? []).filter(time => time > cutoff);
    if (times.length >= max) throw rateLimited();
    requests.set(key, [...times, now]);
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

async function deliverCode(ae, phone, text) {
  let timer;
  try {
    const receipt = await Promise.race([
      ae.sendWaMessage({ chatId: phone + '@c.us', text }),
      new Promise((_, reject) => { timer = setTimeout(reject, 5000); }),
    ]);
    if (receipt?.dry_run) throw new Error('WhatsApp dry run');
  } finally {
    clearTimeout(timer);
  }
}

export async function requestOtp({ db, config, ae }, { phone, purpose, linkHash }) {
  const code = bypass(config) ? '000000' : String(randomInt(1, 1000000)).padStart(6, '0');
  const send = await withPhoneLock(db, phone, async client => {
    const recent = await client.query(
      "SELECT 1 FROM phone_otps WHERE phone = $1 AND code_hash IS NOT NULL AND created_at > NOW() - INTERVAL '60 seconds' LIMIT 1",
      [phone],
    );
    if (recent.rows.length) throw rateLimited();
    // Record unknown resets too so repeat requests cannot reveal account existence.
    const known = purpose !== 'RESET_PASSWORD' ||
      (await client.query('SELECT id FROM users WHERE phone = $1', [phone])).rows.length > 0;
    const hash = await bcrypt.hash(known ? code : String(randomInt(1000000, 10000000)), 10);
    if (purpose === 'GOOGLE_LINK') {
      // The browser may retry delivery, but cannot switch numbers once bound.
      const issued = await client.query(
        `UPDATE phone_otps SET phone = $1, code_hash = $2, created_at = clock_timestamp(),
            expires_at = clock_timestamp() + INTERVAL '5 minutes', attempts = 0
          WHERE link_hash = $3 AND consumed_at IS NULL AND (phone IS NULL OR phone = $1)
            AND (code_hash IS NOT NULL OR expires_at > clock_timestamp())`,
        [phone, hash, linkHash],
      );
      if (!issued.rowCount) throw Object.assign(new Error('Mulai kembali penautan WhatsApp.'), {
        status: 409, code: 'GOOGLE_LINK_CONFLICT',
      });
      return !bypass(config);
    }
    await client.query(
      `INSERT INTO phone_otps (phone, purpose, code_hash, expires_at, attempts)
       VALUES ($1, $2, $3, NOW() + INTERVAL '5 minutes', 0)`,
      [phone, purpose, hash],
    );
    return known && !bypass(config);
  });
  if (!send) return;
  const delivery = deliverCode(ae, phone, purpose === 'GOOGLE_LINK'
    ? `Kode penautan Google Namirims: ${code}. Berlaku 5 menit. Jangan bagikan kode ini. Abaikan jika Anda tidak meminta penautan.`
    : `Kode OTP Namirims: ${code}. Berlaku 5 menit. Jangan bagikan kode ini.`);
  if (purpose === 'RESET_PASSWORD') {
    // Waiting for the send, or reporting its failure, would reveal that the account exists.
    delivery.catch(() => {});
    return;
  }
  try {
    await delivery;
  } catch {
    if (purpose === 'GOOGLE_LINK') {
      // Keep the cooldown even on failure, and never show a failed delivery as sent.
      await db.query('UPDATE phone_otps SET expires_at = NOW() WHERE link_hash = $1', [linkHash]);
    }
    throw Object.assign(new Error('Gagal mengirim OTP.'), { status: 503, code: 'AE_UNAVAILABLE' });
  }
}

export async function withVerifiedOtp({ db, config }, { phone, otp_code, linkHash }, purpose, mutate) {
  const result = await withPhoneLock(db, phone, async client => {
    // Always inspect the newest row, even when consumed, to prevent reviving older codes.
    const { rows: [otp] } = await client.query(
      `SELECT id, code_hash, attempts, consumed_at, link_hash, expires_at <= clock_timestamp() AS expired
       FROM phone_otps WHERE phone = $1 AND purpose = $2 AND code_hash IS NOT NULL
       ORDER BY created_at DESC, id DESC LIMIT 1 FOR UPDATE`,
      [phone, purpose],
    );
    if (!otp || otp.consumed_at || otp.expired || otp.attempts >= 5) return null;
    if (purpose === 'GOOGLE_LINK' && otp.link_hash !== linkHash) return null;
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
