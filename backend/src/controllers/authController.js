'use strict';

const bcrypt = require('bcryptjs');
const User = require('../models/User');
const {
  cleanText,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH
} = require('../lib/validation');
const {
  createToken,
  serializeUser,
  setAuthCookies,
  clearAuthCookies
} = require('../auth');

const BCRYPT_ROUNDS = 12;

function sendAuthResponse(res, status, user) {
  setAuthCookies(res, createToken(user));
  return res.set('Cache-Control', 'no-store').status(status).json({
    data: { user: serializeUser(user) }
  });
}

async function register(req, res, next) {
  try {
    const username = cleanText(req.body?.username, 30).toLowerCase();
    const email = cleanText(req.body?.email, 254).toLowerCase();
    const password = req.body?.password;
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      return res.status(400).json({ error: 'Username must be 3–30 characters using letters, numbers, or underscores.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.` });
    }
    if (Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Password must not exceed 72 UTF-8 bytes.' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await User.create({ username, email, passwordHash });
    return sendAuthResponse(res, 201, user);
  } catch (error) {
    if (error && error.code === 11000) {
      return res.status(409).json({ error: 'An account with that username or email already exists.' });
    }
    return next(error);
  }
}

async function login(req, res, next) {
  try {
    const email = cleanText(req.body?.email, 254).toLowerCase();
    const password = req.body?.password;
    if (!email || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    return sendAuthResponse(res, 200, user);
  } catch (error) {
    return next(error);
  }
}

function logout(_req, res) {
  clearAuthCookies(res);
  return res.status(204).end();
}

function me(req, res) {
  res.set('Cache-Control', 'no-store').json({ data: { user: serializeUser(req.user) } });
}

module.exports = { register, login, logout, me };
