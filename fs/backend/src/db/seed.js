import { readFile } from 'node:fs/promises';
import { hashPassword } from '../services/passwords.js';
import Joi from 'joi';

const seedSchema = Joi.object({
  admin: Joi.object({
    phone: Joi.string().pattern(/^62[0-9]{8,13}$/).required(),
    full_name: Joi.string().trim().min(1).max(120).required(),
    password: Joi.string().min(12).custom((value, helpers) => Buffer.byteLength(value, 'utf8') <= 72 ? value : helpers.error('any.invalid')).required(),
    email: Joi.string().email().max(160).allow(null).default(null),
  }).required(),
  packages: Joi.array().items(Joi.object({
    code: Joi.string().pattern(/^[A-Z0-9_]{1,32}$/).required(),
    name: Joi.string().trim().min(1).max(120).required(),
    tier: Joi.string().valid('unspecified', 'hemat', 'nikmat', 'kenyang', 'bulanan', 'mingguan', 'ayam', 'protein', 'reguler', 'vegetarian').required(),
    meals_included: Joi.number().integer().min(1).max(2147483647).required(),
    price_idr: Joi.number().integer().min(0).max(2147483647).required(),
    sessions_allowed: Joi.array().items(Joi.string().valid('morning', 'afternoon')).min(1).max(2).unique().default(['morning', 'afternoon']),
    delivery_days: Joi.array().items(Joi.number().integer().min(1).max(7)).min(1).max(7).unique().default([1, 2, 3, 4, 5, 6, 7]),
  })).min(1).max(100).unique('code').required(),
});

export async function seed(pool, input) {
  const normalized = { ...input, admin: { ...input?.admin } };
  if (typeof normalized.admin.phone === 'string') {
    normalized.admin.phone = normalized.admin.phone.replace(/\D/g, '').replace(/^0/, '62');
  }
  if (normalized.admin.email === '') normalized.admin.email = null;
  const { value, error } = seedSchema.validate(normalized, { abortEarly: false, convert: false });
  if (error) throw new Error(`Seed input invalid: ${error.details.map(({ path }) => path.join('.')).join(', ')}`);
  const passwordHash = await hashPassword(value.admin.password);
  const defaults = await readFile(new URL('../../seeds/001_seed.sql', import.meta.url), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fs:bootstrap'))");
    const { admin, packages } = value;
    await client.query("INSERT INTO users (role, phone, full_name, password_hash, email) VALUES ('ADMIN',$1,$2,$3,$4) ON CONFLICT (phone) DO NOTHING", [admin.phone, admin.full_name, passwordHash, admin.email]);
    const { rows: [existing] } = await client.query('SELECT role FROM users WHERE phone = $1', [admin.phone]);
    if (existing.role !== 'ADMIN') throw new Error('Bootstrap admin phone belongs to a non-admin user.');
    for (const pack of packages) {
      await client.query('INSERT INTO packages (code, name, tier, meals_included, price_idr, sessions_allowed, delivery_days) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING', [pack.code, pack.name, pack.tier, pack.meals_included, pack.price_idr, pack.sessions_allowed, pack.delivery_days]);
    }
    await client.query(defaults);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
