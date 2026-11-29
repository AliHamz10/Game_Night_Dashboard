'use strict';

const express = require('express');
const { ValidationError } = require('../scoring');
const { optionalText, requiredText, optionalDate } = require('./util');

/**
 * Machine-to-machine API for digital games to report finished matches.
 *
 *   GET  /api/integration/players   active player names (to validate input)
 *   GET  /api/integration/games     active games and their kind
 *   POST /api/integration/matches
 *   Authorization: Bearer <GAME_API_KEY>
 *   {
 *     "game": "Uno",                       // must exist and be active
 *     "externalId": "uno-room-42-round-3", // optional, makes retries safe
 *     "seats": [
 *       { "place": 1, "username": "ali" },
 *       { "place": 2, "bot": true },
 *       { "place": 3, "username": "sara" },
 *       { "place": 4, "bot": true }
 *     ]
 *   }
 *
 * If fewer than 4 seats are sent, the missing places are filled by bots, so
 * a game that only reports humans can never award 1st + 2nd to a 2-person
 * table unless those humans actually beat the bots.
 */
module.exports = function integrationRoutes({ store, auth }) {
  const r = express.Router();

  // Read-only lookups so a game can validate names before reporting.
  r.get('/players', auth.requireGameKey, async (_req, res) => {
    const users = await store.listUsers();
    res.json({ players: users.filter((u) => u.isActive).map((u) => ({ username: u.username })) });
  });

  r.get('/games', auth.requireGameKey, async (_req, res) => {
    const games = await store.listGames();
    res.json({ games: games.map((g) => ({ name: g.name, kind: g.kind })) });
  });

  r.post('/matches', auth.requireGameKey, async (req, res) => {
    const body = req.body || {};
    const gameName = requiredText(body.game, { max: 60, field: 'game' });
    const game = await store.getGameByName(gameName);
    if (!game) throw new ValidationError(`Unknown game "${gameName}". An admin must add it first.`);
    // Physical (table) games are always entered by an admin; only online games report automatically.
    if (game.kind !== 'digital') {
      throw new ValidationError(`"${game.name}" is a physical game. Its results are entered by an admin, not the Game API.`);
    }
    if (!Array.isArray(body.seats)) throw new ValidationError('seats must be an array.');

    const seats = [];
    for (const s of body.seats) {
      if (s?.bot === true) { seats.push({ place: s.place, bot: true }); continue; }
      const name = String(s?.username ?? '').trim();
      if (!name) throw new ValidationError('Each seat needs a username or "bot": true.');
      const user = await store.getUserByUsername(name);
      if (!user) throw new ValidationError(`Unknown player "${name}".`);
      seats.push({ place: s.place, userId: user.id });
    }

    const { match, duplicate } = await store.createMatch(null, {
      gameId: game.id,
      seats,
      notes: optionalText(body.notes, { max: 500, field: 'notes' }) ?? '',
      playedAt: optionalDate(body.playedAt),
      source: 'integration',
      externalId: optionalText(body.externalId, { max: 120, field: 'externalId' }) || null,
      fillWithBots: true,
    });
    res.status(duplicate ? 200 : 201).json({ match, duplicate });
  });

  return r;
};
