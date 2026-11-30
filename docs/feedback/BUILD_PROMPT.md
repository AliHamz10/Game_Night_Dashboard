# Build prompt: feedback in the Game Night dashboard

> Status: implemented. This is the spec the feature was built from; see `README.md` in this folder for how to use it.

Paste everything below the line into Claude Code inside this repository
(`AliHamz10/Game_Night_Dashboard`, branch off `main`). The question set it
refers to is `docs/feedback/questions.json`, already in the repo. The printable
version is `docs/feedback/game-night-feedback-questionnaire.pdf`.

---

Add player feedback to the Game Night dashboard. Read `CLAUDE.md` and `HANDOFF.md` first and follow the existing architecture exactly: Express 5 app in `src/`, all SQL in `src/store.js`, migrations appended to the `MIGRATIONS` array in `src/db.js` (never edit an existing migration), vanilla JS single-page app in `public/app.js` with hash routes, styles only in `public/styles.css` using the existing tokens and dark-mode overrides, strict CSP (no inline scripts or styles, no external scripts), tests in `test/api.test.js` with `node:test` against PGlite. Everything an admin does goes through the audit log like the other admin actions.

The question set is the file `docs/feedback/questions.json`. Load it on the server from a new module `src/feedback-questions.js` that reads and validates that JSON once at startup, and serve it to the client; do not duplicate the questions in the front end. Every question has an `id`, a `type` (`text`, `single`, `rating` 1 to 5, `nps` 0 to 10, `likert` 1 to 5 using the `scale5` labels), optional `options`, and sections may carry `showIf` ({ questionId: [allowed answers] }). The JSON has two parts: `quick` and `sections`.

There are two feedback flows. Build both.

## Flow 1: quick check-in while recording a match (the important one)

When an admin records a match in Admin, Record match, they are standing at the table with the players. Right after the match is saved, show a "Ask the table" step on the same screen, before returning to the matches list:

- One tab or column per real player in the match, in seat order. Bots are skipped. Show the player's name and place.
- The six `quick` questions, as big tap targets: 1 to 5 as five large buttons, single-choice options as chips, and a single-line text box for "one thing you would change". Everything is optional. A "Skip player" and a "Skip all" button must always be visible; skipping never blocks the admin.
- Save all players in one request. Saving again for the same match and player overwrites (upsert), so an admin can correct an answer.
- The same panel must be reachable later from a match's row in Admin, Matches (a "Feedback" action), including for digital matches that arrived through the Game API, so the admin can ask players afterwards. Show a small badge on match rows that already have feedback.
- Voiding a match keeps its feedback but excludes it from the summary.

Storage: table `match_feedback` with `id`, `match_id` (FK to matches, on delete cascade), `user_id` (FK to users), `answers` JSONB keyed by question id, `asked_by` (admin user id), `created_at`, `updated_at`, unique on `(match_id, user_id)`. Validate server side that the user was a real seat in that match and that every answer is valid for its question type and options; reject anything else with 400 and a message that names the question.

API, under the admin router (`src/routes/admin.js`): `GET /api/admin/matches/:id/feedback` returns existing answers per player; `PUT /api/admin/matches/:id/feedback` takes `{ players: [{ userId, answers }] }` and upserts.

## Flow 2: end-of-night questionnaire that players fill in on their phone

- New page `#/feedback`. Logged-in players only (link from the home screen as a big button when feedback is open, from the player page, and from the footer). If feedback is closed, the page says so politely.
- Render the `sections` from the JSON one section at a time with a progress indicator ("3 of 9"). Respect `showIf`: sections for the physical version, the digital version and the comparison only appear when the "Which versions did you play" answer matches. Save progress to `localStorage` after every change so a refresh does not lose answers; clear it after submit.
- One response per player. Submitting again replaces the previous one and says "Updated". Everything is optional except the "which versions did you play" question. Show a thank-you with a link back to the leaderboard.
- Admin setting `feedback_open` (default off) next to the existing registration toggle in Admin, Settings, and in the setup checklist. Keep the CSP: no inline handlers.

Storage: table `feedback_responses` with `id`, `user_id` unique (FK users, on delete cascade), `answers` JSONB, `created_at`, `updated_at`. Same server-side validation as above, against the `sections` questions.

API: `GET /api/feedback/questions` (public, returns the JSON plus `open`), `GET /api/feedback/mine` and `PUT /api/feedback` (logged in; 403 when closed). Rate limit `PUT /api/feedback` with the existing DB-backed rate limiter.

## Admin results page

New page `#/admin/feedback` with a link in the admin portal:

- Top cards: number of check-ins and number of questionnaires; average fun; average rules clarity; NPS computed properly (promoters 9 to 10 minus detractors 0 to 6, as a percentage); share who would play again.
- Breakdowns of the quick check-in by game and by version (physical versus digital): a small table with count, average fun, average clarity, share "too long", share with a problem. This is the comparison the organisers care about most.
- For every rating, likert and nps question, a horizontal distribution bar built from plain divs (no chart library, no inline styles: set widths through a `style` attribute is not allowed by the CSP, so use CSS custom properties set via `element.style.setProperty` from JS, which is allowed, or data attributes with a fixed set of width classes).
- All free-text answers listed per question, newest first, with the player name, the game and the version for check-ins.
- Two CSV exports: `GET /api/admin/feedback/checkins.csv` (one row per player per match, with match id, game, version, place, and one column per quick question) and `GET /api/admin/feedback/responses.csv` (one row per player, one column per question). Use the same CSV escaping as the existing export.
- A "Reset all feedback" button behind a confirm dialog, audit-logged, for the next test evening.

## Front end details

- Match the existing design: big action buttons for 1 to 5 answers, choice cards with the blue selected ring for options, the yellow focus ring, Montserrat, and the dark-mode tokens. Rating buttons need a minimum 44px tap target on phones.
- Keyboard accessible: options are real `<button type="button" aria-pressed>` elements, text answers are `<input>` or `<textarea>` with labels.
- All strings from the JSON go through the existing `esc()` helper.

## Tests (add to `test/api.test.js`)

1. Quick check-in: record a physical match with 3 real players and a bot, PUT feedback for two of them, GET returns them; PUT for the bot seat or a user not in the match returns 400; PUT with an invalid option returns 400 naming the question; a second PUT for the same player overwrites.
2. Questionnaire: PUT returns 403 while closed; after the admin opens it, PUT succeeds, GET mine returns it, a second PUT replaces it; answers for a hidden section are accepted but ignored in the summary.
3. Summary: averages, NPS and the per-game/per-version breakdown are correct for a small fixture; voided matches are excluded.
4. Both CSV exports have the expected header row and one data row per entry.
5. Non-admin requests to every admin feedback endpoint return 403.

Run `npm test` until everything passes, then run the app locally and walk through: record a match, answer the check-in for two players, skip one, open the match again and change an answer, open feedback as a player, submit, view the admin results and download both CSVs. Open a pull request into `main` with before/after screenshots of the check-in step and the results page. Do not commit secrets.
