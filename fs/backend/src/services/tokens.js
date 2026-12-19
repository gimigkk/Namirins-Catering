import jwt from 'jsonwebtoken';

const lifetime = 7 * 24 * 60 * 60;

export function cookieOptions(config) {
  return { httpOnly: true, sameSite: 'lax', secure: config.nodeEnv === 'production', path: '/' };
}

export function setSession(res, config, user) {
  const token = jwt.sign({}, config.jwtSecret, {
    subject: user.id, algorithm: 'HS256', expiresIn: lifetime,
  });
  res.cookie(config.cookieName, token, { ...cookieOptions(config), maxAge: lifetime * 1000 });
}

export function sessionUserId(req, config) {
  const token = req.cookies?.[config.cookieName];
  if (!token) return null;
  try {
    return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }).sub;
  } catch {
    return null;
  }
}
