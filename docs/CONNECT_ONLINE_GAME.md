# Connecting the online game to the leaderboard

This is the brief for whoever works in the **game's** repository (a person or a
Claude Code session). Paste the "Task" section into Claude Code there.

The leaderboard side is finished and live. Nothing needs changing in this repo
for the connection to work.

## What already exists on the leaderboard

- Production: https://game-night-alihamzasworld.vercel.app
- Game API is on. Full reference: `docs/GAME_API.md` in this repo.
- Shared secret: Vercel env var `GAME_API_KEY` on the `game-night` project
  (Settings, Environment Variables). Copy its value from there; it is not in git.
- Drop-in connector for a Next.js App Router game: `examples/nextjs-game-night.ts`.

## Before the evening (admin, in the leaderboard UI)

1. Log in as admin, open Admin, then Games, and add the online game as **Digital**.
   The name you choose is the `game` string the game must send (case-insensitive).
2. Players register on the leaderboard. Their registered name is what the game
   must send as the player name.

## Task (paste into Claude Code in the game repo)

```
Connect this game to the Game Night leaderboard so finished matches are scored automatically.

1. Copy the connector from the leaderboard repo
   (https://github.com/AliHamz10/Game_Night_Dashboard, file examples/nextjs-game-night.ts)
   into this repo as lib/game-night.ts. Do not edit its request format.
2. It reads two server-side env vars. Add them to .env.example with empty values,
   and tell me to set the real ones on this project's Vercel settings for
   Production and Preview:
     GAME_NIGHT_URL=https://game-night-alihamzasworld.vercel.app
     GAME_NIGHT_API_KEY=<value of GAME_API_KEY from the leaderboard's Vercel project>
   Never read these from a client component and never expose them with NEXT_PUBLIC_.
3. Find the single server-side place where a match is decided as finished
   (room closes, final ranks known). Call, from server code only:
     await reportMatchToGameNight('<game name as added in the leaderboard admin>',
       `${room.id}-round-${room.round}`,
       room.players.map(p => ({ leaderboardName: p.name, rank: p.finalRank })));
   The second argument must be stable and unique per match; retries with the same
   id are safe and never double count.
4. Log the result. If result.ok is false, log result.status and result.error and do
   not crash the game; the leaderboard admin can enter the match by hand.
5. Player names must match registered leaderboard names (case-insensitive).
   In the lobby, call listGameNightPlayers() from the connector and warn any
   player whose name is not registered, with a link to
   https://game-night-alihamzasworld.vercel.app/#/register
6. Add a test for the "match finished" handler that asserts reportMatchToGameNight
   is called once with the right game name, match id and ranks.
7. Open a pull request into this repo's default branch. Do not commit any key.
```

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
