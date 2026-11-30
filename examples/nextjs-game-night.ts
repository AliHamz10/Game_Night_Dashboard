/**
 * Game Night leaderboard connector for a Next.js game (App Router).
 *
 * Drop this file into the GAME's codebase (e.g. `lib/game-night.ts`), set two
 * server-side environment variables on the game's Vercel project, and call
 * `reportMatchToGameNight()` from server code when a match ends.
 *
 *   GAME_NIGHT_URL=https://game-night-alihamzasworld.vercel.app
 *   GAME_NIGHT_API_KEY=<the GAME_API_KEY of the leaderboard>
 *
 * Never import this from a client component: the key must stay on the server,
 * otherwise players could read it and post fake results.
 */
import 'server-only';

export type FinishedPlayer = {
  /** Name the player registered with on the leaderboard (case-insensitive). */
  leaderboardName: string;
  /** Final rank in your game: 1 = winner. Ties: give each player a distinct rank. */
  rank: number;
};

export type ReportResult =
  | { ok: true; duplicate: boolean; points: Record<string, number> }
  | { ok: false; status: number; error: string };

const LEADERBOARD_SEATS = 4;

/**
 * Sends one finished match to the leaderboard.
 *
 * @param game     Name of the game exactly as an admin added it under
 *                 Admin → Games (type: Digital), e.g. "Carbon Dioxide Farm".
 * @param matchId  Stable, unique id for this match (e.g. your room id + round).
 *                 Retrying with the same id never counts twice.
 * @param players  Everyone who finished, with their rank.
 */
export async function reportMatchToGameNight(
  game: string,
  matchId: string,
  players: FinishedPlayer[],
): Promise<ReportResult> {
  const base = process.env.GAME_NIGHT_URL;
  const key = process.env.GAME_NIGHT_API_KEY;
  if (!base || !key) return { ok: false, status: 0, error: 'GAME_NIGHT_URL / GAME_NIGHT_API_KEY not set' };

  // The leaderboard scores places 1–4 (1st = 2 pts, 2nd = 1 pt). Keep the best
  // four ranks; empty places are filled with bots by the leaderboard.
  const seats = [...players]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, LEADERBOARD_SEATS)
    .map((p, i) => ({ place: i + 1, username: p.leaderboardName }));

  const body = JSON.stringify({ game, externalId: matchId, seats });

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${base}/api/integration/matches`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body,
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const points: Record<string, number> = {};
        for (const s of data.match?.seats ?? []) if (!s.isBot) points[s.username] = s.points;
        return { ok: true, duplicate: !!data.duplicate, points };
      }
      // 4xx = bad data (unknown player/game) or bad key: retrying won't help.
      if (res.status < 500) return { ok: false, status: res.status, error: data.error ?? res.statusText };
    } catch {
      // network error: fall through and retry
    }
    await new Promise((r) => setTimeout(r, attempt * 1000));
  }
  return { ok: false, status: 503, error: 'Leaderboard unreachable after 3 attempts' };
}

/** Optional: check names before a match starts (e.g. in your lobby). */
export async function listGameNightPlayers(): Promise<string[]> {
  const res = await fetch(`${process.env.GAME_NIGHT_URL}/api/integration/players`, {
    headers: { Authorization: `Bearer ${process.env.GAME_NIGHT_API_KEY}` },
    cache: 'no-store',
  });
  if (!res.ok) return [];
  const data = await res.json();
  return data.players.map((p: { username: string }) => p.username);
}

/* ---------------------------------------------------------------------------
 * Example: call it where your game decides the match is over, e.g. in a
 * route handler `app/api/rooms/[roomId]/finish/route.ts`:
 *
 *   import { reportMatchToGameNight } from '@/lib/game-night';
 *
 *   export async function POST(_req: Request, { params }: { params: { roomId: string } }) {
 *     const room = await loadRoom(params.roomId);            // your own code
 *     const result = await reportMatchToGameNight(
 *       'Carbon Dioxide Farm',
 *       `${room.id}-round-${room.round}`,
 *       room.players.map((p) => ({ leaderboardName: p.name, rank: p.finalRank })),
 *     );
 *     if (!result.ok) console.error('Leaderboard report failed:', result.error);
 *     return Response.json({ saved: result.ok });
 *   }
 * ------------------------------------------------------------------------- */
