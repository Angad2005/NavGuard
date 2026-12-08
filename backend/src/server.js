'use strict';

require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const fs = require('fs');
const multer = require('multer');
const path = require('path');
const { MAX_JSON_BYTES } = require('./lib/validation');
const { getJwtSecret, requireAuth } = require('./auth');
const { connectDatabase } = require('./database');
const authRouter = require('./routes/auth');
const hazardsRouter = require('./routes/hazards');
const placesRouter = require('./routes/places');
const routeRouter = require('./routes/route');
const weatherRouter = require('./routes/weather');
const navaiRouter = require('./routes/navai');
const User = require('./models/User');
const Hazard = require('./models/Hazard');
const SavedPlace = require('./models/SavedPlace');

const app = express();
const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const frontendPath = path.resolve(__dirname, '..', '..', 'frontend');
const frontendDistPath = path.resolve(frontendPath, 'dist');

app.disable('x-powered-by');
app.use(express.json({ limit: MAX_JSON_BYTES, strict: true }));
if (fs.existsSync(frontendDistPath)) {
  app.use(express.static(frontendDistPath));
}
app.use(express.static(frontendPath, { index: false }));

app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  return res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'unavailable',
    service: 'naviguard-api',
    database: connected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString()
  });
});

// Auth routes manage their own guard: register/login/logout are public while
// /api/auth/me sits behind requireAuth inside the router.
app.use('/api/auth', authRouter);

// Everything else under /api requires a valid session.
app.use('/api', requireAuth);
app.use('/api/hazards', hazardsRouter);
app.use('/api/places', placesRouter);
app.use('/api/route', routeRouter);
app.use('/api/weather', weatherRouter);
app.use('/api/navai', navaiRouter);

function sendFrontendIndex(_req, res, next) {
  const distIndex = path.join(frontendDistPath, 'index.html');
  const fallbackIndex = path.join(frontendPath, 'index.html');
  const indexPath = fs.existsSync(distIndex) ? distIndex : fallbackIndex;
  res.sendFile(indexPath, (error) => {
    if (error) next(error);
  });
}

app.get(['/', '/map', '/hazards'], sendFrontendIndex);

app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
    return sendFrontendIndex(req, res, next);
  }
  res.status(404).json({ error: 'Route not found.' });
});

app.use((error, _req, res, _next) => {
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ error: 'Request body contains invalid JSON.' });
  }
  if (error instanceof multer.MulterError) {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Image must be 5 MB or smaller.'
      : 'The image upload could not be processed.';
    return res.status(status).json({ error: message });
  }
  if (error && error.type === 'entity.too.large') {
    return res.status(413).json({ error: `Request body is too large. Limit: ${MAX_JSON_BYTES}.` });
  }

  console.error('[NavGuard API]', error);
  const message = error && typeof error.message === 'string'
    ? error.message
    : 'Internal server error.';
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 600
    ? error.status
    : 500;

  return res.status(status).json({
    error: status === 500 ? 'Internal server error.' : message
  });
});

if (require.main === module) {
  getJwtSecret();
  let server;
  connectDatabase().then(() => {
    server = app.listen(PORT, () => {
      console.log(`NavGuard server running at http://localhost:${PORT}`);
    });
    const shutdown = (signal) => {
      console.log(`[NavGuard] ${signal} received; closing server and database connection.`);
      server.close((error) => {
        if (error) {
          console.error('[NavGuard shutdown] Could not close HTTP server:', error);
          process.exitCode = 1;
        }
        mongoose.disconnect().catch((disconnectError) => {
          console.error('[NavGuard shutdown] Could not close MongoDB connection:', disconnectError);
          process.exitCode = 1;
        });
      });
    };
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  }).catch((error) => {
    console.error('[NavGuard startup] Could not connect to MongoDB:', error.message);
    process.exitCode = 1;
  });
}

module.exports = app;
module.exports.models = { Hazard, SavedPlace, User };
