import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import { publicUser } from '../middleware/auth.js';
import { createIpLimiter, requestOtp, withVerifiedOtp } from '../services/otp.js';
import { normalizePhone } from '../services/phone.js';
import { cookieOptions, setSession } from '../services/tokens.js';

const google = new OAuth2Client();
const lifetime = 15 * 60;
const token = () => randomBytes(24).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const failure = (status, code, message) => Object.assign(new Error(message), { status, code });
const expired = () => failure(401, 'GOOGLE_LINK_EXPIRED', 'Sesi berakhir. Masuk kembali dengan Google.');
const conflict = () => failure(409, 'GOOGLE_LINK_CONFLICT', 'Akun ini tidak dapat ditautkan. Hubungi admin Namirims.');

export function clearGoogleCookies(res, config) {
  res.clearCookie(config.cookieName + '_nonce', cookieOptions(config));
  res.clearCookie(config.cookieName + '_link', cookieOptions(config));
}

export async function receiveWhatsAppLink(db, { token, phone, wamid }) {
  try {
    await db.query(
      `UPDATE phone_otps SET phone = $1, link_wamid = $2
       WHERE link_hash = $3 AND phone IS NULL AND consumed_at IS NULL AND expires_at > clock_timestamp()`,
      [phone, wamid, digest(token)],
    );
  } catch (error) {
    if (error.code !== '23505' || error.constraint !== 'phone_otps_link_wamid_key') throw error;
  }
}

function status(row) {
  return { phone_hint: row.phone ? '••••' + row.phone.slice(-4) : null, otp_sent: row.otp_sent };
}

async function linkStudent(client, phone, profile) {
  // The phone OTP proves control of an existing student account. Preserve its profile and subscriptions.
  const { rows: [student] } = await client.query(
    `INSERT INTO users (phone, role, full_name, google_sub, phone_verified)
     VALUES ($1, 'STUDENT', $2, $3, TRUE)
     ON CONFLICT (phone) DO UPDATE SET google_sub = EXCLUDED.google_sub, phone_verified = TRUE, updated_at = NOW()
     WHERE users.is_active AND users.role = 'STUDENT' AND users.google_sub IS NULL
     RETURNING *`,
    [phone, profile.fullName, profile.googleId],
  );
  if (!student) throw conflict();
  return student;
}

export function createGoogleRouter(services, limitOtp) {
  const { db, config } = services;
  const clientId = config.googleClientId;
  const audience = 'namirims-google-link:' + clientId;
  const nonceCookie = config.cookieName + '_nonce';
  const linkCookie = config.cookieName + '_link';
  const options = { ...cookieOptions(config), maxAge: lifetime * 1000 };
  const router = express.Router();

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'POST' && (!req.is('application/json') || req.get('Sec-Fetch-Site') === 'cross-site')) {
      throw failure(403, 'INVALID_ORIGIN', 'Permintaan tidak diizinkan.');
    }
    next();
  });

  router.get('/config', (_req, res) => {
    // A copied Google credential contains its nonce, but never the browser's secret.
    const secret = clientId ? token() : null;
    if (secret) res.cookie(nonceCookie, secret, options);
    res.json({ client_id: clientId || null, nonce: secret ? digest(secret) : null });
  });

  function login(res, user) {
    clearGoogleCookies(res, config);
    setSession(res, config, user);
    res.json({ user: publicUser(user) });
  }

  router.post('/', createIpLimiter(), async (req, res) => {
    const secret = req.cookies?.[nonceCookie];
    const credential = req.body?.credential;
    if (!clientId || typeof secret !== 'string' || !/^[\w-]{32}$/.test(secret)
      || typeof credential !== 'string' || !credential || credential.length > 8192) throw expired();
    let payload;
    try {
      const ticket = await google.verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      throw failure(401, 'INVALID_GOOGLE_TOKEN', 'Akun Google tidak dapat diverifikasi. Silakan coba lagi.');
    }
    if (!payload?.sub || payload.nonce !== digest(secret) || !(payload.exp > Date.now() / 1000)) throw expired();
    const { rows: [user] } = await db.query('SELECT * FROM users WHERE google_sub = $1', [payload.sub]);
    if (user) {
      if (!user.is_active || user.role !== 'STUDENT' || !user.phone_verified) throw conflict();
      return login(res, user);
    }

    const pairing = token();
    const hash = digest(pairing);
    const fullName = payload.name?.trim().slice(0, 120) || 'Pelanggan Namirims';
    await db.query(
      `INSERT INTO phone_otps (purpose, link_hash, expires_at)
       VALUES ('GOOGLE_LINK', $1, NOW() + INTERVAL '15 minutes')`, [hash],
    );
    // Separate audience, no session subject and no Google credential in the browser cookie.
    const pending = jwt.sign({ hash, fullName, googleId: payload.sub }, config.jwtSecret, {
      algorithm: 'HS256', audience, expiresIn: lifetime,
    });
    res.clearCookie(nonceCookie, cookieOptions(config));
    res.cookie(linkCookie, pending, options);
    const wa_url = config.waBusinessPhone
      ? `https://wa.me/${config.waBusinessPhone}?text=NAMIRIMS-LINK%20${pairing}` : null;
    res.json({ full_name: fullName, wa_url });
  });

  router.use(async (req, res, next) => {
    if (!clientId) throw expired();
    try {
      res.locals.profile = jwt.verify(req.cookies?.[linkCookie], config.jwtSecret, {
        algorithms: ['HS256'], audience,
      });
    } catch {
      throw expired();
    }
    const { rows: [link] } = await db.query(
      `SELECT phone, code_hash IS NOT NULL AND expires_at > NOW() AS otp_sent FROM phone_otps
       WHERE link_hash = $1 AND consumed_at IS NULL AND (code_hash IS NOT NULL OR expires_at > NOW())`,
      [res.locals.profile.hash],
    );
    if (!link) throw expired();
    res.locals.link = link;
    next();
  });

  router.get('/status', (_req, res) => res.json(status(res.locals.link)));

  router.post('/otp', limitOtp, async (req, res) => {
    const { link, profile } = res.locals;
    const phone = req.body?.phone === undefined ? link.phone
      : typeof req.body.phone === 'string' && normalizePhone(req.body.phone);
    if (!phone || !/^62\d{8,13}$/.test(phone)) throw failure(400, 'INVALID_PHONE', 'Nomor WhatsApp tidak valid.');
    if (link.phone && link.phone !== phone) throw conflict();
    await requestOtp(services, { phone, purpose: 'GOOGLE_LINK', linkHash: profile.hash });
    res.json(status({ phone, otp_sent: true }));
  });

  router.post('/verify', async (req, res) => {
    const { link, profile } = res.locals;
    const otp_code = req.body?.otp_code;
    if (!link.otp_sent || typeof otp_code !== 'string' || !/^\d{6}$/.test(otp_code)) {
      throw failure(400, 'INVALID_OTP', 'Masukkan kode OTP enam digit.');
    }
    try {
      const user = await withVerifiedOtp(services, { phone: link.phone, otp_code, linkHash: profile.hash },
        'GOOGLE_LINK', client => linkStudent(client, link.phone, profile));
      login(res, user);
    } catch (error) {
      if (error.code === '23505') throw conflict();
      throw error;
    }
  });
  return router;
}
