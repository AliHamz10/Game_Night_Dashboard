# Game Night Dashboard: working notes for Claude Code

Read `HANDOFF.md` for the full picture. The short version:

## Branches and deploys

- **`main` is production.** Vercel project `game-night` builds every push to
  `main` and serves it at https://game-night-alihamzasworld.vercel.app.
- Work on a short-lived branch off `main`, open a pull request into `main`,
  check the Vercel preview deployment, then merge. Never push to `main` directly.
- There is nothing else to merge. Old `claude/*` branches are fully merged and
  only waiting to be deleted.

## Running locally

```bash
npm install
ADMIN_USERNAME=admin ADMIN_PASSWORD=change-me npm start   # http://localhost:3000
npm test                                                   # node:test, embedded Postgres (PGlite)
```

No `DATABASE_URL` means an embedded Postgres in `data/pglite/`; nothing to install.
Set `GAME_API_KEY=anything` locally to exercise the Game API.

## Secrets

Never commit secrets. Production values live only as Vercel environment
variables (`ADMIN_PASSWORD`, `GAME_API_KEY`, `DATABASE_URL`). After changing an
env var on Vercel, redeploy for it to apply.

## Layout

- `api/index.js` Vercel serverless entry; `server.js` local entry; `vercel.json` routing + security headers
- `src/` Express app: `bootstrap.js`, `config.js` (rules), `scoring.js`, `db.js`, `store.js` (all SQL), `auth.js`, `routes/`
- `src/feedback-questions.js` loads and validates `docs/feedback/questions.json`; `src/feedback-summary.js` aggregates results (pure functions)
- `public/` vanilla JS single-page app, no build step
- `docs/GAME_API.md` how online games post results; `examples/nextjs-game-night.ts` drop-in connector
- `docs/feedback/` the feedback question set (JSON is the single source of truth for the app and the printable PDF)
- `test/` runs against PGlite, or a real Postgres via `TEST_DATABASE_URL`

## Rules the code enforces (do not loosen without the organisers)

4 seats per match, empty seats are bots that never score, 1st = 2 pts, 2nd = 1 pt.
Physical games need at least 3 real players and the API refuses them; admins
type those in. Online (digital) games need at least 2 real players. Editing or voiding a match recalculates everything.
