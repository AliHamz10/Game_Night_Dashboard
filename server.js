'use strict';

const { init } = require('./src/bootstrap');

init()
  .then(({ app, db, config }) => {
    const server = app.listen(config.port, () => {
      console.log(`Game Night Dashboard running on http://localhost:${config.port}`);
      console.log(config.databaseUrl ? 'Database: Postgres (DATABASE_URL)' : `Database: embedded Postgres in ${config.pgliteDir}`);
      if (!config.gameApiKey) console.log('Game API disabled (set GAME_API_KEY to let digital games report results).');
    });
    const shutdown = () => {
      server.close(() => db.close().finally(() => process.exit(0)));
      setTimeout(() => process.exit(0), 3000).unref();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
