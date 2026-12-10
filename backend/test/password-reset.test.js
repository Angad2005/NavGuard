'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { startApp, installFakeUsers, cookieHeader } = require('./helpers/fakeApp');

const GENERIC = 'If an account exists for that email, a reset link has been sent.';
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

// Replace the mail server with an array, and set fake settings for one test.
function captureEmail(t, { fail = false } = {}) {
  const names = ['EMAIL_USER', 'EMAIL_PASS', 'FRONTEND_URL', 'SMTP_HOST', 'SMTP_PORT', 'EMAIL_FROM'];
  const saved = names.map((name) => [name, process.env[name]]);
  names.forEach((name) => delete process.env[name]);
  process.env.EMAIL_USER = 'sender@example.com';
  process.env.EMAIL_PASS = 'test-only';
  process.env.FRONTEND_URL = 'http://app.example.test';
  t.after(() => saved.forEach(([name, value]) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }));

  const sent = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (message) => {
      if (fail) throw new Error('SMTP is down');
      sent.push(message);
    }
  }));
  return sent;
}

const tokenFrom = (message) => /#token=([a-f0-9]{64})/.exec(message.text)[1];

// Each test uses its own address because the request limit is shared by the process.
async function setup(t, email, options) {
  const sent = captureEmail(t, options);
  const store = installFakeUsers(t);
  const api = await startApp(t);
  const registered = await api.post('/api/auth/register', {
    username: email.split('@')[0], email, password: 'old-password'
  });
  return { sent, api, session: cookieHeader(registered), user: [...store.values()][0] };
}

test('forgot password emails a link and stores only the token hash for 15 minutes', async (t) => {
  const { sent, api, user } = await setup(t, 'hash@example.com');
  const before = Date.now();

  const response = await api.post('/api/auth/forgot-password', { email: 'HASH@example.com' });

  assert.equal(response.status, 200);
  assert.equal(response.body.data.message, GENERIC);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'hash@example.com');
  assert.equal(sent[0].from.name, 'NavGuard');
  assert.match(sent[0].html, /http:\/\/app\.example\.test\/reset-password#token=/);
  const token = tokenFrom(sent[0]);
  assert.equal(user.resetPasswordToken, sha256(token));
  assert.ok(!JSON.stringify(user).includes(token));
  assert.ok(!JSON.stringify(response.body).includes(token));
  const lifetime = user.resetPasswordExpires.getTime() - before;
  assert.ok(lifetime >= 15 * 60 * 1000 && lifetime < 15 * 60 * 1000 + 5000);
});

test('forgot password gives the same answer for unknown emails and send failures', async (t) => {
  const { sent, api } = await setup(t, 'known@example.com', { fail: true });
  t.mock.method(console, 'error', () => {});

  const unknown = await api.post('/api/auth/forgot-password', { email: 'ghost@example.com' });
  const known = await api.post('/api/auth/forgot-password', { email: 'known@example.com' });

  assert.equal(unknown.status, 200);
  assert.equal(known.status, 200);
  assert.deepEqual(unknown.body, known.body);
  assert.equal(sent.length, 0);
});

test('forgot password rejects bad input and missing configuration', async (t) => {
  const { api } = await setup(t, 'config@example.com');
  t.mock.method(console, 'error', () => {});

  assert.equal((await api.post('/api/auth/forgot-password', { email: { $ne: null } })).status, 400);
  delete process.env.EMAIL_PASS;
  assert.equal((await api.post('/api/auth/forgot-password', { email: 'config@example.com' })).status, 503);
});

test('only three emails are sent to one address in 15 minutes', async (t) => {
  const { sent, api } = await setup(t, 'flood@example.com');
  for (let i = 0; i < 5; i += 1) {
    const response = await api.post('/api/auth/forgot-password', { email: 'flood@example.com' });
    assert.equal(response.status, 200);
  }
  assert.equal(sent.length, 3);
});

test('reset changes the password once and ends old sessions', async (t) => {
  const { sent, api, session, user } = await setup(t, 'reset@example.com');
  // A token issued before this change has no "tv" claim.
  const legacy = `naviguard_session=${jwt.sign({ sub: user.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256', issuer: 'naviguard-api', audience: 'naviguard-app', expiresIn: '1d'
  })}`;
  assert.equal((await api.get('/api/auth/me', session)).status, 200);
  assert.equal((await api.get('/api/auth/me', legacy)).status, 200);
  await api.post('/api/auth/forgot-password', { email: 'reset@example.com' });
  const token = tokenFrom(sent[0]);

  const weak = await api.post('/api/auth/reset-password', { token, password: 'short' });
  assert.equal(weak.status, 400);
  const done = await api.post('/api/auth/reset-password', { token, password: 'new-password' });

  assert.equal(done.status, 200);
  assert.ok(!JSON.stringify(done.body).includes('$2'));
  assert.match(done.cookies.join(';'), /naviguard_session=;/);
  assert.equal(user.resetPasswordToken, undefined);
  assert.equal(user.resetPasswordExpires, undefined);
  assert.equal(user.emailVerified, true);
  assert.equal(user.tokenVersion, 1);
  assert.equal((await api.get('/api/auth/me', session)).status, 401);
  assert.equal((await api.get('/api/auth/me', legacy)).status, 401);

  const oldLogin = await api.post('/api/auth/login', { email: 'reset@example.com', password: 'old-password' });
  assert.equal(oldLogin.status, 401);
  const newLogin = await api.post('/api/auth/login', { email: 'reset@example.com', password: 'new-password' });
  assert.equal(newLogin.status, 200);
  assert.equal((await api.get('/api/auth/me', cookieHeader(newLogin))).status, 200);

  const reused = await api.post('/api/auth/reset-password', { token, password: 'third-password' });
  assert.equal(reused.status, 400);
});

test('reset rejects expired, replaced, wrong and malformed tokens', async (t) => {
  const { sent, api, user } = await setup(t, 'bad@example.com');
  const reset = (token) => api.post('/api/auth/reset-password', { token, password: 'new-password' });
  const originalHash = user.passwordHash;

  await api.post('/api/auth/forgot-password', { email: 'bad@example.com' });
  await api.post('/api/auth/forgot-password', { email: 'bad@example.com' });
  assert.equal((await reset(tokenFrom(sent[0]))).status, 400, 'replaced by the newer link');

  user.resetPasswordExpires = new Date(Date.now() - 1000);
  assert.equal((await reset(tokenFrom(sent[1]))).status, 400, 'expired');

  for (const token of ['a'.repeat(64), 'abc', '', undefined, { $ne: null }]) {
    assert.equal((await reset(token)).status, 400);
  }
  assert.equal(user.passwordHash, originalHash);
});
