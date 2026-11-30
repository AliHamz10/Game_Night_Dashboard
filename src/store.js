'use strict';

const { normalizeSeats, ValidationError } = require('./scoring');

class NotFoundError extends Error {
  constructor(message = 'Not found.') {
    super(message);
    this.status = 404;
  }
}

/** Where the "Play online" button sends players. Admins can change it in Settings. */
const DEFAULT_ONLINE_GAME_URL = 'https://documentation-phone.vercel.app';

const iso = (v) => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString());

/**
 * All SQL lives here. Routes call these async functions and never touch the DB.
 * `make(x)` binds every function to an executor `x` — the root connection or
 * an open transaction — so multi-step operations can run atomically.
 */
function createStore(db) {
  return make(db);
}

function make(x) {
  const tx = (fn) => x.tx((t) => fn(make(t)));

  // ---------------------------------------------------------------- audit
  async function audit(actorId, action, details = {}) {
    await x.query('INSERT INTO audit_log (actor_id, action, details) VALUES ($1, $2, $3)', [
      actorId ?? null, action, JSON.stringify(details),
    ]);
  }

  async function listAudit(limit = 200) {
    const rows = await x.query(
      `SELECT a.id, a.action, a.details, a.created_at, u.username AS actor
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
        ORDER BY a.id DESC LIMIT $1`,
      [limit]
    );
    return rows.map((r) => ({
      ...r,
      created_at: iso(r.created_at),
      details: typeof r.details === 'string' ? JSON.parse(r.details) : r.details,
    }));
  }

  // ------------------------------------------------------------- settings
  async function getSettings() {
    const rows = await x.query('SELECT key, value FROM settings');
    const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      registrationOpen: s.registration_open !== 'false',
      eventName: s.event_name || 'Game Night',
      feedbackOpen: s.feedback_open === 'true',
      onlineGameUrl: s.online_game_url || DEFAULT_ONLINE_GAME_URL,
    };
  }

  async function setSetting(key, value) {
    await x.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [key, value]
    );
  }

  async function updateSettings(actorId, { registrationOpen, eventName, feedbackOpen, onlineGameUrl }) {
    const changes = {};
    if (typeof registrationOpen === 'boolean') {
      await setSetting('registration_open', String(registrationOpen));
      changes.registrationOpen = registrationOpen;
    }
    if (typeof feedbackOpen === 'boolean') {
      await setSetting('feedback_open', String(feedbackOpen));
      changes.feedbackOpen = feedbackOpen;
    }
    if (typeof eventName === 'string') {
      await setSetting('event_name', eventName);
      changes.eventName = eventName;
    }
    if (typeof onlineGameUrl === 'string') {
      await setSetting('online_game_url', onlineGameUrl);
      changes.onlineGameUrl = onlineGameUrl;
    }
    if (Object.keys(changes).length) await audit(actorId, 'settings.update', changes);
    return getSettings();
  }

  // ----------------------------------------------------------- rate limit
  /** Records an attempt; returns true while under `max` attempts per window. */
  async function hitRateLimit(key, { max, windowMs }) {
    const row = await x.one(
      `INSERT INTO rate_limits (key, count, reset_at)
       VALUES ($1, 1, now() + ($2 || ' milliseconds')::interval)
       ON CONFLICT (key) DO UPDATE SET
         count    = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= now() THEN excluded.reset_at ELSE rate_limits.reset_at END
       RETURNING count`,
      [key, String(windowMs)]
    );
    return row.count <= max;
  }

  async function resetRateLimit(key) {
    await x.query('DELETE FROM rate_limits WHERE key = $1', [key]);
  }

  // ---------------------------------------------------------------- users
  const publicUser = (u) =>
    u && {
      id: u.id,
      username: u.username,
      isAdmin: !!u.is_admin,
      isActive: !!u.is_active,
      createdAt: iso(u.created_at),
    };

  const getUserById = (id) => x.one('SELECT * FROM users WHERE id = $1', [id]);
  const getUserByUsername = (username) => x.one('SELECT * FROM users WHERE lower(username) = lower($1)', [username]);

  async function createUser({ username, passwordHash, isAdmin = false }) {
    if (await getUserByUsername(username)) throw new ValidationError('That name is already taken.');
    try {
      return await x.one(
        'INSERT INTO users (username, password_hash, is_admin) VALUES ($1, $2, $3) RETURNING *',
        [username, passwordHash, !!isAdmin]
      );
    } catch (err) {
      if (err.code === '23505') throw new ValidationError('That name is already taken.'); // race
      throw err;
    }
  }

  async function listUsers() {
    return (await x.query('SELECT * FROM users ORDER BY lower(username)')).map(publicUser);
  }

  function updateUser(actorId, id, { isAdmin, isActive, passwordHash, username }) {
    return tx(async (s) => {
      const user = await s.getUserById(id);
      if (!user) throw new NotFoundError('Player not found.');
      const changes = {};
      const q = (sql, p) => s._x.query(sql, p);
      if (typeof isAdmin === 'boolean' && isAdmin !== user.is_admin) {
        if (!isAdmin && id === actorId) throw new ValidationError('You cannot remove your own admin rights.');
        await q('UPDATE users SET is_admin = $1 WHERE id = $2', [isAdmin, id]);
        changes.isAdmin = isAdmin;
      }
      if (typeof isActive === 'boolean' && isActive !== user.is_active) {
        if (!isActive && id === actorId) throw new ValidationError('You cannot deactivate yourself.');
        await q('UPDATE users SET is_active = $1 WHERE id = $2', [isActive, id]);
        if (!isActive) await q('DELETE FROM sessions WHERE user_id = $1', [id]);
        changes.isActive = isActive;
      }
      if (username && username !== user.username) {
        const clash = await s.getUserByUsername(username);
        if (clash && clash.id !== id) throw new ValidationError('That name is already taken.');
        await q('UPDATE users SET username = $1 WHERE id = $2', [username, id]);
        changes.username = { from: user.username, to: username };
      }
      if (passwordHash) {
        await q('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, id]);
        await q('DELETE FROM sessions WHERE user_id = $1', [id]);
        changes.passwordReset = true;
      }
      if (Object.keys(changes).length) await s.audit(actorId, 'user.update', { userId: id, username: user.username, ...changes });
      return publicUser(await s.getUserById(id));
    });
  }

  async function setPassword(userId, passwordHash, { keepTokenHash } = {}) {
    await x.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]);
    // Log out every other device.
    await x.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash IS DISTINCT FROM $2', [userId, keepTokenHash ?? null]);
  }

  async function ensureAdmin({ username, passwordHash }) {
    // Atomic: several serverless cold starts may run this at the same time.
    const inserted = await x.one(
      `INSERT INTO users (username, password_hash, is_admin) VALUES ($1, $2, TRUE)
       ON CONFLICT (lower(username)) DO NOTHING RETURNING id`,
      [username, passwordHash]
    );
    if (inserted) return 'created';
    const existing = await getUserByUsername(username);
    if (!existing.is_admin || !existing.is_active) {
      await x.query('UPDATE users SET is_admin = TRUE, is_active = TRUE WHERE id = $1', [existing.id]);
      return 'promoted';
    }
    return 'exists';
  }

  async function hasAdmin() {
    return !!(await x.one('SELECT 1 FROM users WHERE is_admin AND is_active LIMIT 1'));
  }

  // ------------------------------------------------------------- sessions
  async function createSession(tokenHash, userId, expiresAt) {
    await x.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [tokenHash, userId, expiresAt]);
  }

  function getSessionUser(tokenHash) {
    return x.one(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active`,
      [tokenHash]
    );
  }

  async function deleteSession(tokenHash) {
    await x.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  async function purgeExpired() {
    await x.query('DELETE FROM sessions WHERE expires_at <= now()');
    await x.query('DELETE FROM rate_limits WHERE reset_at <= now()');
  }

  // ---------------------------------------------------------------- games
  const mapGame = (g) => g && { id: g.id, name: g.name, kind: g.kind, isActive: !!g.is_active };

  async function listGames({ includeInactive = false } = {}) {
    const rows = await x.query(
      `SELECT * FROM games ${includeInactive ? '' : 'WHERE is_active'} ORDER BY lower(name)`
    );
    return rows.map(mapGame);
  }

  async function getGameByName(name) {
    return mapGame(await x.one('SELECT * FROM games WHERE lower(name) = lower($1)', [name]));
  }

  async function createGame(actorId, { name, kind }) {
    if (await getGameByName(name)) throw new ValidationError('A game with that name already exists.');
    const game = mapGame(await x.one('INSERT INTO games (name, kind) VALUES ($1, $2) RETURNING *', [name, kind]));
    await audit(actorId, 'game.create', game);
    return game;
  }

  async function updateGame(actorId, id, { name, kind, isActive }) {
    const game = mapGame(await x.one('SELECT * FROM games WHERE id = $1', [id]));
    if (!game) throw new NotFoundError('Game not found.');
    if (name && name.toLowerCase() !== game.name.toLowerCase() && (await getGameByName(name))) {
      throw new ValidationError('A game with that name already exists.');
    }
    const next = {
      name: name || game.name,
      kind: kind || game.kind,
      isActive: typeof isActive === 'boolean' ? isActive : game.isActive,
    };
    await x.query('UPDATE games SET name = $1, kind = $2, is_active = $3 WHERE id = $4', [next.name, next.kind, next.isActive, id]);
    await audit(actorId, 'game.update', { id, from: game, to: next });
    return { id, ...next };
  }

  // -------------------------------------------------------------- matches
  /** Apply scoring rules, then check the humans exist and are active. */
  async function resolveSeats(rawSeats, { allowInactiveIds = new Set(), ...opts } = {}) {
    const seats = normalizeSeats(rawSeats, opts);
    for (const s of seats) {
      if (s.isBot) continue;
      const u = await getUserById(s.userId);
      if (!u) throw new ValidationError(`Player #${s.userId} does not exist.`);
      if (!u.is_active && !allowInactiveIds.has(u.id)) throw new ValidationError(`${u.username} is deactivated.`);
    }
    return seats;
  }

  async function requireGame(gameId) {
    const game = await x.one('SELECT * FROM games WHERE id = $1', [gameId]);
    if (!game) throw new ValidationError('Pick a game.');
    return game;
  }

  async function writeSeats(matchId, seats) {
    await x.query('DELETE FROM match_seats WHERE match_id = $1', [matchId]);
    for (const s of seats) {
      await x.query('INSERT INTO match_seats (match_id, place, user_id, points) VALUES ($1, $2, $3, $4)', [
        matchId, s.place, s.userId, s.points,
      ]);
    }
  }

  const summarizeSeats = (m) => m.seats.map((s) => `${s.place}. ${s.isBot ? 'Bot' : s.username} (${s.points})`);

  function createMatch(actorId, { gameId, seats: rawSeats, notes = '', playedAt, source = 'admin', externalId = null, fillWithBots = false }) {
    return tx(async (s) => {
      const game = await s._requireGame(gameId);
      if (!game.is_active) throw new ValidationError(`${game.name} is not active.`);
      if (externalId) {
        // Lock on the id so two simultaneous retries can't both insert.
        await s._x.query('SELECT pg_advisory_xact_lock(hashtext($1))', [externalId]);
        const existing = await s._x.one('SELECT id FROM matches WHERE external_id = $1', [externalId]);
        if (existing) return { match: await s.getMatch(existing.id), duplicate: true };
      }
      const seats = await s._resolveSeats(rawSeats, { fillWithBots, kind: game.kind });
      const { id } = await s._x.one(
        `INSERT INTO matches (game_id, source, external_id, notes, played_at, created_by)
         VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, now()), $6) RETURNING id`,
        [gameId, source, externalId, notes, playedAt ?? null, actorId ?? null]
      );
      await s._writeSeats(id, seats);
      const match = await s.getMatch(id);
      await s.audit(actorId, 'match.create', { matchId: id, source, game: game.name, seats: summarizeSeats(match) });
      return { match, duplicate: false };
    });
  }

  function updateMatch(actorId, id, { gameId, seats: rawSeats, notes, playedAt }) {
    return tx(async (s) => {
      const before = await s.getMatch(id);
      if (!before) throw new NotFoundError('Match not found.');
      const nextGameId = gameId ?? before.game.id;
      const game = await s._requireGame(nextGameId);
      // Re-check the seats against the (possibly new) game's rules.
      const seatsToCheck = rawSeats ?? before.seats.map((st) => ({ place: st.place, userId: st.userId, bot: st.isBot }));
      const alreadyIn = new Set(before.seats.filter((st) => !st.isBot).map((st) => st.userId));
      const seats = await s._resolveSeats(seatsToCheck, { kind: game.kind, allowInactiveIds: alreadyIn });
      await s._x.query(
        'UPDATE matches SET game_id = $1, notes = $2, played_at = $3, updated_at = now() WHERE id = $4',
        [nextGameId, notes ?? before.notes, playedAt ?? before.playedAt, id]
      );
      await s._writeSeats(id, seats);
      const after = await s.getMatch(id);
      await s.audit(actorId, 'match.update', {
        matchId: id,
        before: { game: before.game.name, seats: summarizeSeats(before) },
        after: { game: after.game.name, seats: summarizeSeats(after) },
      });
      return after;
    });
  }

  async function setMatchVoided(actorId, id, voided, reason = '') {
    const match = await getMatch(id);
    if (!match) throw new NotFoundError('Match not found.');
    if (voided) {
      await x.query('UPDATE matches SET voided_at = now(), void_reason = $1 WHERE id = $2', [reason, id]);
    } else {
      await x.query('UPDATE matches SET voided_at = NULL, void_reason = NULL WHERE id = $1', [id]);
    }
    await audit(actorId, voided ? 'match.void' : 'match.restore', { matchId: id, reason });
    return getMatch(id);
  }

  const MATCH_SELECT = `
    SELECT m.*, g.name AS game_name, g.kind AS game_kind, c.username AS created_by_name,
           (SELECT COUNT(*) FROM match_feedback f WHERE f.match_id = m.id)::int AS feedback_count
      FROM matches m
      JOIN games g ON g.id = m.game_id
      LEFT JOIN users c ON c.id = m.created_by`;

  async function hydrateMatches(rows) {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const seatRows = await x.query(
      `SELECT s.match_id, s.place, s.user_id, s.points, u.username
         FROM match_seats s LEFT JOIN users u ON u.id = s.user_id
        WHERE s.match_id = ANY($1::int[])
        ORDER BY s.match_id, s.place`,
      [ids]
    );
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
      playedAt: iso(r.played_at),
      createdBy: r.created_by_name,
      updatedAt: iso(r.updated_at),
      voided: !!r.voided_at,
      voidReason: r.void_reason,
      feedbackCount: r.feedback_count ?? 0,
      seats: byMatch.get(r.id),
    }));
  }

  async function getMatch(id) {
    return (await hydrateMatches(await x.query(`${MATCH_SELECT} WHERE m.id = $1`, [id])))[0] || null;
  }

  async function listMatches({ limit = 100, includeVoided = false, userId = null } = {}) {
    const where = [];
    const params = [];
    if (!includeVoided) where.push('m.voided_at IS NULL');
    if (userId) {
      params.push(userId);
      where.push(`EXISTS (SELECT 1 FROM match_seats s WHERE s.match_id = m.id AND s.user_id = $${params.length})`);
    }
    params.push(limit);
    const sql = `${MATCH_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY m.played_at DESC, m.id DESC LIMIT $${params.length}`;
    return hydrateMatches(await x.query(sql, params));
  }

  // ---------------------------------------------------------- adjustments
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
      createdAt: iso(a.created_at),
      voided: !!a.voided_at,
    };

  async function getAdjustment(id) {
    return mapAdj(await x.one(`${ADJ_SELECT} WHERE a.id = $1`, [id]));
  }

  async function createAdjustment(actorId, { userId, points, reason }) {
    const user = await getUserById(userId);
    if (!user) throw new ValidationError('Player not found.');
    const { id } = await x.one(
      'INSERT INTO adjustments (user_id, points, reason, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
      [userId, points, reason, actorId]
    );
    await audit(actorId, 'adjustment.create', { adjustmentId: id, username: user.username, points, reason });
    return getAdjustment(id);
  }

  async function setAdjustmentVoided(actorId, id, voided) {
    const adj = await getAdjustment(id);
    if (!adj) throw new NotFoundError('Adjustment not found.');
    await x.query(`UPDATE adjustments SET voided_at = ${voided ? 'now()' : 'NULL'} WHERE id = $1`, [id]);
    await audit(actorId, voided ? 'adjustment.void' : 'adjustment.restore', { adjustmentId: id, username: adj.username, points: adj.points });
    return getAdjustment(id);
  }

  async function listAdjustments({ userId = null, includeVoided = true, limit = 200 } = {}) {
    const where = [];
    const params = [];
    if (userId) { params.push(userId); where.push(`a.user_id = $${params.length}`); }
    if (!includeVoided) where.push('a.voided_at IS NULL');
    params.push(limit);
    const sql = `${ADJ_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT $${params.length}`;
    return (await x.query(sql, params)).map(mapAdj);
  }

  // ---------------------------------------------------------- leaderboard
  /**
   * Ranking: points, then 1st places, then 2nd places, then fewer games
   * played, then name. Equal points + firsts + seconds share a rank.
   * Admin-only accounts that never played and have no points are hidden.
   */
  async function leaderboard({ excludeMatchId = null } = {}) {
    const rows = await x.query(
      `SELECT u.id, u.username, u.is_admin,
              (COALESCE(ms.match_points, 0) + COALESCE(adj.adj_points, 0))::int AS points,
              COALESCE(ms.match_points, 0)::int AS match_points,
              COALESCE(adj.adj_points, 0)::int  AS adjustment_points,
              COALESCE(ms.played, 0)::int  AS played,
              COALESCE(ms.firsts, 0)::int  AS firsts,
              COALESCE(ms.seconds, 0)::int AS seconds,
              COALESCE(ms.thirds, 0)::int  AS thirds,
              COALESCE(ms.fourths, 0)::int AS fourths
         FROM users u
         LEFT JOIN (
           SELECT s.user_id,
                  SUM(s.points)                      AS match_points,
                  COUNT(*)                           AS played,
                  COUNT(*) FILTER (WHERE s.place = 1) AS firsts,
                  COUNT(*) FILTER (WHERE s.place = 2) AS seconds,
                  COUNT(*) FILTER (WHERE s.place = 3) AS thirds,
                  COUNT(*) FILTER (WHERE s.place = 4) AS fourths
             FROM match_seats s
             JOIN matches m ON m.id = s.match_id AND m.voided_at IS NULL AND m.id IS DISTINCT FROM $1::int
            WHERE s.user_id IS NOT NULL
            GROUP BY s.user_id
         ) ms ON ms.user_id = u.id
         LEFT JOIN (
           SELECT user_id, SUM(points) AS adj_points
             FROM adjustments WHERE voided_at IS NULL GROUP BY user_id
         ) adj ON adj.user_id = u.id
        WHERE u.is_active
        ORDER BY points DESC, firsts DESC, seconds DESC, played ASC, lower(u.username)`,
      [excludeMatchId]
    );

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

  /**
   * Leaderboard plus, per player:
   *  - movement: rank change caused by the most recent match (null if none)
   *  - form: last 5 finishing places, newest first
   *  - winStreak: consecutive 1st places, counting back from the newest match
   *  - winRate: share of matches won (0..1)
   */
  async function leaderboardDetailed() {
    const latest = await x.one(
      'SELECT id FROM matches WHERE voided_at IS NULL ORDER BY played_at DESC, id DESC LIMIT 1'
    );
    const matchCount = (await x.one('SELECT COUNT(*)::int AS n FROM matches WHERE voided_at IS NULL')).n;
    const [current, previous, recent] = await Promise.all([
      leaderboard(),
      latest && matchCount > 1 ? leaderboard({ excludeMatchId: latest.id }) : Promise.resolve(null),
      x.query(
        `SELECT user_id, place FROM (
           SELECT s.user_id, s.place,
                  ROW_NUMBER() OVER (PARTITION BY s.user_id ORDER BY m.played_at DESC, m.id DESC) AS rn
             FROM match_seats s
             JOIN matches m ON m.id = s.match_id AND m.voided_at IS NULL
            WHERE s.user_id IS NOT NULL
         ) t WHERE rn <= 10 ORDER BY user_id, rn`
      ),
    ]);
    const prevRank = previous ? new Map(previous.filter((r) => r.played > 0 || r.points).map((r) => [r.userId, r.rank])) : null;
    const places = new Map();
    for (const r of recent) {
      if (!places.has(r.user_id)) places.set(r.user_id, []);
      places.get(r.user_id).push(r.place);
    }
    return current.map((r) => {
      const p = places.get(r.userId) || [];
      let winStreak = 0;
      while (winStreak < p.length && p[winStreak] === 1) winStreak++;
      let movement = null;
      if (prevRank && (r.played > 0 || r.points)) {
        movement = prevRank.has(r.userId) ? prevRank.get(r.userId) - r.rank : 'new';
      }
      return {
        ...r,
        movement,
        form: p.slice(0, 5),
        winStreak,
        winRate: r.played ? r.firsts / r.played : 0,
      };
    });
  }

  async function perGameStats(userId) {
    return x.query(
      `SELECT g.id, g.name, g.kind,
              COUNT(*)::int AS played,
              (COUNT(*) FILTER (WHERE s.place = 1))::int AS wins,
              (COUNT(*) FILTER (WHERE s.place = 2))::int AS seconds,
              COALESCE(SUM(s.points), 0)::int AS points
         FROM match_seats s
         JOIN matches m ON m.id = s.match_id AND m.voided_at IS NULL
         JOIN games g ON g.id = m.game_id
        WHERE s.user_id = $1
        GROUP BY g.id, g.name, g.kind
        ORDER BY points DESC, wins DESC, played DESC, lower(g.name)`,
      [userId]
    );
  }

  /** Headline numbers for the leaderboard page. */
  async function stats() {
    return x.one(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE is_active AND NOT is_admin)::int AS players,
         (SELECT COUNT(*) FROM matches WHERE voided_at IS NULL)::int AS matches,
         (SELECT COUNT(DISTINCT game_id) FROM matches WHERE voided_at IS NULL)::int AS games_played,
         ((SELECT COALESCE(SUM(s.points), 0) FROM match_seats s JOIN matches m ON m.id = s.match_id AND m.voided_at IS NULL)
          + (SELECT COALESCE(SUM(points), 0) FROM adjustments WHERE voided_at IS NULL))::int AS points_awarded`
    );
  }

  async function playerProfile(userId) {
    const user = await getUserById(userId);
    if (!user || !user.is_active) throw new NotFoundError('Player not found.');
    const standing = (await leaderboardDetailed()).find((r) => r.userId === userId) || {
      rank: null, userId, username: user.username, points: 0, matchPoints: 0, adjustmentPoints: 0,
      played: 0, firsts: 0, seconds: 0, thirds: 0, fourths: 0, movement: null, form: [], winStreak: 0, winRate: 0,
    };
    return {
      standing,
      games: await perGameStats(userId),
      matches: await listMatches({ userId, limit: 200 }),
      adjustments: await listAdjustments({ userId, includeVoided: false }),
    };
  }

  // ------------------------------------------------------------- feedback
  const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v || {});

  /** Quick check-in answers for one match, keyed by the players in it. */
  async function getMatchFeedback(matchId) {
    const rows = await x.query(
      `SELECT f.user_id, f.answers, f.updated_at, u.username, a.username AS asked_by
         FROM match_feedback f
         JOIN users u ON u.id = f.user_id
         LEFT JOIN users a ON a.id = f.asked_by
        WHERE f.match_id = $1 ORDER BY f.user_id`,
      [matchId]
    );
    return rows.map((r) => ({ userId: r.user_id, username: r.username, answers: parseJson(r.answers), askedBy: r.asked_by, updatedAt: iso(r.updated_at) }));
  }

  /**
   * Upsert check-in answers for several players of one match. `players` is
   * [{ userId, answers }] with answers already validated. Players must hold a
   * real seat in the match. An empty answers object removes that row.
   */
  function saveMatchFeedback(actorId, matchId, players) {
    return tx(async (s) => {
      const match = await s.getMatch(matchId);
      if (!match) throw new NotFoundError('Match not found.');
      const seated = new Set(match.seats.filter((st) => !st.isBot).map((st) => st.userId));
      const saved = [];
      for (const p of players) {
        if (!seated.has(p.userId)) throw new ValidationError(`Player #${p.userId} did not play in this match.`);
        if (Object.keys(p.answers).length === 0) {
          await s._x.query('DELETE FROM match_feedback WHERE match_id = $1 AND user_id = $2', [matchId, p.userId]);
          continue;
        }
        await s._x.query(
          `INSERT INTO match_feedback (match_id, user_id, answers, asked_by)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (match_id, user_id) DO UPDATE
             SET answers = excluded.answers, asked_by = excluded.asked_by, updated_at = now()`,
          [matchId, p.userId, JSON.stringify(p.answers), actorId ?? null]
        );
        saved.push(p.userId);
      }
      await s.audit(actorId, 'feedback.checkin', { matchId, game: match.game.name, players: saved.length, skipped: players.length - saved.length });
      return s.getMatchFeedback(matchId);
    });
  }

  /** Every check-in row with its match context, newest first. */
  async function listMatchFeedback() {
    const rows = await x.query(
      `SELECT f.match_id, f.user_id, f.answers, f.updated_at, u.username,
              m.played_at, m.voided_at, g.name AS game_name, g.kind AS game_kind, s.place
         FROM match_feedback f
         JOIN matches m ON m.id = f.match_id
         JOIN games g ON g.id = m.game_id
         JOIN users u ON u.id = f.user_id
         LEFT JOIN match_seats s ON s.match_id = f.match_id AND s.user_id = f.user_id
        ORDER BY m.played_at DESC, f.match_id DESC, s.place NULLS LAST`
    );
    return rows.map((r) => ({
      matchId: r.match_id, userId: r.user_id, username: r.username, playedAt: iso(r.played_at),
      voided: !!r.voided_at, game: r.game_name, kind: r.game_kind, place: r.place, answers: parseJson(r.answers), updatedAt: iso(r.updated_at),
    }));
  }

  async function getFeedbackResponse(userId) {
    const r = await x.one('SELECT answers, created_at, updated_at FROM feedback_responses WHERE user_id = $1', [userId]);
    return r ? { answers: parseJson(r.answers), createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) } : null;
  }

  async function saveFeedbackResponse(userId, answers) {
    const r = await x.one(
      `INSERT INTO feedback_responses (user_id, answers) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET answers = excluded.answers, updated_at = now()
       RETURNING (xmax = 0) AS inserted`,
      [userId, JSON.stringify(answers)]
    );
    await audit(userId, 'feedback.submit', { updated: !r.inserted });
    return { ...(await getFeedbackResponse(userId)), updated: !r.inserted };
  }

  async function listFeedbackResponses() {
    const rows = await x.query(
      `SELECT r.user_id, r.answers, r.created_at, r.updated_at, u.username
         FROM feedback_responses r JOIN users u ON u.id = r.user_id
        ORDER BY r.updated_at DESC`
    );
    return rows.map((r) => ({ userId: r.user_id, username: r.username, answers: parseJson(r.answers), createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) }));
  }

  async function resetFeedback(actorId) {
    const a = await x.one('SELECT COUNT(*)::int AS n FROM match_feedback');
    const b = await x.one('SELECT COUNT(*)::int AS n FROM feedback_responses');
    const c = await x.one('SELECT COUNT(*)::int AS n FROM pregame_responses');
    await x.query('DELETE FROM match_feedback');
    await x.query('DELETE FROM feedback_responses');
    await x.query('DELETE FROM pregame_responses');
    const deleted = { checkins: a.n, responses: b.n, pregame: c.n };
    await audit(actorId, 'feedback.reset', deleted);
    return deleted;
  }

  async function getPregameResponse(userId) {
    const r = await x.one('SELECT answers, created_at, updated_at FROM pregame_responses WHERE user_id = $1', [userId]);
    return r ? { answers: parseJson(r.answers), createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) } : null;
  }

  async function savePregameResponse(userId, answers) {
    const r = await x.one(
      `INSERT INTO pregame_responses (user_id, answers) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET answers = excluded.answers, updated_at = now()
       RETURNING (xmax = 0) AS inserted`,
      [userId, JSON.stringify(answers)]
    );
    await audit(userId, 'feedback.pregame', { updated: !r.inserted });
    return { ...(await getPregameResponse(userId)), updated: !r.inserted };
  }

  async function listPregameResponses() {
    const rows = await x.query(
      `SELECT r.user_id, r.answers, r.created_at, r.updated_at, u.username
         FROM pregame_responses r JOIN users u ON u.id = r.user_id
        ORDER BY r.updated_at DESC`
    );
    return rows.map((r) => ({ userId: r.user_id, username: r.username, answers: parseJson(r.answers), createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) }));
  }

  return {
    _x: x, _requireGame: requireGame, _resolveSeats: resolveSeats, _writeSeats: writeSeats,
    audit, listAudit,
    getSettings, updateSettings,
    hitRateLimit, resetRateLimit,
    publicUser, getUserById, getUserByUsername, createUser, listUsers, updateUser, setPassword, ensureAdmin, hasAdmin,
    createSession, getSessionUser, deleteSession, purgeExpired,
    listGames, getGameByName, createGame, updateGame,
    createMatch, updateMatch, setMatchVoided, getMatch, listMatches,
    createAdjustment, setAdjustmentVoided, listAdjustments,
    leaderboard, leaderboardDetailed, perGameStats, stats, playerProfile,
    getMatchFeedback, saveMatchFeedback, listMatchFeedback,
    getFeedbackResponse, saveFeedbackResponse, listFeedbackResponses, resetFeedback,
    getPregameResponse, savePregameResponse, listPregameResponses,
  };
}

module.exports = { createStore, NotFoundError };
