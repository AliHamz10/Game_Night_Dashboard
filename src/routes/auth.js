'use strict';

const express = require('express');
const {
  hashPassword, verifyPassword, DUMMY_HASH, validateUsername, validatePassword,
} = require('../auth');
const { ValidationError } = require('../scoring');

const LIMIT = { max: 20, windowMs: 10 * 60 * 1000 };

/** Self-service accounts: register, login, logout, change password. */
module.exports = function authRoutes({ store, auth }) {
  const r = express.Router();
  const tooMany = (res) => res.status(429).json({ error: 'Too many attempts. Wait a few minutes and try again.' });

  r.post('/register', async (req, res) => {
    if (!(await store.getSettings()).registrationOpen) {
      return res.status(403).json({ error: 'Registration is closed. Ask an admin.' });
    }
    if (!(await store.hitRateLimit(`register:${req.ip}`, LIMIT))) return tooMany(res);
    const username = validateUsername(req.body?.username);
    const password = validatePassword(req.body?.password);
    const user = await store.createUser({ username, passwordHash: hashPassword(password) });
    await store.audit(user.id, 'user.register', { username });
    await auth.startSession(req, res, user.id);
    res.status(201).json({ user: store.publicUser(user) });
  });

  r.post('/login', async (req, res) => {
    const username = String(req.body?.username ?? '').trim().replace(/\s+/g, ' ');
    const password = String(req.body?.password ?? '');
    const key = `login:${req.ip}:${username.toLowerCase()}`;
    if (!(await store.hitRateLimit(key, LIMIT))) return tooMany(res);

    const user = username ? await store.getUserByUsername(username) : null;
    const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH) && user;
    if (!ok) return res.status(401).json({ error: 'Wrong name or password.' });
    if (!user.is_active) return res.status(403).json({ error: 'This account is deactivated. Ask an admin.' });

    await store.resetRateLimit(key);
    await store.purgeExpired(); // opportunistic cleanup (no cron on serverless)
    await auth.startSession(req, res, user.id);
    res.json({ user: store.publicUser(user) });
  });

  r.post('/logout', async (req, res) => {
    await auth.endSession(req, res);
    res.json({ ok: true });
  });

  r.get('/me', auth.requireUser, (req, res) => {
    res.json({ user: store.publicUser(req.user) });
  });

  r.post('/password', auth.requireUser, async (req, res) => {
    if (!verifyPassword(String(req.body?.currentPassword ?? ''), req.user.password_hash)) {
      throw new ValidationError('Current password is wrong.');
    }
    const next = validatePassword(req.body?.newPassword);
    await store.setPassword(req.user.id, hashPassword(next), { keepTokenHash: req.sessionTokenHash });
    await store.audit(req.user.id, 'user.password_change', {});
    res.json({ ok: true });
  });

  return r;
};
