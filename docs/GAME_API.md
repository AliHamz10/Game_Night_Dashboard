# Game API: automatic scores for online games

Online games can send each finished match to the leaderboard themselves. The
result shows up on the board, the TV screen and the player pages right away,
with no admin typing anything.

- **Base URL:** `https://game-night-alihamzasworld.vercel.app`
- **Auth:** every request sends `Authorization: Bearer <GAME_API_KEY>`.
  The key is a shared secret stored on the server (Vercel env var
  `GAME_API_KEY`). Keep it on your game **server**; never ship it inside a
  browser or mobile client, or players could post fake results.
- Responses are JSON. Errors look like `{ "error": "message" }`.

**Who enters what:** online (digital) games report automatically through this
API. Physical table games are entered by an admin in **Admin → Record match**;
the API refuses them. Admins can still type in a digital result by hand if a
game's reporting ever fails.

## Before the evening

1. An admin adds the game under **Admin → Games** as **Digital**. Its name is
   what you send as `game` (case-insensitive).
2. Players register on the site. Their name is what you send as `username`
   (case-insensitive).

## Endpoints

### `POST /api/integration/matches`: report a finished match

```json
{
  "game": "Mario Kart",
  "externalId": "room-7-round-2",
  "seats": [
    { "place": 1, "username": "Sara" },
    { "place": 2, "bot": true },
    { "place": 3, "username": "Ali" }
  ],
  "playedAt": "2026-11-28T20:15:00Z",
  "notes": "optional"
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `game` | yes | Name of a game added by an admin |
| `seats` | yes | Up to 4 entries: `{ place, username }` for a person, `{ place, bot: true }` for a bot |
| `externalId` | recommended | Your unique id for this match. Sending it again returns the original instead of counting twice, so retries are safe |
| `playedAt` | no | ISO timestamp; defaults to now |
| `notes` | no | Up to 500 characters |

Rules the server enforces (same as for admins):

- Every match has **4 seats**; any place you don't send becomes a **bot**.
  Bots never score, so two people can't farm 1st + 2nd by playing alone.
- Places 1–4, each used once; a person appears at most once; **at least 2 real
  people** (one person against bots is rejected with 400 and does not count).
- Points: 1st = 2, 2nd = 1, 3rd/4th = 0.

Responses:

| Status | Meaning |
| --- | --- |
| `201` | Recorded. Body: `{ match, duplicate: false }` |
| `200` | Already recorded with this `externalId`. Body: `{ match, duplicate: true }` |
| `400` | Invalid data, unknown game or player, or a physical game (message says which) |
| `401` | Missing or wrong key |
| `503` | Game API switched off on the server (no `GAME_API_KEY`) |

### `GET /api/integration/players`: registered players

`{ "players": [ { "username": "Sara" }, ... ] }`. Use it to map your in-game
accounts to leaderboard names, or to warn a player who isn't registered yet.

### `GET /api/integration/games`: active games

`{ "games": [ { "name": "Mario Kart", "kind": "digital" }, ... ] }`

## Examples

curl:

```bash
curl -X POST https://game-night-alihamzasworld.vercel.app/api/integration/matches \
  -H "Authorization: Bearer $GAME_API_KEY" -H "Content-Type: application/json" \
  -d '{"game":"Mario Kart","externalId":"room-7-round-2","seats":[{"place":1,"username":"Sara"},{"place":3,"username":"Ali"}]}'
```

Node.js (18+): see [`examples/report-match.mjs`](../examples/report-match.mjs).

Next.js game (App Router): drop [`examples/nextjs-game-night.ts`](../examples/nextjs-game-night.ts)
into the game, set `GAME_NIGHT_URL` and `GAME_NIGHT_API_KEY` as server-side env vars on the
game's Vercel project, and call `reportMatchToGameNight(game, matchId, players)` from server
code when a match ends.

```bash
GAME_API_KEY=... node examples/report-match.mjs "Mario Kart" Sara bot Ali
```

## Good practice

- Report from your game server when the match ends, with a stable
  `externalId` (room id + round number). On a network error, retry with
  the same `externalId`.
- If a player isn't registered, `400` tells you the name. Ask them to sign up,
  or record the match with that seat as a bot.
- Mistakes can be fixed by an admin under **Admin → Matches** (edit or void).
  Results from the API are labelled "game API" there and in the activity log.
