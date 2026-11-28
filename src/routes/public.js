'use strict';

const express = require('express');
const { parseId } = require('./util');

/** Endpoints anyone can read: leaderboard, recent results, player pages. */
module.exports = function publicRoutes({ store, rules }) {
  const r = express.Router();

  r.get('/meta', (req, res) => {
    res.json({
      rules,
      registrationOpen: store.getSettings().registrationOpen,
      user: req.user ? store.publicUser(req.user) : null,
    });
  });

  r.get('/leaderboard', (_req, res) => {
    res.json({ leaderboard: store.leaderboard(), updatedAt: new Date().toISOString() });
  });

  r.get('/matches/recent', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    res.json({ matches: store.listMatches({ limit }) });
  });

  r.get('/players/:id', (req, res) => {
    res.json(store.playerProfile(parseId(req.params.id)));
  });

  return r;
};
