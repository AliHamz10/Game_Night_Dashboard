'use strict';

const express = require('express');
const { hashPassword, validatePassword, validateUsername } = require('../auth');
const { ValidationError } = require('../scoring');
const { parseId, optionalText, requiredText, optionalDate, optionalBool } = require('./util');
const { QUICK, PREGAME, SECTIONS, SECTION_QUESTIONS, validateAnswers } = require('../feedback-questions');
const { summarize } = require('../feedback-summary');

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

/** The online game's address: an absolute http(s) URL, nothing else (it becomes a link and a QR code). */
function parseGameUrl(value) {
  const text = requiredText(value, { max: 300, field: 'Game link' });
  let url;
  try { url = new URL(text); } catch { throw new ValidationError('Game link must be a full address, e.g. https://example.com'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ValidationError('Game link must start with https://');
  return url.toString();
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
  r.get('/users', async (_req, res) => res.json({ users: await store.listUsers() }));

  r.post('/users', async (req, res) => {
    const username = validateUsername(req.body?.username);
    const password = validatePassword(req.body?.password);
    const user = await store.createUser({ username, passwordHash: hashPassword(password), isAdmin: req.body?.isAdmin === true });
    await store.audit(actor(req), 'user.create', { userId: user.id, username, isAdmin: !!user.is_admin });
    res.status(201).json({ user: store.publicUser(user) });
  });

  r.patch('/users/:id', async (req, res) => {
    const body = req.body || {};
    const user = await store.updateUser(actor(req), parseId(req.params.id), {
      isAdmin: optionalBool(body.isAdmin),
      isActive: optionalBool(body.isActive),
      username: body.username !== undefined ? validateUsername(body.username) : undefined,
      passwordHash: body.password !== undefined ? hashPassword(validatePassword(body.password)) : undefined,
    });
    res.json({ user });
  });

  // --------------------------------------------------------------- games
  r.get('/games', async (_req, res) => res.json({ games: await store.listGames({ includeInactive: true }) }));

  r.post('/games', async (req, res) => {
    const game = await store.createGame(actor(req), {
      name: requiredText(req.body?.name, { max: 60, field: 'Game name' }),
      kind: parseKind(req.body?.kind, { required: true }),
    });
    res.status(201).json({ game });
  });

  r.patch('/games/:id', async (req, res) => {
    const body = req.body || {};
    const game = await store.updateGame(actor(req), parseId(req.params.id), {
      name: body.name !== undefined ? requiredText(body.name, { max: 60, field: 'Game name' }) : undefined,
      kind: parseKind(body.kind, { required: false }),
      isActive: optionalBool(body.isActive),
    });
    res.json({ game });
  });

  // ------------------------------------------------------------- matches
  r.get('/matches', async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    res.json({ matches: await store.listMatches({ limit, includeVoided: true }) });
  });

  r.post('/matches', async (req, res) => {
    const body = req.body || {};
    const { match } = await store.createMatch(actor(req), {
      gameId: parseId(body.gameId),
      seats: parseAdminSeats(body.seats),
      notes: optionalText(body.notes, { max: 500, field: 'Notes' }) ?? '',
      playedAt: optionalDate(body.playedAt),
      source: 'admin',
    });
    res.status(201).json({ match });
  });

  r.put('/matches/:id', async (req, res) => {
    const body = req.body || {};
    const match = await store.updateMatch(actor(req), parseId(req.params.id), {
      gameId: body.gameId !== undefined ? parseId(body.gameId) : undefined,
      seats: body.seats !== undefined ? parseAdminSeats(body.seats) : undefined,
      notes: optionalText(body.notes, { max: 500, field: 'Notes' }),
      playedAt: optionalDate(body.playedAt),
    });
    res.json({ match });
  });

  r.post('/matches/:id/void', async (req, res) => {
    const reason = optionalText(req.body?.reason, { max: 200, field: 'Reason' }) ?? '';
    res.json({ match: await store.setMatchVoided(actor(req), parseId(req.params.id), true, reason) });
  });

  r.post('/matches/:id/restore', async (req, res) => {
    res.json({ match: await store.setMatchVoided(actor(req), parseId(req.params.id), false) });
  });

  // ------------------------------------------------------------ feedback
  // Quick check-in: asked at the table while a match is recorded.
  r.get('/matches/:id/feedback', async (req, res) => {
    const id = parseId(req.params.id);
    const match = await store.getMatch(id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    res.json({ match, feedback: await store.getMatchFeedback(id), questions: QUICK });
  });

  r.put('/matches/:id/feedback', async (req, res) => {
    const players = req.body?.players;
    if (!Array.isArray(players) || players.length === 0) throw new ValidationError('Send at least one player.');
    if (players.length > 8) throw new ValidationError('Too many players.');
    const seen = new Set();
    const clean = players.map((p) => {
      const userId = parseId(p?.userId);
      if (seen.has(userId)) throw new ValidationError('A player is listed twice.');
      seen.add(userId);
      return { userId, answers: validateAnswers(QUICK, p?.answers) };
    });
    res.json({ feedback: await store.saveMatchFeedback(actor(req), parseId(req.params.id), clean) });
  });

  r.get('/feedback', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const [checkins, responses, pregame, settings] = await Promise.all([store.listMatchFeedback(), store.listFeedbackResponses(), store.listPregameResponses(), store.getSettings()]);
    res.json({ summary: summarize(checkins, responses, pregame), open: settings.feedbackOpen, questions: { quick: QUICK, pregame: PREGAME, sections: SECTIONS } });
  });

  r.delete('/feedback', async (req, res) => {
    res.json({ deleted: await store.resetFeedback(actor(req)) });
  });

  r.get('/feedback/checkins.csv', async (_req, res) => {
    const header = ['Match', 'Played at', 'Game', 'Version', 'Voided', 'Player', 'Place', ...QUICK.map((q) => q.label), 'Updated at'];
    const lines = [header.map(csvCell).join(',')];
    for (const row of await store.listMatchFeedback()) {
      lines.push([row.matchId, row.playedAt, row.game, row.kind, row.voided ? 'yes' : 'no', row.username, row.place ?? '',
        ...QUICK.map((q) => row.answers[q.id] ?? ''), row.updatedAt].map(csvCell).join(','));
    }
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="feedback-checkins.csv"');
    res.send(lines.join('\n') + '\n');
  });

  r.get('/feedback/pregame.csv', async (_req, res) => {
    const header = ['Player', 'Answered at', 'Updated at', ...PREGAME.map((q) => q.label)];
    const lines = [header.map(csvCell).join(',')];
    for (const row of await store.listPregameResponses()) {
      lines.push([row.username, row.createdAt, row.updatedAt, ...PREGAME.map((q) => row.answers[q.id] ?? '')].map(csvCell).join(','));
    }
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="feedback-pregame.csv"');
    res.send(lines.join('\n') + '\n');
  });

  r.get('/feedback/responses.csv', async (_req, res) => {
    const header = ['Player', 'Submitted at', 'Updated at', ...SECTION_QUESTIONS.map((q) => q.label)];
    const lines = [header.map(csvCell).join(',')];
    for (const row of await store.listFeedbackResponses()) {
      lines.push([row.username, row.createdAt, row.updatedAt, ...SECTION_QUESTIONS.map((q) => row.answers[q.id] ?? '')].map(csvCell).join(','));
    }
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="feedback-responses.csv"');
    res.send(lines.join('\n') + '\n');
  });

  // --------------------------------------------------------- adjustments
  r.get('/adjustments', async (_req, res) => res.json({ adjustments: await store.listAdjustments() }));

  r.post('/adjustments', async (req, res) => {
    const points = Number(req.body?.points);
    if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 1000) {
      throw new ValidationError('Points must be a whole number between -1000 and 1000 (not 0).');
    }
    const adjustment = await store.createAdjustment(actor(req), {
      userId: parseId(req.body?.userId),
      points,
      reason: requiredText(req.body?.reason, { max: 200, field: 'Reason' }),
    });
    res.status(201).json({ adjustment });
  });

  r.post('/adjustments/:id/void', async (req, res) => {
    res.json({ adjustment: await store.setAdjustmentVoided(actor(req), parseId(req.params.id), true) });
  });

  r.post('/adjustments/:id/restore', async (req, res) => {
    res.json({ adjustment: await store.setAdjustmentVoided(actor(req), parseId(req.params.id), false) });
  });

  // ------------------------------------------------------ settings/audit
  r.get('/settings', async (_req, res) => res.json({ settings: await store.getSettings() }));

  r.patch('/settings', async (req, res) => {
    const body = req.body || {};
    res.json({
      settings: await store.updateSettings(actor(req), {
        registrationOpen: optionalBool(body.registrationOpen),
        feedbackOpen: optionalBool(body.feedbackOpen),
        onlineGameUrl: body.onlineGameUrl !== undefined ? parseGameUrl(body.onlineGameUrl) : undefined,
        eventName: body.eventName !== undefined ? requiredText(body.eventName, { max: 60, field: 'Event name' }) : undefined,
      }),
    });
  });

  r.get('/audit', async (_req, res) => res.json({ entries: await store.listAudit(300) }));

  r.get('/export/leaderboard.csv', async (_req, res) => {
    const header = ['Rank', 'Player', 'Points', 'Match points', 'Adjustments', 'Played', '1st', '2nd', '3rd', '4th'];
    const lines = [header.map(csvCell).join(',')];
    for (const row of await store.leaderboard()) {
      lines.push([row.rank, row.username, row.points, row.matchPoints, row.adjustmentPoints, row.played,
        row.firsts, row.seconds, row.thirds, row.fourths].map(csvCell).join(','));
    }
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="leaderboard.csv"');
    res.send(lines.join('\n') + '\n');
  });

  return r;
};
