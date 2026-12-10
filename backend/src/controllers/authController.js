'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { cleanText, getPasswordError } = require('../lib/validation');
const { isEmailConfigured, sendPasswordResetEmail } = require('../lib/email');
const {
  createToken,
  serializeUser,
  setAuthCookies,
  clearAuthCookies
} = require('../auth');

const BCRYPT_ROUNDS = 12;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_TOKEN_MINUTES = 15;
const RESET_REQUEST_LIMIT = 3;
const RESET_REQUEST_WINDOW_MS = 15 * 60 * 1000;
const FORGOT_PASSWORD_MESSAGE = 'If an account exists for that email, a reset link has been sent.';
const INVALID_RESET_MESSAGE = 'This reset link is invalid or has expired. Request a new one.';
// Email address -> times of recent requests. Kept in memory, so it resets on restart.
const resetRequests = new Map();

function hashResetToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Stops one inbox being flooded. It applies to unknown addresses too,
// so it does not reveal which accounts exist.
function allowResetRequest(email, now = Date.now()) {
  for (const [key, times] of resetRequests) {
    if (now - times[times.length - 1] >= RESET_REQUEST_WINDOW_MS) resetRequests.delete(key);
  }
  const recent = (resetRequests.get(email) || []).filter((time) => now - time < RESET_REQUEST_WINDOW_MS);
  if (recent.length >= RESET_REQUEST_LIMIT) return false;
  resetRequests.set(email, [...recent, now]);
  return true;
}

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
    if (!EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    const passwordError = getPasswordError(password);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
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
    // A Google-only account has no hash, and bcrypt.compare would throw on it.
    if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    return sendAuthResponse(res, 200, user);
  } catch (error) {
    return next(error);
  }
}

async function forgotPassword(req, res, next) {
  try {
    const email = cleanText(req.body?.email, 254).toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (!isEmailConfigured()) {
      console.error('[NavGuard email] Set EMAIL_USER, EMAIL_PASS and FRONTEND_URL to enable password reset.');
      return res.status(503).json({ error: 'Password reset is not available right now.' });
    }

    if (allowResetRequest(email)) {
      const user = await User.findOne({ email }).select('_id email');
      if (user) {
        const token = crypto.randomBytes(32).toString('hex');
        // Overwriting the old hash means only the newest link works.
        await User.updateOne({ _id: user._id }, {
          $set: {
            resetPasswordToken: hashResetToken(token),
            resetPasswordExpires: new Date(Date.now() + RESET_TOKEN_MINUTES * 60 * 1000)
          }
        });
        // Not awaited: waiting would make real accounts answer noticeably slower.
        sendPasswordResetEmail(user.email, token, RESET_TOKEN_MINUTES).catch((error) => {
          console.error('[NavGuard email] Could not send the reset email:', error.message);
        });
      }
    }
    return res.set('Cache-Control', 'no-store').json({ data: { message: FORGOT_PASSWORD_MESSAGE } });
  } catch (error) {
    return next(error);
  }
}

async function resetPassword(req, res, next) {
  try {
    const token = req.body?.token;
    const password = req.body?.password;
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(400).json({ error: INVALID_RESET_MESSAGE });
    }
    const passwordError = getPasswordError(password);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    const stillValid = () => ({
      resetPasswordToken: hashResetToken(token),
      resetPasswordExpires: { $gt: new Date() }
    });
    // Cheap check first, so a bad token does not cost a bcrypt hash.
    if (!(await User.exists(stillValid()))) {
      return res.status(400).json({ error: INVALID_RESET_MESSAGE });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    // Match and remove the token in one database operation, so that two
    // simultaneous requests cannot both use it.
    const user = await User.findOneAndUpdate(stillValid(), {
      $set: { passwordHash, emailVerified: true },
      $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 },
      $inc: { tokenVersion: 1 }
    });
    if (!user) {
      return res.status(400).json({ error: INVALID_RESET_MESSAGE });
    }

    clearAuthCookies(res);
    return res.set('Cache-Control', 'no-store').json({
      data: { message: 'Your password has been reset. Sign in with your new password.' }
    });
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

module.exports = { register, login, logout, me, forgotPassword, resetPassword };
