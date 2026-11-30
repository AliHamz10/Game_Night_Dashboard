# 🎲 Game Night Dashboard

Accounts, a live leaderboard and an admin panel for our game night.

- **Players** register with just a name and a password, then see the leaderboard and their own stats.
- **Points:** 1st place = **2 pts**, 2nd place = **1 pt**, 3rd and 4th = 0.
- **Admins** record results (digital or physical table games), edit or void matches, add or remove points by hand, and manage players and games.
- **No 2-player farming:** every match has exactly **4 seats**. Seats without a person are **bots**. Bots take places but never score, so two people playing alone can't automatically collect 1st + 2nd.
- **Physical table games** have no bots. They need **at least 3 real people**, and empty seats are always the last places.
- **TV mode** (`#/tv`): a big, auto-refreshing leaderboard to put on a screen.
- **Game API:** digital games can report results automatically.
- **Play online:** a *Play online* button, page (`#/play`) and TV-screen QR code send players to the online game and show the exact name to type, so their wins come back. Admins set the game link under Settings.
- **Feedback:** right after recording a match, admins get six quick questions to ask the players at the table. At the end of the night players fill in a longer questionnaire on their phone. Results, per-game and table-versus-phone breakdowns and CSV exports live under Admin → Feedback.

**Live:** https://game-night-alihamzasworld.vercel.app (Vercel project `game-night`, Neon Postgres). Every push to `main` deploys to production automatically; other branches get preview deployments. See `CLAUDE.md` and `HANDOFF.md`.

## Deploy to Vercel

The app runs on Vercel as static files plus one serverless function (`api/index.js`). Vercel's disk is wiped between requests, so data lives in a hosted **Postgres** database (Neon, free tier, one click from Vercel).

1. **Import the repo:** in Vercel, go to **Add New → Project**, pick `Game_Night_Dashboard`, and keep the defaults (no framework, no build command). `vercel.json` handles the rest.
2. **Add a database:** in the project, open **Storage → Create Database → Neon (Postgres)** and connect it to the project. This sets `DATABASE_URL` automatically.
3. **Set environment variables** (Settings → Environment Variables):
   - `ADMIN_USERNAME`, for example `admin`
   - `ADMIN_PASSWORD`: a strong password
4. **Redeploy** (Deployments → ⋯ → Redeploy) so the new variables apply.
5. Open the site, log in as the admin, add tonight's games under **Admin → Games**, and share `https://<your-site>/#/register`.

The database tables are created automatically on the first request. Every push to the connected branch deploys again by itself.

**Custom domain:** Settings → Domains.

## Run locally

Needs **Node.js 20+**. With no `DATABASE_URL`, it uses an embedded Postgres (PGlite) stored in `data/pglite/`, so there's nothing to install.

```bash
npm install
ADMIN_USERNAME=admin ADMIN_PASSWORD='choose-a-password' npm start
```

Open http://localhost:3000. To use a real Postgres instead, set `DATABASE_URL`.

### Docker

```bash
docker build -t game-night .
docker run -p 3000:3000 -v gamenight-data:/app/data \
  -e ADMIN_USERNAME=admin -e ADMIN_PASSWORD='choose-a-password' game-night
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | — | Postgres connection string (set by Vercel's Neon integration; `POSTGRES_URL` also works). **Required on Vercel.** |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | — | Creates this admin on first start (or promotes an existing user). The password is only set at creation, so changing it in the app sticks. |
| `PGLITE_DIR` | `data/pglite` | Where the embedded database lives when there's no `DATABASE_URL` (local only) |
| `PORT` | `3000` | HTTP port (local / Docker) |
| `GAME_API_KEY` | — | Enables the optional game API |
| `COOKIE_SECURE` / `TRUST_PROXY` | `false` | Set `true` behind HTTPS / a proxy. Both are on automatically on Vercel. |
| `SESSION_DAYS` | `14` | How long a login lasts |

## How scoring works

| Place | Points |
| --- | --- |
| 1st | 2 |
| 2nd | 1 |
| 3rd | 0 |
| 4th | 0 |

- A match always has 4 seats and each place (1–4) is used exactly once.
- A seat with no player is a bot. A bot can finish in any place but always gets 0 points.
  *Example:* 2 people + 2 bots, a bot wins. The best human is 2nd and gets 1 point, not 2.
- A match needs at least one human, and a person can only sit in one seat.
- **Physical games** need at least 3 real people, and any empty seat must come after every person.
  3 people: 1st = 2, 2nd = 1, 3rd = 0. A 2-person physical game is rejected. (Admins can still give points by hand as an adjustment.)
- **Digital games** are entered by an admin in the panel, with bots in the empty seats (1 to 3 people is fine).
- Points are saved per seat when a match is recorded. Editing a match rewrites its seats, so the leaderboard updates on its own.
- **Voiding** a match removes its points but keeps it in the history, so it can be restored.
- **Adjustments** are manual +/- points with a reason (bonuses, penalties, physical games you don't want to record seat by seat). They can be undone.
- **Ranking:** points, then number of 1st places, then 2nd places. Players tied on all three share a rank, and fewer games played lists first.
- Every admin change is written to the **activity log** (Admin → Settings & log).

To change the rules, edit `SEATS_PER_MATCH`, `POINTS_BY_PLACE` and `MIN_HUMANS_PHYSICAL` in `src/config.js`. Points already recorded don't change retroactively.

## Game API (automatic scores for online games)

Online (digital) games report results automatically; physical table games are entered by an admin.
Enabled when `GAME_API_KEY` is set (it is in production). Full developer guide: [`docs/GAME_API.md`](docs/GAME_API.md),
runnable example: [`examples/report-match.mjs`](examples/report-match.mjs).

```http
POST /api/integration/matches
Authorization: Bearer <GAME_API_KEY>
Content-Type: application/json

{
  "game": "Uno Online",
  "externalId": "room-7-round-2",
  "seats": [
    { "place": 1, "username": "Ali" },
    { "place": 2, "bot": true },
    { "place": 3, "username": "Sara" },
    { "place": 4, "bot": true }
  ],
  "notes": "optional",
  "playedAt": "optional ISO timestamp"
}
```

- `game` must match a game an admin has added (case-insensitive).
- `username` must be a registered, active player (case-insensitive).
- Missing places are filled with bots automatically.
- `externalId` is optional but recommended. Sending the same id twice returns the original match (`200`, `"duplicate": true`) instead of counting it again, so retries are safe.
- Responds `201` with the stored match, or `400` with `{ "error": "…" }`.

## Pages

| URL | Who | What |
| --- | --- | --- |
| `#/` | everyone | Leaderboard, podium, recent results (refreshes every 15 s) |
| `#/tv` | everyone | Full-screen leaderboard for a TV or projector (refreshes every 10 s) |
| `#/player/:id` | everyone | A player's stats, matches and adjustments |
| `#/register`, `#/login` | guests | Sign up / log in |
| `#/account` | players | Change password |
| `#/admin/record` | admins | Record a match (live points preview) |
| `#/admin/matches` | admins | All matches: edit, void, restore |
| `#/admin/points` | admins | Manual point adjustments |
| `#/admin/players` | admins | Create, rename, reset password, make admin, deactivate |
| `#/admin/games` | admins | Add, rename, hide games |
| `#/admin/settings` | admins | Open/close registration, CSV export, activity log |

## Security notes

- Passwords are hashed with scrypt. Sessions are random tokens, stored hashed, in `HttpOnly; SameSite=Lax` cookies.
- Cross-origin writes are rejected (Origin check), and there is a strict Content-Security-Policy.
- Login and registration are rate limited (20 attempts per 10 minutes per IP and name), stored in the database so it works across serverless instances.
- Deactivating a player or resetting their password logs them out everywhere.
- Admins can't demote or deactivate themselves, so you can't lock yourself out.

## Development

```bash
npm run dev   # restarts on file changes
npm test      # unit + API tests against embedded Postgres
TEST_DATABASE_URL=postgres://user@localhost:5432/postgres npm test   # against a real Postgres
```

```
api/index.js         Vercel serverless entry
server.js            local / Docker entry
vercel.json          Vercel routing, function config, security headers
src/bootstrap.js     open DB, migrate, create admin, build app
src/config.js        rules (seats, points, physical minimum) + env config
src/scoring.js       seat validation and points (pure functions)
src/db.js            Postgres (pg) / PGlite executors + migrations
src/store.js         all SQL / data access
src/auth.js          password hashing, sessions
src/routes/          public, auth, admin, integration endpoints
public/              frontend (vanilla JS + CSS, no build step)
public/vendor/       qrcode-generator 2.0.4 (MIT), loaded only by TV mode and admin settings
test/                tests
```
