# Game Night Dashboard: handoff

Everything a new owner (person or Claude session) needs to continue this
project. Secrets are **not** in this file. They're in a private copy held by the
project owner, and on Vercel as environment variables.

_Last updated: 30 Nov 2026_

---

## 1. What this is

A web app for a game-night test evening:

- **Players** register with a name + password, see a live leaderboard, their
  own stats, and a TV view for the big screen (with a scan-to-join QR code).
- **Scoring:** 1st = 2 pts, 2nd = 1 pt, 3rd/4th = 0.
- **Anti-farming:** every match has 4 seats; empty seats are **bots** that take
  places but never score. **Physical** games need ≥ 3 real people, and empty
  seats there must be the last places.
- **Who enters results:**
  - **Physical (table) games:** an admin types them in (Admin → Record match).
  - **Online (digital) games:** the game reports them **automatically** through
    the Game API. The API refuses physical games.
- **Admin portal:** record/edit/void matches, undo, manual point adjustments,
  players, games, event name, registration on/off, CSV export, activity log.
- **Feedback:** after saving a match the admin gets six quick questions to ask
  each player at the table (stored per match and player). Players can also fill
  in a longer questionnaire on their phone when feedback is opened. Results,
  breakdowns and CSV exports under Admin, Feedback. See `docs/feedback/README.md`.

**Live site:** https://game-night-alihamzasworld.vercel.app

---

## 2. Where everything lives

| Thing | Location |
| --- | --- |
| GitHub repo | `AliHamz10/Game_Night_Dashboard` (owner: AliHamz10) |
| Production branch | `main` (all code is here; Vercel deploys every push to it) |
| Old branches | `claude/admiring-meitner-gzgv8m`, `claude/charming-meitner-u5wcit`: fully merged into `main`, safe to delete |
| Pull request | AliHamz10/Game_Night_Dashboard#1: merged into `main` on 29 Nov 2026 (`c0829aa`) |
| Vercel team | "my gateaway", slug `alihamzasworld`, id `team_hjkrGWSheHAoqXsCe8zUA5Lo` |
| Vercel project | `game-night`, id `prj_Sj4vngU080NbZjg8ahImEDpXKSdH` |
| Database | Neon Postgres (Vercel Marketplace), store `store_x0m4vYzKel9YuaRV`, connected to `game-night` |
| Fork (unused) | `rurahim/Game_Night_Dashboard`, created during a failed push workaround; can be deleted |
| Reference design | https://documentation-phone.vercel.app/ (also the online game to connect, see §8) |

---

## 3. Current state: everything is in `main` and live

- **Production** (deployment `dpl_698KpQuyB3sFoYV7qcGjbkEUxKMU`) was built by
  Vercel from `main` at `c0829aa`, the merge of PR #1. That is the newest code
  anywhere: dark mode, the Game API upgrades, the Next.js connector and this
  handoff are all included.
- Neon database connected; tables created; admin account `admin` exists.
- `GAME_API_KEY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` and `DATABASE_URL` are set
  on the Vercel project for Production and Preview.
- Test suite: 34 tests, all passing on `main`.
- Nothing is unpushed and no patch files are outstanding.

## 4. Housekeeping still to do (in order)

1. **Make `main` the repository's default branch.** GitHub still lists
   `claude/admiring-meitner-gzgv8m` as the default, so new PRs and clones land
   on the old branch. Settings, Branches, switch to `main`, or:
   ```bash
   gh api -X PATCH repos/AliHamz10/Game_Night_Dashboard -f default_branch=main
   ```
2. **Delete the two old branches** (only possible after step 1):
   ```bash
   git push origin --delete claude/charming-meitner-u5wcit claude/admiring-meitner-gzgv8m
   ```
3. **Protect `main`** (Settings, Branches, add rule): require a pull request
   before merging, so nothing reaches production without a preview deploy.
4. **Change the admin password** in the app (Account page) if not done yet.
5. **Rotate `GAME_API_KEY`** if it was ever shared in chat: set the new value on
   Vercel (sensitive), redeploy, and update the online game's
   `GAME_NIGHT_API_KEY`.
6. Optional: **disconnect the Upstash Redis** store (`KV_*` / `REDIS_URL` env
   vars). The app does not use it.
7. Optional: delete the unused fork `rurahim/Game_Night_Dashboard`.

## 5. Credentials (where to find them, not the values)

| Secret | Where |
| --- | --- |
| Admin login | Username `admin`; password in the owner's private handoff copy and in Vercel env `ADMIN_PASSWORD` (only used when the account is first created; change it in-app afterwards) |
| Game API key | Vercel env `GAME_API_KEY` (sensitive); private handoff copy |
| Database | Vercel env `DATABASE_URL` (set by the Neon integration) |

Never commit secrets. Vercel stores them as sensitive env vars.

---

## 6. Deploying

- **Normal path:** open a PR into `main`, check the Vercel preview, merge.
  Vercel then builds `main` and promotes it to production by itself.
- **History:** before PR #1 was merged, production deployments were created by
  hand via the Vercel API from the old feature branch. Those are still in the
  deployment list as rollback candidates and are harmless.
- **After changing an env var:** redeploy (Vercel → Deployments → ⋯ → Redeploy).
- **Settings on the Vercel project:** framework none, output dir `public`, no build
  command, Node 22.x, **Vercel Authentication off** (so players can open the
  site without a Vercel account). Routing, function config and security headers
  are in `vercel.json`.
- Local check of the Vercel build: `npx vercel build` (needs a linked project).

---

## 7. Running and testing locally

```bash
npm install
ADMIN_USERNAME=admin ADMIN_PASSWORD=change-me npm start      # http://localhost:3000
npm test                                                      # 34 tests, embedded Postgres
TEST_DATABASE_URL=postgres://user@localhost:5432/postgres npm test   # against real Postgres
```

Without `DATABASE_URL` it uses an embedded Postgres (PGlite) in `data/pglite/`,
so there's nothing to install. Optional: `GAME_API_KEY=...` to enable the Game API locally.

---

## 8. Connecting the online game (documentation-phone)

Goal: when people finish a game on https://documentation-phone.vercel.app/, the
result is saved to the leaderboard automatically.

1. Admin → Games → add it as **Digital** (e.g. "Decarbonaize"). Use the same name in code.
2. In the game's (Next.js) codebase, add `examples/nextjs-game-night.ts` as `lib/game-night.ts`.
3. On the game's Vercel project, set server-side env vars:
   `GAME_NIGHT_URL=https://game-night-alihamzasworld.vercel.app` and `GAME_NIGHT_API_KEY=<GAME_API_KEY>`.
4. Where the game decides a match is over (server code only), call:
   ```ts
   await reportMatchToGameNight('Decarbonaize', `${room.id}-round-${room.round}`,
     room.players.map(p => ({ leaderboardName: p.name, rank: p.finalRank })));
   ```
5. **Open decision:** player names in the game must match registered
   leaderboard names. Simplest: players use their leaderboard name; optionally
   validate in the lobby with `listGameNightPlayers()`.

The game's code lives in its own repository and this still needs doing there.
`docs/CONNECT_ONLINE_GAME.md` has a paste-ready task for a Claude Code session
in that repo. Full API reference: `docs/GAME_API.md`.

---

## 9. Architecture

```
api/index.js          Vercel serverless entry (rewrites restore the /api/* path)
server.js             local / Docker entry
vercel.json           routing, function config, security headers (CSP, HSTS)
src/bootstrap.js      open DB, migrate, create admin, build Express app
src/config.js         RULES (seats, points, physical minimum) + env config
src/scoring.js        seat validation & points (pure, unit-tested)
src/db.js             pg (production) / PGlite (local, tests) + migrations (advisory lock)
src/store.js          all SQL: users, sessions, games, matches, adjustments, leaderboard, stats
src/auth.js           scrypt passwords, hashed session cookies, game-key check
src/routes/           public, auth, admin, integration (Game API), feedback (player questionnaire)
src/feedback-questions.js  loads docs/feedback/questions.json, validates answers
src/feedback-summary.js    aggregates check-ins and questionnaires for the results page
public/               vanilla JS SPA (no build step): app.js, styles.css, theme.js, vendor/qrcode.js
docs/GAME_API.md      developer guide for automatic scores
docs/feedback/        question set (JSON), printable PDF, results of the build
examples/             report-match.mjs (CLI), nextjs-game-night.ts (connector)
test/                 node:test, against PGlite or real Postgres
```

Key behaviours:
- Leaderboard ranking: points → 1st places → 2nd places → fewer games played → name.
  The API also returns rank movement since the last match, recent form, win
  streak and win rate.
- Editing or voiding a match recalculates everything (points are stored per seat).
- Rate limiting for login/register is stored in the DB (works across serverless instances).
- Security: CSRF via Origin check, strict CSP (no inline scripts/styles), HttpOnly/Secure cookies.

---

## 10. Design system

Matched to the reference site's design language (own brand "Game Night", not
the reference's logos):

- Montserrat 400–800; ink `#1e2933`, slate `#4c5b69`, mist `#f4f6f8`, line `#e2e8ed`
- Blue gradient `150deg #2c74c4 → #185aa2 → #0f4482`; yellow `#f5c935 → #e6b400 → #cc9e00`
- Big action buttons 84px / 30px radius with 56px round icon chips; choice
  cards with a blue selected ring; yellow focus ring; tri-colour striped footer
- **Dark mode:** token overrides in `styles.css`;
  `public/theme.js` applies the saved choice before paint; text on yellow is
  always `--on-yellow`
- Spacing scale: `--gap` / `--pad` (20px desktop, 14–16px phone)

---

## 11. Decisions made with the organisers

| Question | Decision |
| --- | --- |
| Physical games with < 4 people | Need ≥ 3 real players; empty seats last |
| How results get in | Physical: admin types them in. Online: automatic via Game API |
| Limit on two people farming | None beyond bot seats; admins can void or adjust |
| Admin account | `admin`, created from env on first start |
| Design | Match documentation-phone's look; add dark mode; minimise scrolling |

---

## 12. Known gaps and ideas

- No self-service password reset (admins reset passwords in Admin → Players).
- Physical-game results depend on an admin being present.
- Possible next steps: single sign-on between the online game and the
  leaderboard (no name matching); a per-event archive / reset for future evenings.
