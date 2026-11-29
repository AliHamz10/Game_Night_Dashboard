# Game Night Dashboard: handoff

Everything a new owner (person or Claude session) needs to continue this
project. Secrets are **not** in this file. They're in a private copy held by the
project owner, and on Vercel as environment variables.

_Last updated: 29 Nov 2026_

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

**Live site:** https://game-night-alihamzasworld.vercel.app

---

## 2. Where everything lives

| Thing | Location |
| --- | --- |
| GitHub repo | `AliHamz10/Game_Night_Dashboard` (owner: AliHamz10) |
| Working branch (repo default) | `claude/admiring-meitner-gzgv8m` |
| `main` | Only an empty "Initial commit" (`01b542f`); no code yet |
| Pull request | AliHamz10/Game_Night_Dashboard#1: branch → `main`, open, draft, mergeable |
| Vercel team | "my gateaway", slug `alihamzasworld`, id `team_hjkrGWSheHAoqXsCe8zUA5Lo` |
| Vercel project | `game-night`, id `prj_Sj4vngU080NbZjg8ahImEDpXKSdH` |
| Database | Neon Postgres (Vercel Marketplace), store `store_x0m4vYzKel9YuaRV`, connected to `game-night` |
| Fork (unused) | `rurahim/Game_Night_Dashboard`, created during a failed push workaround; can be deleted |
| Reference design | https://documentation-phone.vercel.app/ (also the online game to connect, see §8) |

---

## 3. Current state: what's live vs. what's waiting

### Live in production (commit `1682876`)
Deployment `dpl_BNtFAcZszBQxtKiqPdfJLdupXBEp`, deployed manually via the
Vercel API (not by git; see §6):

- Full app with the light design matched to the reference site
- Neon database connected; tables created; admin account `admin` created
- `GAME_API_KEY` set, so automatic match reporting (`POST /api/integration/matches`) **works now**

### Committed locally but **NOT on GitHub yet** (4 commits)
GitHub refused pushes from the previous session's account (`rurahim` has no
write access to the repo). These exist only as a patch file:

| Commit | Content |
| --- | --- |
| `809d6b9` | **Dark mode** (follows OS + toggle), denser layout (leaderboard −33% height on phones), consistent spacing scale |
| `18ba1bd` | **Game API upgrades:** refuses physical games; `GET /api/integration/players` and `/games`; admin "Automatic scores" card; `docs/GAME_API.md`; `examples/report-match.mjs` |
| `beffc8d` | `examples/nextjs-game-night.ts`, a drop-in connector for the online game |
| (latest) | This `HANDOFF.md` |

**Patch file:** `game-night-unpushed.patch` (sent to the owner). Apply it on
top of `origin/claude/admiring-meitner-gzgv8m` (at `1682876`):

```bash
git checkout claude/admiring-meitner-gzgv8m
git pull
git am game-night-unpushed.patch
git push
```

---

## 4. First things to do (in order)

1. **Fix GitHub write access.** Either:
   - Ali adds the new account as a collaborator with **Write** (repo
     Settings → Collaborators), or
   - Ali applies the patch and pushes himself.
2. **Push the 4 commits** (patch above).
3. **Merge PR #1 into `main`** (mark "Ready for review", then "Merge").
4. **Vercel production branch:** the project's production branch is `main`.
   After the merge, every push to `main` auto-deploys production. Pushes to
   other branches create preview deployments only.
5. **Change the admin password** in the app (Account page) after first login.
6. **Rotate `GAME_API_KEY`.** It was shared in chat. Generate a new one, update
   it on Vercel (sensitive env var) and in the online game, then redeploy both.
7. Optional: **disconnect the Upstash Redis** store from the project (it got
   attached by accident; the app doesn't use it).
8. Optional: delete the unused fork `rurahim/Game_Night_Dashboard`.

---

## 5. Credentials (where to find them, not the values)

| Secret | Where |
| --- | --- |
| Admin login | Username `admin`; password in the owner's private handoff copy and in Vercel env `ADMIN_PASSWORD` (only used when the account is first created; change it in-app afterwards) |
| Game API key | Vercel env `GAME_API_KEY` (sensitive); private handoff copy |
| Database | Vercel env `DATABASE_URL` (set by the Neon integration) |

Never commit secrets. Vercel stores them as sensitive env vars.

---

## 6. Deploying

- **Normal path (after PR #1 is merged):** push to `main`, and Vercel deploys production.
- **What was done so far:** production deployments were created via the Vercel
  API/MCP with `gitSource` = this repo + branch `claude/admiring-meitner-gzgv8m`,
  `target: production`, because `main` was empty.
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

The game's code was **not** available in the previous session, so this still
needs doing in the game's repo. Full API reference: `docs/GAME_API.md`.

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
src/routes/           public, auth, admin, integration (Game API)
public/               vanilla JS SPA (no build step): app.js, styles.css, theme.js, vendor/qrcode.js
docs/GAME_API.md      developer guide for automatic scores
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
- **Dark mode** (in the unpushed commits): token overrides in `styles.css`;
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
