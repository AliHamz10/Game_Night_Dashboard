'use strict';

const { loadConfig } = require('./config');
const { openDatabase } = require('./db');
const { createApp } = require('./app');
const { createStore } = require('./store');
const { hashPassword, validateUsername, validatePassword } = require('./auth');

/**
 * Open the database, run migrations, create the bootstrap admin, build the
 * Express app. Shared by the local server (server.js) and Vercel (api/index.js).
 */
async function init(config = loadConfig()) {
  if (config.onVercel && !config.databaseUrl) {
    throw new Error(
      'DATABASE_URL is not set. On Vercel, add a Postgres database (Storage → Neon) to the project, then redeploy.'
    );
  }
  const db = await openDatabase({ databaseUrl: config.databaseUrl, pgliteDir: config.pgliteDir });
  const store = createStore(db);

  // Creates the admin, or promotes an existing account. The password is only
  // used at creation, so a password changed later in the app sticks.
  if (config.adminUsername && config.adminPassword) {
    const result = await store.ensureAdmin({
      username: validateUsername(config.adminUsername),
      passwordHash: hashPassword(validatePassword(config.adminPassword)),
    });
    if (result !== 'exists') console.log(`Admin account "${config.adminUsername}" ${result}.`);
  } else if (!(await store.hasAdmin())) {
    console.warn('No admin account exists. Set ADMIN_USERNAME and ADMIN_PASSWORD to create one.');
  }

  const { app } = createApp({ db, config });
  return { app, db, store, config };
}

module.exports = { init };
