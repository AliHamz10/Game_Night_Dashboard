'use strict';

const express = require('express');
const { parseId } = require('./util');

/** Endpoints anyone can read: leaderboard, recent results, player pages. */
module.exports = function publicRoutes({ store, rules, config }) {
  const r = express.Router();

  r.get('/meta', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      rules,
      ...(await store.getSettings()),
      gameApiEnabled: !!config.gameApiKey,
      user: req.user ? store.publicUser(req.user) : null,
    });
  });

  r.get('/leaderboard', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const [leaderboard, stats] = await Promise.all([store.leaderboardDetailed(), store.stats()]);
    res.json({
      leaderboard,
      stats: {
        players: stats.players,
        matches: stats.matches,
        gamesPlayed: stats.games_played,
        pointsAwarded: stats.points_awarded,
      },
      updatedAt: new Date().toISOString(),
    });
  });

  r.get('/matches/recent', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    res.json({ matches: await store.listMatches({ limit }) });
  });

  r.get('/players/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(await store.playerProfile(parseId(req.params.id)));
  });

  return r;
};
