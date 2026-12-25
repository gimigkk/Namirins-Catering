import { createSecretKey } from 'node:crypto';
import jwt from 'jsonwebtoken';

const lifetime = 7 * 24 * 60 * 60;

// Given a string, jsonwebtoken first tries to parse it as a public key on every call. That failed attempt
// was the largest CPU cost of a signed-in request, so the key is built once per configuration.
const keys = new WeakMap();
function signingKey(config) {
  if (!keys.has(config)) keys.set(config, createSecretKey(Buffer.from(config.jwtSecret)));
  return keys.get(config);
}

export function cookieOptions(config) {
  return { httpOnly: true, sameSite: 'lax', secure: config.nodeEnv === 'production', path: '/' };
}

export function setSession(res, config, user) {
  const token = jwt.sign({}, signingKey(config), {
    subject: user.id, algorithm: 'HS256', expiresIn: lifetime,
  });
  res.cookie(config.cookieName, token, { ...cookieOptions(config), maxAge: lifetime * 1000 });
}

export function sessionUserId(req, config) {
  const token = req.cookies?.[config.cookieName];
  if (!token) return null;
  try {
    return jwt.verify(token, signingKey(config), { algorithms: ['HS256'] }).sub;
  } catch {
    return null;
  }
}
