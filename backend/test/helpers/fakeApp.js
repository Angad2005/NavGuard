'use strict';

// Runs the real Express app over HTTP, with an in-memory stand-in for the
// User collection. No MongoDB server is needed.
const crypto = require('node:crypto');
const mongoose = require('mongoose');

process.env.JWT_SECRET ||= crypto.randomBytes(48).toString('hex');
const app = require('../../src/server');
const User = require('../../src/models/User');

function matches(document, filter) {
  return Object.entries(filter).every(([key, expected]) => (
    expected && typeof expected === 'object' && '$gt' in expected
      ? document[key] > expected.$gt
      : String(document[key]) === String(expected)
  ));
}

function applyUpdate(document, { $set = {}, $unset = {}, $inc = {} }) {
  Object.assign(document, $set);
  Object.keys($unset).forEach((key) => delete document[key]);
  Object.entries($inc).forEach(([key, by]) => { document[key] = (document[key] || 0) + by; });
}

// Mongoose queries can be awaited directly or after .select().
const query = (result) => ({
  select: async () => result,
  then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
});

function installFakeUsers(t) {
  const store = new Map();
  const find = (filter) => [...store.values()].find((document) => matches(document, filter)) || null;

  t.mock.method(User, 'create', async (data) => {
    if (find({ email: data.email }) || find({ username: data.username })) {
      throw Object.assign(new Error('duplicate key'), { code: 11000 });
    }
    const _id = new mongoose.Types.ObjectId().toString();
    const document = { _id, id: _id, tokenVersion: 0, emailVerified: false, ...data };
    store.set(_id, document);
    return document;
  });
  t.mock.method(User, 'findOne', (filter) => query(find(filter)));
  t.mock.method(User, 'findById', (id) => query(store.get(id) || null));
  t.mock.method(User, 'exists', async (filter) => (find(filter) ? { _id: find(filter)._id } : null));
  t.mock.method(User, 'updateOne', async (filter, update) => {
    const document = find(filter);
    if (document) applyUpdate(document, update);
    return { modifiedCount: document ? 1 : 0 };
  });
  t.mock.method(User, 'findOneAndUpdate', async (filter, update) => {
    const document = find(filter);
    if (document) applyUpdate(document, update);
    return document;
  });
  return store;
}

async function startApp(t) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const send = async (path, init) => {
    const response = await fetch(base + path, init);
    return {
      status: response.status,
      body: await response.json(),
      cookies: response.headers.getSetCookie()
    };
  };
  return {
    post: (path, body) => send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }),
    get: (path, cookie) => send(path, { headers: { Cookie: cookie } })
  };
}

const cookieHeader = (response) => response.cookies.map((cookie) => cookie.split(';')[0]).join('; ');

module.exports = { startApp, installFakeUsers, cookieHeader };
