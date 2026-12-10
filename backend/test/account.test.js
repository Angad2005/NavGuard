'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcryptjs');
const User = require('../src/models/User');
const { startApp, installFakeUsers, cookieHeader } = require('./helpers/fakeApp');

test('register stores a bcrypt hash, sets both cookies and hides secrets', async (t) => {
  const store = installFakeUsers(t);
  const api = await startApp(t);

  const response = await api.post('/api/auth/register', {
    username: 'Driver_1', email: 'Driver@Example.com', password: 'first-password'
  });

  assert.equal(response.status, 201);
  assert.deepEqual(Object.keys(response.body.data.user).sort(), ['email', 'id', 'username']);
  assert.equal(response.body.data.user.email, 'driver@example.com');
  assert.match(cookieHeader(response), /naviguard_session=.+naviguard_csrf=/);
  const [stored] = store.values();
  assert.ok(await bcrypt.compare('first-password', stored.passwordHash));
  assert.equal(bcrypt.getRounds(stored.passwordHash), 12);
});

test('register keeps the existing validation and duplicate rules', async (t) => {
  installFakeUsers(t);
  const api = await startApp(t);
  const account = { username: 'driver', email: 'driver@example.com', password: 'first-password' };

  const cases = [
    [{ username: 'a' }, /Username must be/],
    [{ email: 'nope' }, /valid email/],
    [{ password: 'short' }, /between 8 and 128/],
    [{ password: 'x'.repeat(129) }, /between 8 and 128/],
    [{ password: 'é'.repeat(37) }, /72 UTF-8 bytes/]
  ];
  for (const [change, message] of cases) {
    const response = await api.post('/api/auth/register', { ...account, ...change });
    assert.equal(response.status, 400);
    assert.match(response.body.error, message);
  }

  assert.equal((await api.post('/api/auth/register', account)).status, 201);
  assert.equal((await api.post('/api/auth/register', account)).status, 409);
});

test('login accepts the right password and rejects everything else', async (t) => {
  const store = installFakeUsers(t);
  const api = await startApp(t);
  await api.post('/api/auth/register', {
    username: 'driver', email: 'driver@example.com', password: 'first-password'
  });

  const good = await api.post('/api/auth/login', { email: 'DRIVER@example.com', password: 'first-password' });
  assert.equal(good.status, 200);
  assert.equal(good.body.data.user.username, 'driver');
  const me = await api.get('/api/auth/me', cookieHeader(good));
  assert.equal(me.status, 200);

  for (const body of [
    { email: 'driver@example.com', password: 'wrong-password' },
    { email: 'nobody@example.com', password: 'first-password' }
  ]) {
    const response = await api.post('/api/auth/login', body);
    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'Email or password is incorrect.');
  }

  // A Google-only account has no password hash: 401, not a server error.
  delete [...store.values()][0].passwordHash;
  const googleOnly = await api.post('/api/auth/login', { email: 'driver@example.com', password: 'anything-here' });
  assert.equal(googleOnly.status, 401);
});

test('the User schema requires a password only when there is no Google ID', () => {
  const base = { username: 'driver', email: 'driver@example.com' };
  assert.ok(new User(base).validateSync().errors.passwordHash);
  assert.equal(new User({ ...base, googleId: '123' }).validateSync(), undefined);

  const existing = new User({ ...base, passwordHash: 'hash' });
  assert.equal(existing.validateSync(), undefined);
  assert.equal(existing.tokenVersion, 0);
  assert.equal(existing.emailVerified, false);
  assert.equal(existing.googleId, undefined);
});
