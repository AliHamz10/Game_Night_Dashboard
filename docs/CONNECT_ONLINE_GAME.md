# Connecting the online game to the leaderboard

**Status (2026-11-30): the code on both sides is done.** The game is **Carbon
Dioxide Farm** (`documentation-phone` repo). It has `src/lib/game-night.ts`,
hooked into the single place an online match is persisted as finished,
reporting a full ranking (not just the winner) keyed by
`${sessionId}-${winnerSeq}`. What remains is operational, not code:

1. **Leaderboard admin:** Admin → Games → add a Digital game named exactly
   `Carbon Dioxide Farm`. Must match the string the game sends, case-insensitive.
2. **Rotate `GAME_API_KEY`** on this project's Vercel settings (the old value
   was exposed in chat) and redeploy.
3. **Set the game's env vars** on the `documentation-phone` Vercel project:
   `GAME_NIGHT_URL=https://game-night-alihamzasworld.vercel.app` and
   `GAME_NIGHT_API_KEY=<the new rotated key>`. Redeploy.
4. Players must register on the leaderboard with the **same name** they use to
   join the game (case-insensitive); an unmatched name is silently skipped
   (that seat just doesn't score), it does not fail the match.

## What already exists on the leaderboard

- Production: https://game-night-alihamzasworld.vercel.app
- Game API is on. Full reference: `docs/GAME_API.md` in this repo.
- Shared secret: Vercel env var `GAME_API_KEY` on the `game-night` project
  (Settings, Environment Variables). Copy its value from there; it is not in git.
- Generic drop-in connector for any other Next.js App Router game:
  `examples/nextjs-game-night.ts` (the one actually used by
  `documentation-phone` diverges slightly: it computes the full ranking from
  the game's own state instead of taking pre-computed ranks as an argument).

## Checking it works

After the game's PR is deployed, finish one real match. Within a second the
match appears on the leaderboard, the TV view, and each player's page. If it
does not:

| Symptom | Cause |
| --- | --- |
| `401` from the API | `GAME_NIGHT_API_KEY` on the game does not match `GAME_API_KEY` on the leaderboard, or the leaderboard was not redeployed after the key changed |
| `400 unknown game` | The game name sent differs from the name added under Admin, Games, or it was added as Physical instead of Digital |
| `400 unknown player` | A player's in-game name is not a registered leaderboard name |
| `503` | `GAME_API_KEY` is missing on the leaderboard's Vercel project |
