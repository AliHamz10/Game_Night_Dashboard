'use strict';

/**
 * Central configuration. Everything that defines the *rules* of the evening
 * lives here so it can be read (and tested) in one place.
 */

// Every scored match has exactly this many seats. Seats without a human are
// filled by bots. Bots occupy placements but never receive points, which is
// what stops two people from farming 1st + 2nd by playing alone.
const SEATS_PER_MATCH = 4;

// Points awarded per placement. Places not listed award 0.
const POINTS_BY_PLACE = Object.freeze({ 1: 2, 2: 1, 3: 0, 4: 0 });

// Physical table games have no real bots. They only count with at least this
// many real people, and the empty seats are always the last places
// (3 people: 1st = 2, 2nd = 1, 3rd = 0).
const MIN_HUMANS_PHYSICAL = 3;

// Digital (online) games may fill seats with bots, but need at least this many
// real people to count, so nobody can farm wins playing alone against bots.
const MIN_HUMANS_DIGITAL = 2;

function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT) || 3000,
    // Postgres connection string. On Vercel, the Neon integration sets
    // DATABASE_URL (or POSTGRES_URL). Without it, an embedded Postgres
    // (PGlite) stores data in PGLITE_DIR — fine locally, not on serverless.
    databaseUrl: env.DATABASE_URL || env.POSTGRES_URL || '',
    pgliteDir: env.PGLITE_DIR || 'data/pglite',
    onVercel: !!env.VERCEL,
    // Optional bootstrap admin. Created (or promoted) on startup if both are set.
    adminUsername: env.ADMIN_USERNAME || '',
    adminPassword: env.ADMIN_PASSWORD || '',
    // Shared secret that digital games use to report results automatically.
    gameApiKey: env.GAME_API_KEY || '',
    // Set to "true" when served over HTTPS so cookies get the Secure flag.
    cookieSecure: env.COOKIE_SECURE === 'true' || !!env.VERCEL,
    // Set when running behind a reverse proxy (nginx, Render, Fly, ...).
    trustProxy: env.TRUST_PROXY === 'true' || !!env.VERCEL,
    sessionDays: Number(env.SESSION_DAYS) || 14,
  };
}

module.exports = { SEATS_PER_MATCH, POINTS_BY_PLACE, MIN_HUMANS_PHYSICAL, MIN_HUMANS_DIGITAL, loadConfig };
