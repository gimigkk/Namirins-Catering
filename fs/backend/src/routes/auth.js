import express from 'express';
import Joi from 'joi';
import bcrypt from 'bcrypt';
import { createAuthGuards, publicUser } from '../middleware/auth.js';
import { UNUSABLE_HASH, hashPassword, isOutdatedHash } from '../services/passwords.js';
import { canLogIn, normalizePhone } from '../services/phone.js';
import { createIpLimiter, requestOtp, withVerifiedOtp } from '../services/otp.js';
import { cookieOptions, setSession } from '../services/tokens.js';
import { createGoogleRouter, clearGoogleCookies } from './google.js';

const phone = Joi.string().custom((value, helpers) => {
  const normalized = normalizePhone(value);
  return canLogIn(normalized) ? normalized : helpers.error('any.invalid');
}).required();
const password = Joi.string().max(72, 'utf8').required();
const verification = { phone, password, otp_code: Joi.string().pattern(/^\d{6}$/).required() };
const requestSchema = Joi.object({ phone, purpose: Joi.string().valid('REGISTER', 'RESET_PASSWORD').required() });
const loginSchema = Joi.object({ phone, password });
const resetSchema = Joi.object(verification);
const registerSchema = Joi.object({
  ...verification,
  full_name: Joi.string().trim().max(120).required(),
  email: Joi.string().trim().email({ tlds: { allow: false } }).max(160).empty('').default(null).allow(null),
  dorm_cluster: Joi.string().trim().max(64).empty('').default('UNASSIGNED'),
  room_detail: Joi.string().trim().max(255).empty('').default(null).allow(null),
  dietary_notes: Joi.string().trim().allow('').default(''),
  allergens: Joi.array().items(Joi.string().trim()).default([]),
});

function validate(schema, body) {
  const { error, value } = schema.required().validate(body);
  if (error) {
    throw Object.assign(new Error('Data tidak valid.'), {
      status: 400, code: 'INVALID_INPUT', details: { field: error.details[0].path[0] },
    });
  }
  return value;
}

export function createAuthRouter(services) {
  const { db, config } = services;
  const { requireAuth } = createAuthGuards(services);
  const router = express.Router();

  const limitOtp = createIpLimiter();
  const limitAuthWrite = createIpLimiter({ max: 30 });
  const limitLoginIp = createIpLimiter({ max: 40 });
  // Pair IP + normalized phone so typos on shared campus Wi-Fi NAT do not lock out other students.
  const limitLoginPair = createIpLimiter({
    max: 10,
    keyFn: req => `${req.ip}:${normalizePhone(req.body?.phone) || 'unknown'}`,
  });
  router.use('/google', createGoogleRouter(services, limitOtp));
  router.post('/otp/request', limitOtp, async (req, res) => {
    await requestOtp(services, validate(requestSchema, req.body));
    res.json({ ok: true });
  });

  router.post('/register', limitAuthWrite, async (req, res) => {
    const data = validate(registerSchema, req.body);
    try {
      const user = await withVerifiedOtp(services, data, 'REGISTER', async client => {
        const hash = await hashPassword(data.password);
        const { rows } = await client.query(
          `INSERT INTO users (phone, password_hash, full_name, email, dorm_cluster, room_detail,
                             dietary_notes, allergens, role, phone_verified)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'STUDENT', TRUE) RETURNING *`,
          [data.phone, hash, data.full_name, data.email, data.dorm_cluster, data.room_detail,
            data.dietary_notes, data.allergens],
        );
        return rows[0];
      });
      setSession(res, config, user);
      res.status(201).json({ user: publicUser(user) });
    } catch (error) {
      if (error.code !== '23505') throw error;
      throw Object.assign(new Error('Nomor atau email sudah terdaftar.'), { status: 409, code: 'USER_EXISTS' });
    }
  });

  router.post('/reset-password', limitAuthWrite, async (req, res) => {
    const data = validate(resetSchema, req.body);
    await withVerifiedOtp(services, data, 'RESET_PASSWORD', async client => {
      const hash = await hashPassword(data.password);
      const { rows } = await client.query(
        'UPDATE users SET password_hash = $2, updated_at = NOW() WHERE phone = $1 RETURNING id',
        [data.phone, hash],
      );
      return rows[0];
    });
    res.json({ ok: true });
  });

  router.post('/login', limitLoginIp, limitLoginPair, async (req, res) => {
    const data = validate(loginSchema, req.body);
    const { rows: [user] } = await db.query('SELECT * FROM users WHERE phone = $1', [data.phone]);
    const matches = await bcrypt.compare(data.password, user?.password_hash ?? UNUSABLE_HASH);
    if (!matches || !user?.is_active || !user.password_hash) {
      throw Object.assign(new Error('Nomor atau kata sandi salah.'), { status: 401, code: 'INVALID_CREDENTIALS' });
    }
    if (isOutdatedHash(user.password_hash)) {
      await db.query('UPDATE users SET password_hash = $2 WHERE id = $1 AND password_hash = $3',
        [user.id, await hashPassword(data.password), user.password_hash]);
    }
    setSession(res, config, user);
    res.json({ user: publicUser(user) });
  });

  router.post('/logout', (_req, res) => {
    if (config.googleClientId) clearGoogleCookies(res, config);
    res.clearCookie(config.cookieName, cookieOptions(config));
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));
  return router;
}
