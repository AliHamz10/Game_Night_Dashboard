'use strict';

const express = require('express');
const { hashPassword, validatePassword, validateUsername } = require('../auth');
const { ValidationError } = require('../scoring');
const { parseId, optionalText, requiredText, optionalDate, optionalBool } = require('./util');

function parseKind(kind, { required }) {
  if (kind === undefined && !required) return undefined;
  if (kind !== 'digital' && kind !== 'physical') throw new ValidationError('Kind must be "digital" or "physical".');
  return kind;
}

/** Seats from the admin form: [{ place, userId }] where userId null = bot. */
function parseAdminSeats(seats) {
  if (!Array.isArray(seats)) throw new ValidationError('Seats are required.');
  return seats.map((s) => ({
    place: s?.place,
    userId: s?.userId === null || s?.userId === undefined || s?.userId === '' ? null : s.userId,
    bot: s?.userId === null || s?.userId === undefined || s?.userId === '',
  }));
}

function csvCell(v) {
  const s = String(v ?? '');
  // Neutralise spreadsheet formula injection and quote everything.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Everything under /api/admin. Mounted behind requireAdmin. */
module.exports = function adminRoutes({ store }) {
  const r = express.Router();
  const actor = (req) => req.user.id;

  // ------------------------------------------------------------- players
  r.get('/users', (_req, res) => res.json({ users: store.listUsers() }));

  r.post('/users', (req, res) => {
    const username = validateUsername(req.body?.username);
    const password = validatePassword(req.body?.password);
    const user = store.createUser({ username, passwordHash: hashPassword(password), isAdmin: req.body?.isAdmin === true });
    store.audit(actor(req), 'user.create', { userId: user.id, username, isAdmin: !!user.is_admin });
    res.status(201).json({ user: store.publicUser(user) });
  });

  r.patch('/users/:id', (req, res) => {
    const body = req.body || {};
    const user = store.updateUser(actor(req), parseId(req.params.id), {
      isAdmin: optionalBool(body.isAdmin),
      isActive: optionalBool(body.isActive),
      username: body.username !== undefined ? validateUsername(body.username) : undefined,
      passwordHash: body.password !== undefined ? hashPassword(validatePassword(body.password)) : undefined,
    });
    res.json({ user });
  });

  // --------------------------------------------------------------- games
  r.get('/games', (_req, res) => res.json({ games: store.listGames({ includeInactive: true }) }));

  r.post('/games', (req, res) => {
    const game = store.createGame(actor(req), {
      name: requiredText(req.body?.name, { max: 60, field: 'Game name' }),
      kind: parseKind(req.body?.kind, { required: true }),
    });
    res.status(201).json({ game });
  });

  r.patch('/games/:id', (req, res) => {
    const body = req.body || {};
    const game = store.updateGame(actor(req), parseId(req.params.id), {
      name: body.name !== undefined ? requiredText(body.name, { max: 60, field: 'Game name' }) : undefined,
      kind: parseKind(body.kind, { required: false }),
      isActive: optionalBool(body.isActive),
    });
    res.json({ game });
  });

  // ------------------------------------------------------------- matches
  r.get('/matches', (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    res.json({ matches: store.listMatches({ limit, includeVoided: true }) });
  });

  r.post('/matches', (req, res) => {
    const body = req.body || {};
    const { match } = store.createMatch(actor(req), {
      gameId: parseId(body.gameId),
      seats: parseAdminSeats(body.seats),
      notes: optionalText(body.notes, { max: 500, field: 'Notes' }) ?? '',
      playedAt: optionalDate(body.playedAt),
      source: 'admin',
    });
    res.status(201).json({ match });
  });

  r.put('/matches/:id', (req, res) => {
    const body = req.body || {};
    const match = store.updateMatch(actor(req), parseId(req.params.id), {
      gameId: body.gameId !== undefined ? parseId(body.gameId) : undefined,
      seats: body.seats !== undefined ? parseAdminSeats(body.seats) : undefined,
      notes: optionalText(body.notes, { max: 500, field: 'Notes' }),
      playedAt: optionalDate(body.playedAt),
    });
    res.json({ match });
  });

  r.post('/matches/:id/void', (req, res) => {
    const reason = optionalText(req.body?.reason, { max: 200, field: 'Reason' }) ?? '';
    res.json({ match: store.setMatchVoided(actor(req), parseId(req.params.id), true, reason) });
  });

  r.post('/matches/:id/restore', (req, res) => {
    res.json({ match: store.setMatchVoided(actor(req), parseId(req.params.id), false) });
  });

  // --------------------------------------------------------- adjustments
  r.get('/adjustments', (_req, res) => res.json({ adjustments: store.listAdjustments() }));

  r.post('/adjustments', (req, res) => {
    const points = Number(req.body?.points);
    if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 1000) {
      throw new ValidationError('Points must be a whole number between -1000 and 1000 (not 0).');
    }
    const adjustment = store.createAdjustment(actor(req), {
      userId: parseId(req.body?.userId),
      points,
      reason: requiredText(req.body?.reason, { max: 200, field: 'Reason' }),
    });
    res.status(201).json({ adjustment });
  });

  r.post('/adjustments/:id/void', (req, res) => {
    res.json({ adjustment: store.setAdjustmentVoided(actor(req), parseId(req.params.id), true) });
  });

  r.post('/adjustments/:id/restore', (req, res) => {
    res.json({ adjustment: store.setAdjustmentVoided(actor(req), parseId(req.params.id), false) });
  });

  // ------------------------------------------------------ settings/audit
  r.get('/settings', (_req, res) => res.json({ settings: store.getSettings() }));

  r.patch('/settings', (req, res) => {
    res.json({ settings: store.updateSettings(actor(req), { registrationOpen: optionalBool(req.body?.registrationOpen) }) });
  });

  r.get('/audit', (_req, res) => res.json({ entries: store.listAudit(300) }));

  r.get('/export/leaderboard.csv', (_req, res) => {
    const header = ['Rank', 'Player', 'Points', 'Match points', 'Adjustments', 'Played', '1st', '2nd', '3rd', '4th'];
    const lines = [header.map(csvCell).join(',')];
    for (const row of store.leaderboard()) {
      lines.push([row.rank, row.username, row.points, row.matchPoints, row.adjustmentPoints, row.played,
        row.firsts, row.seconds, row.thirds, row.fourths].map(csvCell).join(','));
    }
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="leaderboard.csv"');
    res.send(lines.join('\n') + '\n');
  });

  return r;
};
