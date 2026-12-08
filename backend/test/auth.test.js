'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');

const USER_ID = '65f1a4f75c1a2b3c4d5e6f70';
const JWT_SECRET = crypto.randomBytes(48).toString('base64url');
process.env.JWT_SECRET = JWT_SECRET;

const {
  createToken,
  getJwtSecret,
  requireAuth,
  setAuthCookies,
  clearAuthCookies
} = require('../src/auth');

function makeResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

async function authenticate({
  authorization = '',
  cookie = '',
  method = 'GET',
  csrfToken = ''
} = {}) {
  const headers = {
    authorization,
    cookie,
    'x-csrf-token': csrfToken
  };
  const req = { method, get: (name) => headers[name.toLowerCase()] };
  const res = makeResponse();
  let nextCalled = false;
  await requireAuth(req, res, () => {
    nextCalled = true;
  });
  return { req, res, nextCalled };
}

test('JWTs have a bounded lifetime and NavGuard-specific claims', () => {
  const token = createToken({ id: USER_ID });
  const payload = jwt.verify(token, JWT_SECRET, {
    algorithms: ['HS256'],
    issuer: 'naviguard-api',
    audience: 'naviguard-app'
  });

  assert.equal(payload.sub, USER_ID);
  assert.ok(payload.exp > payload.iat);
  assert.ok(payload.exp - payload.iat <= 24 * 60 * 60);
});

test('browser auth cookies protect the JWT and clear cleanly', () => {
  const setCookies = new Map();
  const clearedCookies = new Map();
  const res = {
    cookie(name, value, options) {
      setCookies.set(name, { value, options });
    },
    clearCookie(name, options) {
      clearedCookies.set(name, options);
    }
  };
  setAuthCookies(res, createToken({ id: USER_ID }));

  const sessionCookie = setCookies.get('naviguard_session');
  const csrfCookie = setCookies.get('naviguard_csrf');
  assert.equal(sessionCookie.options.httpOnly, true);
  assert.equal(sessionCookie.options.sameSite, 'strict');
  assert.equal(sessionCookie.options.path, '/api');
  assert.equal(csrfCookie.options.httpOnly, false);
  assert.equal(csrfCookie.options.sameSite, 'strict');
  assert.equal(csrfCookie.options.path, '/');

  clearAuthCookies(res);
  assert.equal(clearedCookies.get('naviguard_session').path, '/api');
  assert.equal(clearedCookies.get('naviguard_csrf').path, '/');
});

test('authentication accepts only valid, unexpired NavGuard HS256 bearer tokens', async () => {
  const originalFindById = User.findById;
  const user = { _id: USER_ID, username: 'driver', email: 'driver@example.com' };
  User.findById = () => ({ select: async () => user });

  try {
    const validToken = createToken({ id: USER_ID });
    const valid = await authenticate({ authorization: `Bearer ${validToken}` });
    assert.equal(valid.nextCalled, true);
    assert.equal(valid.req.user, user);

    const cookieHeader = `naviguard_session=${validToken}; naviguard_csrf=csrf-secret`;
    const missingCsrf = await authenticate({ cookie: cookieHeader, method: 'POST' });
    assert.equal(missingCsrf.res.statusCode, 403);
    const cookieSession = await authenticate({
      cookie: cookieHeader,
      method: 'POST',
      csrfToken: 'csrf-secret'
    });
    assert.equal(cookieSession.nextCalled, true);

    const invalidTokens = [
      jwt.sign({ sub: USER_ID }, JWT_SECRET, {
        algorithm: 'HS384',
        issuer: 'naviguard-api',
        audience: 'naviguard-app'
      }),
      jwt.sign({ sub: USER_ID }, JWT_SECRET, {
        algorithm: 'HS256',
        issuer: 'another-service',
        audience: 'naviguard-app'
      }),
      jwt.sign({ sub: USER_ID }, JWT_SECRET, {
        algorithm: 'HS256',
        issuer: 'naviguard-api',
        audience: 'another-app'
      }),
      jwt.sign({ sub: 'not-an-object-id' }, JWT_SECRET, {
        algorithm: 'HS256',
        issuer: 'naviguard-api',
        audience: 'naviguard-app'
      }),
      jwt.sign({ sub: USER_ID }, JWT_SECRET, {
        algorithm: 'HS256',
        issuer: 'naviguard-api',
        audience: 'naviguard-app',
        expiresIn: '-1s'
      })
    ];

    for (const token of invalidTokens) {
      const result = await authenticate({ authorization: `Bearer ${token}` });
      assert.equal(result.nextCalled, false);
      assert.equal(result.res.statusCode, 401);
    }

    for (const header of [`Bearer ${validToken} extra`, `Basic ${validToken}`, 'Bearer']) {
      const result = await authenticate({ authorization: header });
      assert.equal(result.nextCalled, false);
      assert.equal(result.res.statusCode, 401);
    }

    User.findById = () => ({ select: async () => null });
    const missingUser = await authenticate({ authorization: `Bearer ${validToken}` });
    assert.equal(missingUser.res.statusCode, 401);
    assert.match(missingUser.res.body.error, /account is no longer available/);
  } finally {
    User.findById = originalFindById;
    delete process.env.JWT_SECRET;
  }
});

test('missing JWT_SECRET generates a stable alphanumeric secret in production', () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalNodeEnv = process.env.NODE_ENV;
  delete process.env.JWT_SECRET;
  process.env.NODE_ENV = 'production';

  try {
    const secret = getJwtSecret();
    assert.match(secret, /^[a-f0-9]{96}$/);
    assert.equal(getJwtSecret(), secret);
  } finally {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
});
