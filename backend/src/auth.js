'use strict';

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('./models/User');

const TOKEN_TTL = '1d';
const JWT_ISSUER = 'naviguard-api';
const JWT_AUDIENCE = 'naviguard-app';
const SESSION_COOKIE = 'naviguard_session';
const CSRF_COOKIE = 'naviguard_csrf';
let generatedJwtSecret;

function getCookie(req, name) {
  const prefix = `${name}=`;
  const value = (req.get('cookie') || '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function isValidCsrfToken(req) {
  const cookieToken = getCookie(req, CSRF_COOKIE);
  const headerToken = req.get('x-csrf-token') || '';
  if (!cookieToken || !headerToken) return false;

  const cookieBuffer = Buffer.from(cookieToken);
  const headerBuffer = Buffer.from(headerToken);
  return cookieBuffer.length === headerBuffer.length &&
    crypto.timingSafeEqual(cookieBuffer, headerBuffer);
}

function getJwtSecret() {
  const configuredSecret = process.env.JWT_SECRET?.trim();
  if (configuredSecret) {
    if (Buffer.byteLength(configuredSecret, 'utf8') < 32) {
      throw new Error('JWT_SECRET must contain at least 32 bytes.');
    }
    return configuredSecret;
  }

  generatedJwtSecret ||= crypto.randomBytes(48).toString('hex');
  return generatedJwtSecret;
}

function createToken(user) {
  return jwt.sign({ sub: user.id, tv: user.tokenVersion || 0 }, getJwtSecret(), {
    algorithm: 'HS256',
    audience: JWT_AUDIENCE,
    expiresIn: TOKEN_TTL,
    issuer: JWT_ISSUER
  });
}

function setAuthCookies(res, token) {
  const secure = process.env.NODE_ENV === 'production';
  const maxAge = 24 * 60 * 60 * 1000;
  const csrfToken = crypto.randomBytes(32).toString('base64url');

  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    maxAge,
    path: '/api'
  });
  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    secure,
    sameSite: 'strict',
    maxAge,
    path: '/'
  });
}

function clearAuthCookies(res) {
  const secure = process.env.NODE_ENV === 'production';
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/api'
  });
  res.clearCookie(CSRF_COOKIE, {
    secure,
    sameSite: 'strict',
    path: '/'
  });
}

async function requireAuth(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization ? /^Bearer ([^\s]+)$/i.exec(authorization) : null;
  if (authorization && !match) {
    return res.status(401).json({ error: 'Sign in to continue.' });
  }
  const token = match?.[1] || getCookie(req, SESSION_COOKIE);
  if (!token) {
    return res.status(401).json({ error: 'Sign in to continue.' });
  }
  if (
    !match &&
    !['GET', 'HEAD', 'OPTIONS'].includes((req.method || '').toUpperCase()) &&
    !isValidCsrfToken(req)
  ) {
    return res.status(403).json({ error: 'Your request could not be verified. Please try again.' });
  }

  try {
    const payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      audience: JWT_AUDIENCE,
      issuer: JWT_ISSUER
    });
    if (
      !payload ||
      typeof payload !== 'object' ||
      typeof payload.sub !== 'string' ||
      !/^[a-f\d]{24}$/i.test(payload.sub)
    ) {
      return res.status(401).json({ error: 'Your session is invalid. Please sign in again.' });
    }
    const user = await User.findById(payload.sub).select('_id username email tokenVersion');
    if (!user) {
      return res.status(401).json({ error: 'Your account is no longer available.' });
    }
    // Tokens and users from before this field existed both count as version 0.
    if ((payload.tv || 0) !== (user.tokenVersion || 0)) {
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }
    req.user = user;
    return next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({ error: 'Your session is invalid. Please sign in again.' });
    }
    return next(error);
  }
}

function serializeUser(user) {
  return {
    id: user.id || user._id.toString(),
    username: user.username,
    email: user.email
  };
}

module.exports = {
  createToken,
  getJwtSecret,
  requireAuth,
  serializeUser,
  setAuthCookies,
  clearAuthCookies
};
