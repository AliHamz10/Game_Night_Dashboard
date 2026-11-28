'use strict';

const { loadConfig } = require('./src/config');
const { openDatabase } = require('./src/db');
const { createApp } = require('./src/app');
const { createStore } = require('./src/store');
const { hashPassword, validateUsername, validatePassword } = require('./src/auth');

const config = loadConfig();
const db = openDatabase(config.dbPath);

// Bootstrap admin from env: creates the account, or promotes an existing one.
// The password is only applied when the account is first created, so a
// password changed later in the app is not overwritten on restart.
if (config.adminUsername && config.adminPassword) {
  const store = createStore(db);
  const username = validateUsername(config.adminUsername);
  const existing = store.getUserByUsername(username);
  if (!existing) {
    store.createUser({ username, passwordHash: hashPassword(validatePassword(config.adminPassword)), isAdmin: true });
    console.log(`Created admin account "${username}".`);
  } else if (!existing.is_admin || !existing.is_active) {
    db.prepare('UPDATE users SET is_admin = 1, is_active = 1 WHERE id = ?').run(existing.id);
    console.log(`Promoted "${username}" to admin.`);
  }
} else if (!db.prepare('SELECT 1 FROM users WHERE is_admin = 1').get()) {
  console.warn('No admin account exists. Set ADMIN_USERNAME and ADMIN_PASSWORD and restart to create one.');
}

const { app } = createApp({ db, config });
const server = app.listen(config.port, () => {
  console.log(`Game Night Dashboard running on http://localhost:${config.port}`);
  if (!config.gameApiKey) console.log('Game API disabled (set GAME_API_KEY to let digital games report results).');
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
