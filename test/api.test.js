'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../src/db');
const { createApp } = require('../src/app');
const { createStore } = require('../src/store');
const { hashPassword } = require('../src/auth');
const { loadConfig } = require('../src/config');

const GAME_KEY = 'test-game-key';

/**
 * Embedded Postgres in memory by default. Set TEST_DATABASE_URL (a server
 * where we may CREATE DATABASE) to run against real Postgres via `pg`.
 */
async function testDatabase() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return { pgliteDir: 'memory://' };
  const { Client } = require('pg');
  const name = `gn_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = new Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const u = new URL(url);
  u.pathname = `/${name}`;
  return { databaseUrl: u.toString() };
}

async function startServer() {
  const db = await openDatabase(await testDatabase());
  const config = { ...loadConfig({}), gameApiKey: GAME_KEY };
  await createStore(db).createUser({ username: 'admin', passwordHash: hashPassword('adminpass'), isAdmin: true });
  const { app } = createApp({ db, config });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)).then(() => db.close()) };
}

/** Minimal cookie-keeping client. */
function client(base) {
  let cookie = '';
  async function call(method, path, body, headers = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie();
    for (const c of set) {
      const [pair] = c.split(';');
      cookie = pair.endsWith('=') ? '' : pair;
    }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  }
  return {
    get: (p, h) => call('GET', p, undefined, h),
    post: (p, b, h) => call('POST', p, b ?? {}, h),
    put: (p, b) => call('PUT', p, b),
    patch: (p, b) => call('PATCH', p, b),
  };
}

test('full game-night flow', async (t) => {
  const srv = await startServer();
  t.after(srv.close);

  const admin = client(srv.base);
  const ali = client(srv.base);
  const sara = client(srv.base);
  const anon = client(srv.base);

  await t.test('players can register and log in with name + password', async () => {
    let r = await ali.post('/api/auth/register', { username: 'Ali', password: 'secret1' });
    assert.equal(r.status, 201);
    assert.equal(r.data.user.username, 'Ali');
    assert.equal(r.data.user.isAdmin, false);

    r = await sara.post('/api/auth/register', { username: 'Sara', password: 'secret2' });
    assert.equal(r.status, 201);

    r = await anon.post('/api/auth/register', { username: 'ali', password: 'whatever' });
    assert.equal(r.status, 400, 'names are case-insensitive unique');

    r = await anon.post('/api/auth/register', { username: 'x', password: 'secret' });
    assert.equal(r.status, 400);
    r = await anon.post('/api/auth/register', { username: 'Valid Name', password: '123' });
    assert.equal(r.status, 400);

    r = await anon.post('/api/auth/login', { username: 'ali', password: 'nope' });
    assert.equal(r.status, 401);

    r = await admin.post('/api/auth/login', { username: 'admin', password: 'adminpass' });
    assert.equal(r.status, 200);
    assert.equal(r.data.user.isAdmin, true);

    r = await ali.get('/api/meta');
    assert.equal(r.data.user.username, 'Ali');
    assert.deepEqual(r.data.rules.pointsByPlace, { 1: 2, 2: 1, 3: 0, 4: 0 });
  });

  await t.test('admin area is protected', async () => {
    assert.equal((await anon.get('/api/admin/users')).status, 401);
    assert.equal((await ali.get('/api/admin/users')).status, 403);
    assert.equal((await admin.get('/api/admin/users')).status, 200);
  });

  let users;
  let catan;
  let uno;
  await t.test('admin creates games', async () => {
    let r = await admin.post('/api/admin/games', { name: 'Catan', kind: 'physical' });
    assert.equal(r.status, 201);
    catan = r.data.game;
    r = await admin.post('/api/admin/games', { name: 'Uno Online', kind: 'digital' });
    assert.equal(r.status, 201);
    uno = r.data.game;
    r = await admin.post('/api/admin/games', { name: 'catan', kind: 'physical' });
    assert.equal(r.status, 400, 'duplicate names rejected');
    users = Object.fromEntries((await admin.get('/api/admin/users')).data.users.map((u) => [u.username, u.id]));
  });

  let matchId;
  await t.test('admin records a 4-seat match; 1st = 2 pts, 2nd = 1 pt', async () => {
    let r = await admin.post('/api/admin/matches', {
      gameId: uno.id,
      seats: [
        { place: 1, userId: users.Ali },
        { place: 2, userId: users.Sara },
        { place: 3, userId: null },
        { place: 4, userId: null },
      ],
    });
    assert.equal(r.status, 201, JSON.stringify(r.data));
    matchId = r.data.match.id;

    r = await anon.get('/api/leaderboard');
    const lb = Object.fromEntries(r.data.leaderboard.map((x) => [x.username, x]));
    assert.equal(lb.Ali.points, 2);
    assert.equal(lb.Ali.rank, 1);
    assert.equal(lb.Sara.points, 1);
    assert.equal(lb.admin, undefined, 'admin with no games is hidden from the leaderboard');
  });

  await t.test('a match must have exactly 4 seats (no 2-player farming)', async () => {
    const r = await admin.post('/api/admin/matches', {
      gameId: uno.id,
      seats: [{ place: 1, userId: users.Ali }, { place: 2, userId: users.Sara }],
    });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /bots/);
  });

  await t.test('physical games need 3+ real players with empty seats last', async () => {
    const bot = (place) => ({ place, userId: null });
    let r = await admin.post('/api/admin/matches', {
      gameId: catan.id, seats: [{ place: 1, userId: users.Ali }, { place: 2, userId: users.Sara }, bot(3), bot(4)],
    });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /at least 3 real players/);

    // A digital match can't be switched to a physical game if it breaks the rule.
    const { matches } = (await admin.get('/api/admin/matches')).data;
    r = await admin.put(`/api/admin/matches/${matches[0].id}`, { gameId: catan.id });
    assert.equal(r.status, 400);
  });

  await t.test('editing a match recomputes the leaderboard', async () => {
    const r = await admin.put(`/api/admin/matches/${matchId}`, {
      seats: [
        { place: 1, userId: users.Sara },
        { place: 2, userId: null },
        { place: 3, userId: users.Ali },
        { place: 4, userId: null },
      ],
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const lb = Object.fromEntries((await anon.get('/api/leaderboard')).data.leaderboard.map((x) => [x.username, x]));
    assert.equal(lb.Sara.points, 2);
    assert.equal(lb.Ali.points, 0);
  });

  await t.test('adjustments add/subtract points and can be voided', async () => {
    let r = await admin.post('/api/admin/adjustments', { userId: users.Ali, points: 3, reason: 'Won Jenga' });
    assert.equal(r.status, 201);
    const adjId = r.data.adjustment.id;
    let lb = Object.fromEntries((await anon.get('/api/leaderboard')).data.leaderboard.map((x) => [x.username, x]));
    assert.equal(lb.Ali.points, 3);
    assert.equal(lb.Ali.adjustmentPoints, 3);

    r = await admin.post('/api/admin/adjustments', { userId: users.Ali, points: 0, reason: 'x' });
    assert.equal(r.status, 400);
    r = await admin.post('/api/admin/adjustments', { userId: users.Ali, points: 1, reason: '' });
    assert.equal(r.status, 400);

    r = await admin.post(`/api/admin/adjustments/${adjId}/void`);
    assert.equal(r.status, 200);
    lb = Object.fromEntries((await anon.get('/api/leaderboard')).data.leaderboard.map((x) => [x.username, x]));
    assert.equal(lb.Ali.points, 0);
  });

  await t.test('voiding a match removes its points; restoring brings them back', async () => {
    await admin.post(`/api/admin/matches/${matchId}/void`, { reason: 'test' });
    let lb = Object.fromEntries((await anon.get('/api/leaderboard')).data.leaderboard.map((x) => [x.username, x]));
    assert.equal(lb.Sara.points, 0);
    await admin.post(`/api/admin/matches/${matchId}/restore`);
    lb = Object.fromEntries((await anon.get('/api/leaderboard')).data.leaderboard.map((x) => [x.username, x]));
    assert.equal(lb.Sara.points, 2);
  });

  await t.test('game API: requires key, fills empty seats with bots, is idempotent', async () => {
    const payload = {
      game: 'Uno Online',
      externalId: 'room-1-round-1',
      seats: [{ place: 2, username: 'ali' }, { place: 4, username: 'Sara' }],
    };
    let r = await anon.post('/api/integration/matches', payload);
    assert.equal(r.status, 401);
    r = await anon.post('/api/integration/matches', payload, { Authorization: 'Bearer wrong' });
    assert.equal(r.status, 401);

    const auth = { Authorization: `Bearer ${GAME_KEY}` };
    r = await anon.post('/api/integration/matches', payload, auth);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.deepEqual(r.data.match.seats.map((s) => (s.isBot ? 'bot' : s.username)), ['bot', 'Ali', 'bot', 'Sara']);
    assert.deepEqual(r.data.match.seats.map((s) => s.points), [0, 1, 0, 0]);

    r = await anon.post('/api/integration/matches', payload, auth);
    assert.equal(r.status, 200);
    assert.equal(r.data.duplicate, true);

    r = await anon.post('/api/integration/matches', { ...payload, externalId: 'x', game: 'Nope' }, auth);
    assert.equal(r.status, 400);
    r = await anon.post('/api/integration/matches', { ...payload, externalId: 'y', seats: [{ place: 1, username: 'ghost' }] }, auth);
    assert.equal(r.status, 400);

    const lb = Object.fromEntries((await anon.get('/api/leaderboard')).data.leaderboard.map((x) => [x.username, x]));
    assert.equal(lb.Ali.points, 1);
    assert.equal(lb.Ali.played, 2);
  });

  await t.test('player profile shows matches and adjustments', async () => {
    const r = await anon.get(`/api/players/${users.Ali}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.standing.username, 'Ali');
    assert.equal(r.data.matches.length, 2);
  });

  await t.test('closing registration blocks new sign-ups', async () => {
    let r = await admin.patch('/api/admin/settings', { registrationOpen: false });
    assert.equal(r.data.settings.registrationOpen, false);
    r = await anon.post('/api/auth/register', { username: 'Late Comer', password: 'secret1' });
    assert.equal(r.status, 403);
    await admin.patch('/api/admin/settings', { registrationOpen: true });
  });

  await t.test('deactivating a player logs them out and hides them', async () => {
    let r = await admin.patch(`/api/admin/users/${users.Sara}`, { isActive: false });
    assert.equal(r.status, 200);
    r = await sara.get('/api/auth/me');
    assert.equal(r.status, 401);
    const names = (await anon.get('/api/leaderboard')).data.leaderboard.map((x) => x.username);
    assert.ok(!names.includes('Sara'));
    r = await admin.patch(`/api/admin/users/${users.Sara}`, { isActive: true });
    assert.equal(r.status, 200);
  });

  await t.test('admin cannot demote themselves', async () => {
    const me = (await admin.get('/api/auth/me')).data.user;
    const r = await admin.patch(`/api/admin/users/${me.id}`, { isAdmin: false });
    assert.equal(r.status, 400);
  });

  await t.test('password change keeps current session, admin reset logs out', async () => {
    let r = await ali.post('/api/auth/password', { currentPassword: 'wrong', newPassword: 'newsecret' });
    assert.equal(r.status, 400);
    r = await ali.post('/api/auth/password', { currentPassword: 'secret1', newPassword: 'newsecret' });
    assert.equal(r.status, 200);
    assert.equal((await ali.get('/api/auth/me')).status, 200);

    r = await admin.patch(`/api/admin/users/${users.Ali}`, { password: 'resetpass' });
    assert.equal(r.status, 200);
    assert.equal((await ali.get('/api/auth/me')).status, 401);
    r = await ali.post('/api/auth/login', { username: 'Ali', password: 'resetpass' });
    assert.equal(r.status, 200);
  });

  await t.test('cross-origin writes are blocked', async () => {
    const r = await admin.post('/api/admin/adjustments', { userId: users.Ali, points: 5, reason: 'csrf' }, { Origin: 'https://evil.example' });
    assert.equal(r.status, 403);
  });

  await t.test('audit log records admin actions', async () => {
    const r = await admin.get('/api/admin/audit');
    const actions = new Set(r.data.entries.map((e) => e.action));
    for (const a of ['match.create', 'match.update', 'match.void', 'adjustment.create', 'game.create', 'user.update']) {
      assert.ok(actions.has(a), `missing ${a}`);
    }
  });

  await t.test('CSV export', async () => {
    const r = await admin.get('/api/admin/export/leaderboard.csv');
    assert.equal(r.status, 200);
    assert.match(r.data, /^"Rank","Player","Points"/);
  });

  await t.test('logout ends the session', async () => {
    await ali.post('/api/auth/logout');
    assert.equal((await ali.get('/api/auth/me')).status, 401);
  });
});

test('login is rate limited', async (t) => {
  const srv = await startServer();
  t.after(srv.close);
  const c = client(srv.base);
  let last;
  for (let i = 0; i < 21; i++) last = await c.post('/api/auth/login', { username: 'admin', password: 'bad' });
  assert.equal(last.status, 429);
});

test('leaderboard details: movement, form, streaks, per-game stats', async (t) => {
  const srv = await startServer();
  t.after(srv.close);
  const admin = client(srv.base);
  await admin.post('/api/auth/login', { username: 'admin', password: 'adminpass' });
  const ids = {};
  for (const n of ['Amy', 'Ben', 'Cat']) ids[n] = (await admin.post('/api/admin/users', { username: n, password: 'secret1' })).data.user.id;
  const kart = (await admin.post('/api/admin/games', { name: 'Kart', kind: 'digital' })).data.game.id;
  const at = (min) => new Date(Date.UTC(2026, 0, 1, 20, min)).toISOString();
  const play = (order, min) => admin.post('/api/admin/matches', {
    gameId: kart, playedAt: at(min),
    seats: order.map((n, i) => ({ place: i + 1, userId: n ? ids[n] : null })),
  });

  // First match: no movement info yet.
  await play(['Amy', 'Ben', null, null], 0);
  let lb = (await admin.get('/api/leaderboard')).data.leaderboard;
  let by = Object.fromEntries(lb.map((r) => [r.username, r]));
  assert.equal(by.Amy.movement, null);
  assert.deepEqual(by.Amy.form, [1]);
  assert.equal(by.Amy.winStreak, 1);

  // Ben wins twice: overtakes Amy (Amy 2 pts, Ben 1 + 2 + 2 = 5).
  await play(['Ben', 'Cat', 'Amy', null], 10);
  await play(['Ben', null, 'Amy', 'Cat'], 20);
  lb = (await admin.get('/api/leaderboard')).data.leaderboard;
  by = Object.fromEntries(lb.map((r) => [r.username, r]));
  assert.equal(by.Ben.rank, 1);
  assert.equal(by.Ben.movement, 0, 'Ben was already 1st before the last match');
  assert.equal(by.Ben.winStreak, 2);
  assert.deepEqual(by.Ben.form, [1, 1, 2], 'newest first');
  assert.deepEqual(by.Amy.form, [3, 3, 1]);
  assert.equal(by.Amy.winStreak, 0);
  assert.equal(Math.round(by.Ben.winRate * 100), 67);

  // Cat wins next: climbs from 3rd to 2nd (Cat 1 + 2 = 3 > Amy 2).
  await play(['Cat', null, 'Amy', null], 30);
  lb = (await admin.get('/api/leaderboard')).data.leaderboard;
  by = Object.fromEntries(lb.map((r) => [r.username, r]));
  assert.equal(by.Cat.rank, 2);
  assert.equal(by.Cat.movement, 1);
  assert.equal(by.Amy.movement, -1);

  // Per-game stats on the player page.
  const prof = (await admin.get(`/api/players/${ids.Ben}`)).data;
  assert.equal(prof.games.length, 1);
  assert.deepEqual(
    { name: prof.games[0].name, played: prof.games[0].played, wins: prof.games[0].wins, points: prof.games[0].points },
    { name: 'Kart', played: 3, wins: 2, points: 5 }
  );
  assert.deepEqual(prof.standing.form, [1, 1, 2]);
});

test('event name: admins set it, everyone sees it in /api/meta', async (t) => {
  const srv = await startServer();
  t.after(srv.close);
  const admin = client(srv.base);
  const anon = client(srv.base);
  assert.equal((await anon.get('/api/meta')).data.eventName, 'Game Night');
  await admin.post('/api/auth/login', { username: 'admin', password: 'adminpass' });
  let r = await admin.patch('/api/admin/settings', { eventName: 'Test Evening · 28 Nov' });
  assert.equal(r.status, 200);
  assert.equal(r.data.settings.eventName, 'Test Evening · 28 Nov');
  assert.equal((await anon.get('/api/meta')).data.eventName, 'Test Evening · 28 Nov');
  r = await admin.patch('/api/admin/settings', { eventName: '' });
  assert.equal(r.status, 400);
  r = await anon.patch('/api/admin/settings', { eventName: 'Hacked' });
  assert.equal(r.status, 401);
});

test('game API lookups and status flag', async (t) => {
  const srv = await startServer();
  t.after(srv.close);
  const anon = client(srv.base);
  const auth = { Authorization: `Bearer ${GAME_KEY}` };
  assert.equal((await anon.get('/api/meta')).data.gameApiEnabled, true);
  assert.equal((await anon.get('/api/integration/players')).status, 401);
  assert.equal((await anon.get('/api/integration/games', { Authorization: 'Bearer nope' })).status, 401);

  const admin = client(srv.base);
  await admin.post('/api/auth/login', { username: 'admin', password: 'adminpass' });
  await admin.post('/api/admin/users', { username: 'Kim', password: 'secret1' });
  await admin.post('/api/admin/games', { name: 'Kart', kind: 'digital' });

  const players = (await anon.get('/api/integration/players', auth)).data.players.map((p) => p.username);
  assert.ok(players.includes('Kim'));
  assert.ok(!('password_hash' in (await anon.get('/api/integration/players', auth)).data.players[0]));
  assert.deepEqual((await anon.get('/api/integration/games', auth)).data.games, [{ name: 'Kart', kind: 'digital' }]);
});

test('game API refuses physical games (admins enter those)', async (t) => {
  const srv = await startServer();
  t.after(srv.close);
  const admin = client(srv.base);
  await admin.post('/api/auth/login', { username: 'admin', password: 'adminpass' });
  for (const n of ['Ann', 'Bob', 'Cid']) await admin.post('/api/admin/users', { username: n, password: 'secret1' });
  await admin.post('/api/admin/games', { name: 'Catan', kind: 'physical' });
  const r = await client(srv.base).post('/api/integration/matches', {
    game: 'Catan', seats: [{ place: 1, username: 'Ann' }, { place: 2, username: 'Bob' }, { place: 3, username: 'Cid' }],
  }, { Authorization: `Bearer ${GAME_KEY}` });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /physical game/);
});
