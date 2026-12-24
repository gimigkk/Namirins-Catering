import express from 'express';
import Joi from 'joi';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { normalizePhone } from '../services/phone.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_COLUMNS =
  'id, role, phone, email, full_name, dorm_cluster, room_detail, dietary_notes, allergens, phone_verified, is_active, created_at, updated_at';

const profileFields = {
  full_name: Joi.string().trim().min(1).max(120),
  phone: Joi.string().trim().min(1),
  email: Joi.string().trim().email({ tlds: { allow: false } }).max(160).allow('', null),
  dorm_cluster: Joi.string().trim().min(1).max(64),
  room_detail: Joi.string().trim().max(255).allow('', null),
  dietary_notes: Joi.string().trim().max(2000).allow(''),
  allergens: Joi.array().items(Joi.string().trim().min(1).max(64)),
};

const createSchema = Joi.object({
  full_name: profileFields.full_name.required(),
  phone: profileFields.phone.required(),
  email: profileFields.email,
  dorm_cluster: profileFields.dorm_cluster.default('UNASSIGNED'),
  room_detail: profileFields.room_detail.default(null),
  dietary_notes: profileFields.dietary_notes.default(''),
  allergens: profileFields.allergens.default([]),
  password: Joi.string().min(8).max(72, 'utf8'),
});

const updateSchema = Joi.object(profileFields).min(1);

function httpError(status, code, message, details = {}) {
  return Object.assign(new Error(message), { status, code, details });
}

function validate(schema, body) {
  const { value, error } = schema.validate(body ?? {}, { abortEarly: false, stripUnknown: true });
  if (error) {
    const fields = [...new Set(error.details.map((detail) => detail.path.join('.')))];
    throw httpError(400, 'VALIDATION_ERROR', 'Data pelanggan tidak valid.', { fields });
  }
  return value;
}

// Same rule as login and registration: any other number would create an account nobody can enter.
function customerPhone(input) {
  const normalized = normalizePhone(input);
  if (!/^62[0-9]{8,13}$/.test(normalized)) {
    throw httpError(400, 'INVALID_PHONE', 'Nomor WhatsApp tidak valid.', {});
  }
  return normalized;
}

function emptyToNull(value) {
  return value ? value : null;
}

function uniqueViolation(error) {
  if (error?.code !== '23505') return error;
  const isEmail = String(error.constraint ?? '').includes('email');
  return httpError(
    409,
    isEmail ? 'EMAIL_ALREADY_EXISTS' : 'PHONE_ALREADY_EXISTS',
    isEmail ? 'Email sudah terdaftar.' : 'Nomor WhatsApp sudah terdaftar.',
    { field: isEmail ? 'email' : 'phone' },
  );
}

export function createAdminCustomersRouter({ db, guards }) {
  const router = express.Router();
  router.use(guards.requireAuth, guards.requireAdmin);

  router.get('/customers', async (_req, res) => {
    const { rows } = await db.query(`
      SELECT
        u.id, u.role, u.phone, u.email, u.full_name, u.dorm_cluster, u.room_detail,
        u.dietary_notes, u.allergens, u.phone_verified, u.is_active, u.created_at, u.updated_at,
        sub.id AS subscription_id,
        sub.status AS subscription_status,
        sub.total_meals,
        COALESCE(sub.package_name, 'Belum berlangganan') AS package_name,
        COALESCE(quota.remaining_quota, 0)::int AS remaining_quota
      FROM users u
      LEFT JOIN LATERAL (
        SELECT s.id, s.status, s.total_meals, p.name AS package_name
        FROM subscriptions s
        JOIN packages p ON p.id = s.package_id
        WHERE s.customer_id = u.id AND s.status IN ('ACTIVE', 'EXHAUSTED')
        ORDER BY (s.status = 'ACTIVE') DESC, s.approved_at DESC NULLS LAST, s.created_at DESC
        LIMIT 1
      ) sub ON TRUE
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS remaining_quota
        FROM catering_deliveries d
        WHERE d.customer_id = u.id AND d.status = 'SCHEDULED'
      ) quota ON TRUE
      WHERE u.role = 'STUDENT'
      ORDER BY u.full_name ASC
    `);
    res.json({ customers: rows });
  });

  router.post('/customers', async (req, res) => {
    const value = validate(createSchema, req.body);
    const phone = customerPhone(value.phone);
    const email = emptyToNull(value.email);
    const passwordHash = value.password
      ? await bcrypt.hash(value.password, 10)
      : await bcrypt.hash(randomUUID(), 10);

    let rows;
    try {
      ({ rows } = await db.query(
        `INSERT INTO users
          (role, phone, email, password_hash, full_name, dorm_cluster, room_detail, dietary_notes, allergens)
         VALUES ('STUDENT', $1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${CUSTOMER_COLUMNS}`,
        [
          phone,
          email,
          passwordHash,
          value.full_name,
          value.dorm_cluster,
          value.room_detail,
          value.dietary_notes,
          value.allergens,
        ],
      ));
    } catch (error) {
      throw uniqueViolation(error);
    }
    res.status(201).json({ customer: rows[0] });
  });

  router.patch('/customers/:id', async (req, res) => {
    const id = req.params.id;
    if (!UUID_RE.test(id)) {
      throw httpError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.', {});
    }
    const value = validate(updateSchema, req.body);

    const sets = [];
    const params = [];
    let phoneGuard = '';
    for (const [field, raw] of Object.entries(value)) {
      let next = raw;
      if (field === 'phone') next = customerPhone(raw);
      if (field === 'email') next = emptyToNull(raw);
      params.push(next);
      if (field === 'phone') phoneGuard = ` AND (google_sub IS NULL OR phone = $${params.length})`;
      sets.push(`${field} = $${params.length}`);
    }
    params.push(id);
    sets.push('updated_at = NOW()');

    let rows;
    try {
      ({ rows } = await db.query(
        `UPDATE users SET ${sets.join(', ')}
         WHERE id = $${params.length} AND role = 'STUDENT'${phoneGuard}
         RETURNING ${CUSTOMER_COLUMNS}`,
        params,
      ));
    } catch (error) {
      throw uniqueViolation(error);
    }
    if (rows.length === 0) {
      if (phoneGuard && (await db.query(
        "SELECT 1 FROM users WHERE id = $1 AND role = 'STUDENT' AND google_sub IS NOT NULL", [id],
      )).rowCount) {
        throw httpError(409, 'PHONE_VERIFICATION_REQUIRED', 'Perubahan nomor akun Google memerlukan verifikasi WhatsApp.');
      }
      throw httpError(404, 'CUSTOMER_NOT_FOUND', 'Pelanggan tidak ditemukan.', {});
    }
    res.json({ customer: rows[0] });
  });

  return router;
}
