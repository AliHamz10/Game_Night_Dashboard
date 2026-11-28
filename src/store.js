'use strict';

const { transaction } = require('./db');
const { normalizeSeats, ValidationError } = require('./scoring');

class NotFoundError extends Error {
  constructor(message = 'Not found.') {
    super(message);
    this.status = 404;
  }
}

/**
 * All SQL lives here. Routes call these functions and never touch the DB.
 */
function createStore(db) {
  const q = (sql) => db.prepare(sql);
  const now = () => new Date().toISOString();

  // ---------------------------------------------------------------- audit
  function audit(actorId, action, details = {}) {
    q('INSERT INTO audit_log (actor_id, action, details) VALUES (?, ?, ?)').run(
      actorId ?? null,
      action,
      JSON.stringify(details)
    );
  }

  function listAudit(limit = 200) {
    return q(
      `SELECT a.id, a.action, a.details, a.created_at, u.username AS actor
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
        ORDER BY a.id DESC LIMIT ?`
    )
      .all(limit)
      .map((r) => ({ ...r, details: JSON.parse(r.details) }));
  }

  // ------------------------------------------------------------- settings
  function getSettings() {
    const rows = q('SELECT key, value FROM settings').all();
    const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return { registrationOpen: s.registration_open !== 'false' };
  }

  function updateSettings(actorId, { registrationOpen }) {
    if (typeof registrationOpen === 'boolean') {
      q(`INSERT INTO settings (key, value) VALUES ('registration_open', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(registrationOpen));
      audit(actorId, 'settings.update', { registrationOpen });
    }
    return getSettings();
  }

  // ---------------------------------------------------------------- users
  const publicUser = (u) =>
    u && {
      id: u.id,
      username: u.username,
      isAdmin: !!u.is_admin,
      isActive: !!u.is_active,
      createdAt: u.created_at,
    };

  function getUserById(id) {
    return q('SELECT * FROM users WHERE id = ?').get(id);
  }

  function getUserByUsername(username) {
    return q('SELECT * FROM users WHERE username = ?').get(username);
  }

  function createUser({ username, passwordHash, isAdmin = false }) {
    if (getUserByUsername(username)) throw new ValidationError('That name is already taken.');
    const { lastInsertRowid } = q(
      'INSERT INTO users (username, password_hash, is_admin) VALUES (?, ?, ?)'
    ).run(username, passwordHash, isAdmin ? 1 : 0);
    return getUserById(Number(lastInsertRowid));
  }

  function listUsers() {
    return q('SELECT * FROM users ORDER BY username COLLATE NOCASE').all().map(publicUser);
  }

  function updateUser(actorId, id, { isAdmin, isActive, passwordHash, username }) {
    const user = getUserById(id);
    if (!user) throw new NotFoundError('Player not found.');
    const changes = {};
    return transaction(db, () => {
      if (typeof isAdmin === 'boolean' && isAdmin !== !!user.is_admin) {
        if (!isAdmin && id === actorId) throw new ValidationError('You cannot remove your own admin rights.');
        q('UPDATE users SET is_admin = ? WHERE id = ?').run(isAdmin ? 1 : 0, id);
        changes.isAdmin = isAdmin;
      }
      if (typeof isActive === 'boolean' && isActive !== !!user.is_active) {
        if (!isActive && id === actorId) throw new ValidationError('You cannot deactivate yourself.');
        q('UPDATE users SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, id);
        if (!isActive) q('DELETE FROM sessions WHERE user_id = ?').run(id);
        changes.isActive = isActive;
      }
      if (username && username !== user.username) {
        const clash = getUserByUsername(username);
        if (clash && clash.id !== id) throw new ValidationError('That name is already taken.');
        q('UPDATE users SET username = ? WHERE id = ?').run(username, id);
        changes.username = { from: user.username, to: username };
      }
      if (passwordHash) {
        q('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
        q('DELETE FROM sessions WHERE user_id = ?').run(id);
        changes.passwordReset = true;
      }
      if (Object.keys(changes).length) audit(actorId, 'user.update', { userId: id, username: user.username, ...changes });
      return publicUser(getUserById(id));
    });
  }

  function setPassword(userId, passwordHash, { keepTokenHash } = {}) {
    q('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId);
    // Log out every other device.
    q('DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?').run(userId, keepTokenHash ?? null);
  }

  // ------------------------------------------------------------- sessions
  function createSession(tokenHash, userId, expiresAt) {
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(tokenHash, userId, expiresAt);
  }

  function getSessionUser(tokenHash) {
    return q(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ? AND u.is_active = 1`
    ).get(tokenHash, now());
  }

  function deleteSession(tokenHash) {
    q('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  function purgeExpiredSessions() {
    q('DELETE FROM sessions WHERE expires_at <= ?').run(now());
  }

  // ---------------------------------------------------------------- games
  const mapGame = (g) => g && { id: g.id, name: g.name, kind: g.kind, isActive: !!g.is_active };

  function listGames({ includeInactive = false } = {}) {
    const sql = includeInactive
      ? 'SELECT * FROM games ORDER BY name COLLATE NOCASE'
      : 'SELECT * FROM games WHERE is_active = 1 ORDER BY name COLLATE NOCASE';
    return q(sql).all().map(mapGame);
  }

  function getGameByName(name) {
    return mapGame(q('SELECT * FROM games WHERE name = ?').get(name));
  }

  function createGame(actorId, { name, kind }) {
    if (getGameByName(name)) throw new ValidationError('A game with that name already exists.');
    const { lastInsertRowid } = q('INSERT INTO games (name, kind) VALUES (?, ?)').run(name, kind);
    const game = mapGame(q('SELECT * FROM games WHERE id = ?').get(Number(lastInsertRowid)));
    audit(actorId, 'game.create', game);
    return game;
  }

  function updateGame(actorId, id, { name, kind, isActive }) {
    const game = mapGame(q('SELECT * FROM games WHERE id = ?').get(id));
    if (!game) throw new NotFoundError('Game not found.');
    if (name && name.toLowerCase() !== game.name.toLowerCase()) {
      if (getGameByName(name)) throw new ValidationError('A game with that name already exists.');
    }
    const next = {
      name: name || game.name,
      kind: kind || game.kind,
      isActive: typeof isActive === 'boolean' ? isActive : game.isActive,
    };
    q('UPDATE games SET name = ?, kind = ?, is_active = ? WHERE id = ?').run(next.name, next.kind, next.isActive ? 1 : 0, id);
    audit(actorId, 'game.update', { id, from: game, to: next });
    return { id, ...next };
  }

  // -------------------------------------------------------------- matches
  /** Resolve seats to userIds, check those users exist and are active, then apply scoring rules. */
  function resolveSeats(rawSeats, { allowInactiveIds = new Set(), ...opts } = {}) {
    const seats = normalizeSeats(rawSeats, opts);
    for (const s of seats) {
      if (s.isBot) continue;
      const u = getUserById(s.userId);
      if (!u) throw new ValidationError(`Player #${s.userId} does not exist.`);
      if (!u.is_active && !allowInactiveIds.has(u.id)) throw new ValidationError(`${u.username} is deactivated.`);
    }
    return seats;
  }

  function requireGame(gameId) {
    const game = q('SELECT * FROM games WHERE id = ?').get(gameId);
    if (!game) throw new ValidationError('Pick a game.');
    return game;
  }

  function writeSeats(matchId, seats) {
    q('DELETE FROM match_seats WHERE match_id = ?').run(matchId);
    const ins = q('INSERT INTO match_seats (match_id, place, user_id, points) VALUES (?, ?, ?, ?)');
    for (const s of seats) ins.run(matchId, s.place, s.userId, s.points);
  }

  function createMatch(actorId, { gameId, seats: rawSeats, notes = '', playedAt, source = 'admin', externalId = null, fillWithBots = false }) {
    return transaction(db, () => {
      const game = requireGame(gameId);
      if (!game.is_active) throw new ValidationError(`${game.name} is not active.`);
      if (externalId) {
        const existing = q('SELECT id FROM matches WHERE external_id = ?').get(externalId);
        if (existing) return { match: getMatch(existing.id), duplicate: true };
      }
      const seats = resolveSeats(rawSeats, { fillWithBots, kind: game.kind });
      const { lastInsertRowid } = q(
        `INSERT INTO matches (game_id, source, external_id, notes, played_at, created_by)
         VALUES (?, ?, ?, ?, COALESCE(?, strftime('%Y-%m-%dT%H:%M:%fZ','now')), ?)`
      ).run(gameId, source, externalId, notes, playedAt ?? null, actorId ?? null);
      const id = Number(lastInsertRowid);
      writeSeats(id, seats);
      const match = getMatch(id);
      audit(actorId, 'match.create', { matchId: id, source, game: game.name, seats: summarizeSeats(match) });
      return { match, duplicate: false };
    });
  }

  function updateMatch(actorId, id, { gameId, seats: rawSeats, notes, playedAt }) {
    return transaction(db, () => {
      const before = getMatch(id);
      if (!before) throw new NotFoundError('Match not found.');
      const nextGameId = gameId ?? before.game.id;
      const game = requireGame(nextGameId);
      // Re-check the seats against the (possibly new) game's rules.
      const seatsToCheck = rawSeats ?? before.seats.map((s) => ({ place: s.place, userId: s.userId, bot: s.isBot }));
      const alreadyIn = new Set(before.seats.filter((s) => !s.isBot).map((s) => s.userId));
      const seats = resolveSeats(seatsToCheck, { kind: game.kind, allowInactiveIds: alreadyIn });
      q(
        `UPDATE matches SET game_id = ?, notes = ?, played_at = ?, updated_at = ? WHERE id = ?`
      ).run(nextGameId, notes ?? before.notes, playedAt ?? before.playedAt, now(), id);
      writeSeats(id, seats);
      const after = getMatch(id);
      audit(actorId, 'match.update', {
        matchId: id,
        before: { game: before.game.name, seats: summarizeSeats(before) },
        after: { game: after.game.name, seats: summarizeSeats(after) },
      });
      return after;
    });
  }

  function setMatchVoided(actorId, id, voided, reason = '') {
    const match = getMatch(id);
    if (!match) throw new NotFoundError('Match not found.');
    if (voided) {
      q('UPDATE matches SET voided_at = ?, void_reason = ? WHERE id = ?').run(now(), reason, id);
    } else {
      q('UPDATE matches SET voided_at = NULL, void_reason = NULL WHERE id = ?').run(id);
    }
    audit(actorId, voided ? 'match.void' : 'match.restore', { matchId: id, reason });
    return getMatch(id);
  }

  const summarizeSeats = (m) => m.seats.map((s) => `${s.place}. ${s.isBot ? 'Bot' : s.username} (${s.points})`);

  function hydrateMatches(rows) {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const seatRows = q(
      `SELECT s.match_id, s.place, s.user_id, s.points, u.username
         FROM match_seats s LEFT JOIN users u ON u.id = s.user_id
        WHERE s.match_id IN (${ids.map(() => '?').join(',')})
        ORDER BY s.match_id, s.place`
    ).all(...ids);
    const byMatch = new Map(ids.map((id) => [id, []]));
    for (const s of seatRows) {
      byMatch.get(s.match_id).push({
        place: s.place,
        userId: s.user_id,
        username: s.username,
        isBot: s.user_id === null,
        points: s.points,
      });
    }
    return rows.map((r) => ({
      id: r.id,
      game: { id: r.game_id, name: r.game_name, kind: r.game_kind },
      source: r.source,
      externalId: r.external_id,
      notes: r.notes,
      playedAt: r.played_at,
      createdBy: r.created_by_name,
      updatedAt: r.updated_at,
      voided: !!r.voided_at,
      voidReason: r.void_reason,
      seats: byMatch.get(r.id),
    }));
  }

  const MATCH_SELECT = `
    SELECT m.*, g.name AS game_name, g.kind AS game_kind, c.username AS created_by_name
      FROM matches m
      JOIN games g ON g.id = m.game_id
      LEFT JOIN users c ON c.id = m.created_by`;

  function getMatch(id) {
    return hydrateMatches(q(`${MATCH_SELECT} WHERE m.id = ?`).all(id))[0] || null;
  }

  function listMatches({ limit = 100, includeVoided = false, userId = null } = {}) {
    const where = [];
    const params = [];
    if (!includeVoided) where.push('m.voided_at IS NULL');
    if (userId) {
      where.push('EXISTS (SELECT 1 FROM match_seats s WHERE s.match_id = m.id AND s.user_id = ?)');
      params.push(userId);
    }
    const sql = `${MATCH_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY m.played_at DESC, m.id DESC LIMIT ?`;
    return hydrateMatches(q(sql).all(...params, limit));
  }

  // ---------------------------------------------------------- adjustments
  function createAdjustment(actorId, { userId, points, reason }) {
    const user = getUserById(userId);
    if (!user) throw new ValidationError('Player not found.');
    const { lastInsertRowid } = q(
      'INSERT INTO adjustments (user_id, points, reason, created_by) VALUES (?, ?, ?, ?)'
    ).run(userId, points, reason, actorId);
    const id = Number(lastInsertRowid);
    audit(actorId, 'adjustment.create', { adjustmentId: id, username: user.username, points, reason });
    return getAdjustment(id);
  }

  function setAdjustmentVoided(actorId, id, voided) {
    const adj = getAdjustment(id);
    if (!adj) throw new NotFoundError('Adjustment not found.');
    q('UPDATE adjustments SET voided_at = ? WHERE id = ?').run(voided ? now() : null, id);
    audit(actorId, voided ? 'adjustment.void' : 'adjustment.restore', { adjustmentId: id, username: adj.username, points: adj.points });
    return getAdjustment(id);
  }

  const ADJ_SELECT = `
    SELECT a.*, u.username, c.username AS created_by_name
      FROM adjustments a
      JOIN users u ON u.id = a.user_id
      LEFT JOIN users c ON c.id = a.created_by`;

  const mapAdj = (a) =>
    a && {
      id: a.id,
      userId: a.user_id,
      username: a.username,
      points: a.points,
      reason: a.reason,
      createdBy: a.created_by_name,
      createdAt: a.created_at,
      voided: !!a.voided_at,
    };

  function getAdjustment(id) {
    return mapAdj(q(`${ADJ_SELECT} WHERE a.id = ?`).get(id));
  }

  function listAdjustments({ userId = null, includeVoided = true, limit = 200 } = {}) {
    const where = [];
    const params = [];
    if (userId) { where.push('a.user_id = ?'); params.push(userId); }
    if (!includeVoided) where.push('a.voided_at IS NULL');
    const sql = `${ADJ_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ?`;
    return q(sql).all(...params, limit).map(mapAdj);
  }

  // ---------------------------------------------------------- leaderboard
  /**
   * Ranking: points, then 1st places, then 2nd places, then fewer games
   * played (more efficient), then name. Players with equal points, firsts
   * and seconds share a rank.
   * Admin-only accounts that never played and have no points are hidden.
   */
  function leaderboard() {
    const rows = q(
      `SELECT u.id, u.username, u.is_admin,
              COALESCE(ms.match_points, 0) + COALESCE(adj.adj_points, 0) AS points,
              COALESCE(ms.match_points, 0) AS match_points,
              COALESCE(adj.adj_points, 0)  AS adjustment_points,
              COALESCE(ms.played, 0)  AS played,
              COALESCE(ms.firsts, 0)  AS firsts,
              COALESCE(ms.seconds, 0) AS seconds,
              COALESCE(ms.thirds, 0)  AS thirds,
              COALESCE(ms.fourths, 0) AS fourths
         FROM users u
         LEFT JOIN (
           SELECT s.user_id,
                  SUM(s.points)                         AS match_points,
                  COUNT(*)                              AS played,
                  SUM(CASE WHEN s.place = 1 THEN 1 END) AS firsts,
                  SUM(CASE WHEN s.place = 2 THEN 1 END) AS seconds,
                  SUM(CASE WHEN s.place = 3 THEN 1 END) AS thirds,
                  SUM(CASE WHEN s.place = 4 THEN 1 END) AS fourths
             FROM match_seats s
             JOIN matches m ON m.id = s.match_id AND m.voided_at IS NULL
            WHERE s.user_id IS NOT NULL
            GROUP BY s.user_id
         ) ms ON ms.user_id = u.id
         LEFT JOIN (
           SELECT user_id, SUM(points) AS adj_points
             FROM adjustments WHERE voided_at IS NULL GROUP BY user_id
         ) adj ON adj.user_id = u.id
        WHERE u.is_active = 1
        ORDER BY points DESC, firsts DESC, seconds DESC, played ASC, u.username COLLATE NOCASE`
    ).all();

    const visible = rows.filter((r) => !r.is_admin || r.played > 0 || r.points !== 0);
    let rank = 0;
    let prev = null;
    return visible.map((r, i) => {
      const key = `${r.points}|${r.firsts}|${r.seconds}`;
      if (key !== prev) { rank = i + 1; prev = key; }
      return {
        rank,
        userId: r.id,
        username: r.username,
        points: r.points,
        matchPoints: r.match_points,
        adjustmentPoints: r.adjustment_points,
        played: r.played,
        firsts: r.firsts,
        seconds: r.seconds,
        thirds: r.thirds,
        fourths: r.fourths,
      };
    });
  }

  function playerProfile(userId) {
    const user = getUserById(userId);
    if (!user || !user.is_active) throw new NotFoundError('Player not found.');
    const standing = leaderboard().find((r) => r.userId === userId) || {
      rank: null, userId, username: user.username, points: 0, matchPoints: 0, adjustmentPoints: 0,
      played: 0, firsts: 0, seconds: 0, thirds: 0, fourths: 0,
    };
    return {
      standing,
      matches: listMatches({ userId, limit: 200 }),
      adjustments: listAdjustments({ userId, includeVoided: false }),
    };
  }

  return {
    audit, listAudit,
    getSettings, updateSettings,
    publicUser, getUserById, getUserByUsername, createUser, listUsers, updateUser, setPassword,
    createSession, getSessionUser, deleteSession, purgeExpiredSessions,
    listGames, getGameByName, createGame, updateGame,
    createMatch, updateMatch, setMatchVoided, getMatch, listMatches,
    createAdjustment, setAdjustmentVoided, listAdjustments,
    leaderboard, playerProfile,
  };
}

module.exports = { createStore, NotFoundError };
