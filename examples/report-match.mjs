#!/usr/bin/env node
// Report a finished match to the Game Night leaderboard.
//
//   GAME_API_KEY=... node examples/report-match.mjs "<game>" <1st> <2nd> [3rd] [4th]
//
// Use "bot" for a bot seat; missing places are filled with bots by the server.
// Optional: GAME_NIGHT_URL (defaults to the production site), MATCH_ID.

const base = process.env.GAME_NIGHT_URL || 'https://game-night-alihamzasworld.vercel.app';
const key = process.env.GAME_API_KEY;
const [game, ...finishers] = process.argv.slice(2);

if (!key || !game || finishers.length === 0) {
  console.error('Usage: GAME_API_KEY=... node examples/report-match.mjs "<game>" <1st> <2nd> [3rd] [4th]');
  process.exit(1);
}

const seats = finishers.slice(0, 4).map((name, i) =>
  name.toLowerCase() === 'bot' ? { place: i + 1, bot: true } : { place: i + 1, username: name }
);

const body = {
  game,
  // Stable id per match makes retries safe. Use your room/round id in a real game.
  externalId: process.env.MATCH_ID || `${game}-${Date.now()}`,
  seats,
};

async function report(attempt = 1) {
  try {
    const res = await fetch(`${base}/api/integration/matches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
    const winners = data.match.seats.filter((s) => s.points > 0).map((s) => `${s.username} +${s.points}`);
    console.log(`${data.duplicate ? 'Already recorded' : 'Recorded'} match #${data.match.id}: ${winners.join(', ') || 'no points'}`);
  } catch (err) {
    // Retry network/server errors with the same externalId; don't retry 4xx.
    if ((!err.status || err.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, attempt * 1000));
      return report(attempt + 1);
    }
    console.error(`Failed: ${err.message}`);
    process.exit(1);
  }
}

report();
