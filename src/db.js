'use strict';

/**
 * Database access. Production (Vercel) uses Postgres via DATABASE_URL — e.g.
 * Neon from the Vercel Marketplace. Local development and tests use PGlite,
 * an embedded Postgres, so the same SQL runs everywhere.
 *
 * Every executor exposes:
 *   query(sql, params) -> rows
 *   one(sql, params)   -> first row or undefined
 *   exec(sql)          -> run multi-statement SQL (migrations)
 *   tx(fn)             -> runs fn(executor) in a transaction (nesting reuses it)
 */

const MIGRATIONS = [
  `
  CREATE TABLE users (
    id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username      TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    is_admin      BOOLEAN NOT NULL DEFAULT FALSE,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE UNIQUE INDEX users_username_lower ON users (lower(username));

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE games (
    id        INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name      TEXT NOT NULL,
    kind      TEXT NOT NULL CHECK (kind IN ('digital','physical')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
  );
  CREATE UNIQUE INDEX games_name_lower ON games (lower(name));

  CREATE TABLE matches (
    id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    game_id     INTEGER NOT NULL REFERENCES games(id),
    source      TEXT NOT NULL CHECK (source IN ('admin','integration')),
    external_id TEXT UNIQUE,
    notes       TEXT NOT NULL DEFAULT '',
    played_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  INTEGER REFERENCES users(id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ,
    voided_at   TIMESTAMPTZ,
    void_reason TEXT
  );
  CREATE INDEX matches_played ON matches(played_at);

  -- One row per seat; user_id NULL means a bot. Points are stored at write
  -- time so totals are a simple SUM and editing a match rewrites its rows.
  CREATE TABLE match_seats (
    match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    place    INTEGER NOT NULL,
    user_id  INTEGER REFERENCES users(id),
    points   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (match_id, place)
  );
  CREATE UNIQUE INDEX match_seats_user ON match_seats(match_id, user_id) WHERE user_id IS NOT NULL;
  CREATE INDEX match_seats_by_user ON match_seats(user_id);

  CREATE TABLE adjustments (
    id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    points     INTEGER NOT NULL,
    reason     TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    voided_at  TIMESTAMPTZ
  );
  CREATE INDEX adjustments_user ON adjustments(user_id);

  CREATE TABLE audit_log (
    id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id   INTEGER REFERENCES users(id),
    action     TEXT NOT NULL,
    details    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  INSERT INTO settings (key, value) VALUES ('registration_open', 'true');

  -- Login/registration throttling. Kept in the DB because serverless
  -- instances don't share memory.
  CREATE TABLE rate_limits (
    key      TEXT PRIMARY KEY,
    count    INTEGER NOT NULL,
    reset_at TIMESTAMPTZ NOT NULL
  );
  `,
  `
  -- Feedback. Quick check-ins are asked by an organiser at the table while a
  -- match is recorded (one row per real player per match). Responses are the
  -- longer end-of-night questionnaire, one per player. Answers are keyed by
  -- question id from docs/feedback/questions.json.
  CREATE TABLE match_feedback (
    id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    match_id   INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    answers    JSONB NOT NULL DEFAULT '{}'::jsonb,
    asked_by   INTEGER REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (match_id, user_id)
  );
  CREATE INDEX match_feedback_user ON match_feedback(user_id);

  CREATE TABLE feedback_responses (
    id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    answers    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  INSERT INTO settings (key, value) VALUES ('feedback_open', 'false');
  `,
  `
  -- Pre-game questions, answered once right after a player signs up.
  CREATE TABLE pregame_responses (
    id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    answers    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  `,
];

// --------------------------------------------------------------- executors
function wrapPg(pool) {
  const exec = (client) => {
    const ex = {
      async query(sql, params = []) {
        return (await client.query(sql, params)).rows;
      },
      async one(sql, params) {
        return (await ex.query(sql, params))[0];
      },
      async exec(sql) {
        await client.query(sql);
      },
      async tx(fn) {
        if (client !== pool) return fn(ex); // already in a transaction
        const c = await pool.connect();
        try {
          await c.query('BEGIN');
          const result = await fn(exec(c));
          await c.query('COMMIT');
          return result;
        } catch (err) {
          await c.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          c.release();
        }
      },
    };
    return ex;
  };
  const root = exec(pool);
  root.close = () => pool.end();
  return root;
}

function wrapPglite(pg) {
  // PGlite is a single connection, so serialize top-level transactions.
  let chain = Promise.resolve();
  const exec = (conn, inTx) => {
    const ex = {
      async query(sql, params = []) {
        return (await conn.query(sql, params)).rows;
      },
      async one(sql, params) {
        return (await ex.query(sql, params))[0];
      },
      async exec(sql) {
        await conn.exec(sql);
      },
      async tx(fn) {
        if (inTx) return fn(ex);
        const run = chain.then(() => pg.transaction((t) => fn(exec(t, true))));
        chain = run.catch(() => {});
        return run;
      },
    };
    return ex;
  };
  const root = exec(pg, false);
  root.close = () => pg.close();
  return root;
}

// ----------------------------------------------------------------- opening
/**
 * @param {{ databaseUrl?: string, pgliteDir?: string }} opts
 *   databaseUrl: Postgres connection string (production).
 *   pgliteDir:   folder for local embedded Postgres, or 'memory://' for tests.
 */
async function openDatabase({ databaseUrl, pgliteDir } = {}) {
  let db;
  if (databaseUrl) {
    const { Pool } = require('pg');
    const local = /localhost|127\.0\.0\.1/.test(databaseUrl);
    const noSsl = local || /sslmode=disable/.test(databaseUrl);
    // Hosted Postgres (Neon) has publicly trusted certificates: verify them.
    // 'require'/'prefer'/'verify-ca' are already treated as verify-full by pg;
    // spelling it out keeps that behaviour and silences pg's deprecation warning.
    const connectionString = noSsl
      ? databaseUrl
      : /sslmode=/.test(databaseUrl)
        ? databaseUrl.replace(/sslmode=(require|prefer|verify-ca)/, 'sslmode=verify-full')
        : `${databaseUrl}${databaseUrl.includes('?') ? '&' : '?'}sslmode=verify-full`;
    const pool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX) || 3,
      ...(noSsl ? { ssl: false } : {}),
      idleTimeoutMillis: 10_000,
    });
    db = wrapPg(pool);
  } else {
    const { PGlite } = require('@electric-sql/pglite');
    const dir = pgliteDir || 'memory://';
    if (!dir.startsWith('memory://')) require('node:fs').mkdirSync(dir, { recursive: true });
    const pg = new PGlite(dir);
    await pg.waitReady;
    db = wrapPglite(pg);
  }
  await migrate(db);
  return db;
}

async function migrate(db) {
  await db.tx(async (t) => {
    // Serialize concurrent cold starts that all try to migrate at once.
    await t.query('SELECT pg_advisory_xact_lock(727274)');
    await t.query('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)');
    const row = await t.one('SELECT COALESCE(MAX(version), 0)::int AS v FROM schema_migrations');
    for (let i = row.v; i < MIGRATIONS.length; i++) {
      await t.exec(MIGRATIONS[i]);
      await t.query('INSERT INTO schema_migrations (version) VALUES ($1)', [i + 1]);
    }
  });
}

module.exports = { openDatabase };
