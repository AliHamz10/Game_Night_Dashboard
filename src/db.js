'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

/**
 * Schema migrations. Append new entries; never edit an old one once deployed.
 * `PRAGMA user_version` records how many have been applied.
 */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    is_admin      INTEGER NOT NULL DEFAULT 0,
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE games (
    id        INTEGER PRIMARY KEY,
    name      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    kind      TEXT NOT NULL CHECK (kind IN ('digital','physical')),
    is_active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE matches (
    id          INTEGER PRIMARY KEY,
    game_id     INTEGER NOT NULL REFERENCES games(id),
    source      TEXT NOT NULL CHECK (source IN ('admin','integration')),
    external_id TEXT UNIQUE,
    notes       TEXT NOT NULL DEFAULT '',
    played_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    created_by  INTEGER REFERENCES users(id),
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT,
    voided_at   TEXT,
    void_reason TEXT
  );
  CREATE INDEX matches_played ON matches(played_at);

  -- One row per seat; user_id NULL means a bot. Points are stored at write
  -- time so totals are a simple SUM and changing a match rewrites its rows.
  CREATE TABLE match_seats (
    match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    place    INTEGER NOT NULL,
    user_id  INTEGER REFERENCES users(id),
    points   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (match_id, place)
  );
  CREATE UNIQUE INDEX match_seats_user ON match_seats(match_id, user_id) WHERE user_id IS NOT NULL;
  CREATE INDEX match_seats_by_user ON match_seats(user_id);

  -- Manual corrections made by admins (bonus points, penalties, fixes).
  CREATE TABLE adjustments (
    id         INTEGER PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    points     INTEGER NOT NULL,
    reason     TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    voided_at  TEXT
  );
  CREATE INDEX adjustments_user ON adjustments(user_id);

  CREATE TABLE audit_log (
    id         INTEGER PRIMARY KEY,
    actor_id   INTEGER REFERENCES users(id),
    action     TEXT NOT NULL,
    details    TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  INSERT INTO settings (key, value) VALUES ('registration_open', 'true');
  `,
];

function openDatabase(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db) {
  const { user_version: current } = db.prepare('PRAGMA user_version').get();
  for (let i = current; i < MIGRATIONS.length; i++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

/** Run fn inside a transaction; roll back if it throws. Supports nesting via savepoints. */
let savepointCounter = 0;
function transaction(db, fn) {
  const name = `sp_${++savepointCounter}`;
  db.exec(`SAVEPOINT ${name}`);
  try {
    const result = fn();
    db.exec(`RELEASE ${name}`);
    return result;
  } catch (err) {
    db.exec(`ROLLBACK TO ${name}`);
    db.exec(`RELEASE ${name}`);
    throw err;
  }
}

module.exports = { openDatabase, transaction };
