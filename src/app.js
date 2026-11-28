'use strict';

const path = require('node:path');
const express = require('express');
const { createStore } = require('./store');
const { createAuth, createRateLimiter } = require('./auth');
const { SEATS_PER_MATCH, POINTS_BY_PLACE, MIN_HUMANS_PHYSICAL } = require('./config');
const publicRoutes = require('./routes/public');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const integrationRoutes = require('./routes/integration');

function createApp({ db, config }) {
  const store = createStore(db);
  const auth = createAuth({ store, config });
  const limiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 20 });
  const ctx = { store, auth, config, limiter, rules: { seatsPerMatch: SEATS_PER_MATCH, pointsByPlace: POINTS_BY_PLACE, minHumansPhysical: MIN_HUMANS_PHYSICAL } };

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'same-origin');
    res.set('X-Frame-Options', 'DENY');
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
    next();
  });

  app.use('/api', express.json({ limit: '32kb' }));

  // CSRF protection for cookie-authenticated requests: browsers always send
  // Origin on cross-site POST/PUT/PATCH/DELETE, so reject when it doesn't
  // match our host. (Cookies are also SameSite=Lax.)
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.path.startsWith('/integration/')) return next(); // bearer-token auth, no cookies
    const origin = req.headers.origin;
    if (origin) {
      let host;
      try { host = new URL(origin).host; } catch { host = null; }
      if (host !== req.headers.host) return res.status(403).json({ error: 'Cross-origin request blocked.' });
    }
    next();
  });

  app.use('/api', auth.loadUser);
  app.use('/api', publicRoutes(ctx));
  app.use('/api/auth', authRoutes(ctx));
  app.use('/api/admin', auth.requireAdmin, adminRoutes(ctx));
  app.use('/api/integration', integrationRoutes(ctx));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html', maxAge: '1h' }));

  // JSON error handler (validation, not-found, malformed JSON, unexpected).
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON.' });
    const status = err.status && err.status < 500 ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong.' : err.message });
  });

  // Periodically drop expired sessions.
  const timer = setInterval(() => store.purgeExpiredSessions(), 60 * 60 * 1000);
  timer.unref();

  return { app, store };
}

module.exports = { createApp };
