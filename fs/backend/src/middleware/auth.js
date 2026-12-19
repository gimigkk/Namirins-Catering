import { sessionUserId } from '../services/tokens.js';

export function publicUser(row) {
  const user = { ...row };
  delete user.password_hash;
  delete user.google_sub;
  return user;
}

export function createAuthGuards({ db, config }) {
  async function requireAuth(req, res, next) {
    const id = sessionUserId(req, config);
    const user = id && (await db.query('SELECT * FROM users WHERE id = $1 AND is_active', [id])).rows[0];
    if (!user?.is_active) {
      return res.status(401).json({ error: {
        code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.', details: {},
      } });
    }
    req.user = publicUser(user);
    next();
  }

  async function requireAdmin(req, res, next) {
    if (!req.user) {
      const id = sessionUserId(req, config);
      const user = id && (await db.query('SELECT * FROM users WHERE id = $1 AND is_active', [id])).rows[0];
      if (!user?.is_active) {
        return res.status(401).json({ error: {
          code: 'UNAUTHORIZED', message: 'Silakan masuk terlebih dahulu.', details: {},
        } });
      }
      req.user = publicUser(user);
    }
    if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: {
        code: 'ADMIN_REQUIRED', message: 'Akses khusus admin.', details: {},
      } });
    }
    next();
  }

  return { requireAuth, requireAdmin };
}
