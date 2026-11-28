'use strict';

const crypto = require('node:crypto');
const { ValidationError } = require('./scoring');

const SESSION_COOKIE = 'gn_session';

// ------------------------------------------------------------- passwords
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p),
  });
  return crypto.timingSafeEqual(actual, expected);
}

// A hash of a random password, used so failed logins for unknown names take
// as long as for real ones (no username probing by timing).
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

// ------------------------------------------------------------ validation
const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}_.\- ]{1,22}[\p{L}\p{N}]$/u;

function validateUsername(raw) {
  const username = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!USERNAME_RE.test(username)) {
    throw new ValidationError('Name must be 3–24 characters: letters, numbers, spaces, "_", "-" or ".".');
  }
  return username;
}

function validatePassword(raw) {
  const password = String(raw ?? '');
  if (password.length < 6) throw new ValidationError('Password must be at least 6 characters.');
  if (password.length > 200) throw new ValidationError('Password is too long.');
  return password;
}

// -------------------------------------------------------------- sessions
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function createAuth({ store, config }) {
  const maxAgeMs = config.sessionDays * 24 * 60 * 60 * 1000;

  function cookieAttrs(req) {
    const secure = config.cookieSecure || req.secure;
    return `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  }

  function startSession(req, res, userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + maxAgeMs).toISOString();
    store.createSession(hashToken(token), userId, expiresAt);
    res.append('Set-Cookie', `${SESSION_COOKIE}=${token}; Max-Age=${Math.floor(maxAgeMs / 1000)}; ${cookieAttrs(req)}`);
  }

  function endSession(req, res) {
    if (req.sessionTokenHash) store.deleteSession(req.sessionTokenHash);
    res.append('Set-Cookie', `${SESSION_COOKIE}=; Max-Age=0; ${cookieAttrs(req)}`);
  }

  /** Attaches req.user (raw DB row) when a valid session cookie is present. */
  function loadUser(req, _res, next) {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) {
      const tokenHash = hashToken(token);
      const user = store.getSessionUser(tokenHash);
      if (user) {
        req.user = user;
        req.sessionTokenHash = tokenHash;
      }
    }
    next();
  }

  function requireUser(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please log in.' });
    next();
  }

  function requireAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Please log in.' });
    if (!req.user.is_admin) return res.status(403).json({ error: 'Admins only.' });
    next();
  }

  /** Bearer-token check for the game integration API. */
  function requireGameKey(req, res, next) {
    if (!config.gameApiKey) return res.status(503).json({ error: 'Game API is disabled (GAME_API_KEY not set).' });
    const header = req.headers.authorization || '';
    const given = header.startsWith('Bearer ') ? header.slice(7) : '';
    const a = Buffer.from(hashToken(given));
    const b = Buffer.from(hashToken(config.gameApiKey));
    if (!given || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Invalid API key.' });
    next();
  }

  return { startSession, endSession, loadUser, requireUser, requireAdmin, requireGameKey };
}

// ------------------------------------------------------------ rate limit
/**
 * Small in-memory limiter for login/registration attempts. Good enough for a
 * single-process event app; resets on restart.
 */
function createRateLimiter({ windowMs, max }) {
  const hits = new Map();
  function prune(now) {
    for (const [key, entry] of hits) if (entry.resetAt <= now) hits.delete(key);
  }
  return {
    /** Returns true if the action is allowed, and records the attempt. */
    hit(key) {
      const now = Date.now();
      if (hits.size > 10000) prune(now);
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      return entry.count <= max;
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

module.exports = {
  hashPassword, verifyPassword, DUMMY_HASH,
  validateUsername, validatePassword,
  createAuth, createRateLimiter, SESSION_COOKIE,
};
