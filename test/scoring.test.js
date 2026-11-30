'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSeats, pointsForPlace } = require('../src/scoring');

test('points: 1st = 2, 2nd = 1, 3rd and 4th = 0', () => {
  assert.equal(pointsForPlace(1), 2);
  assert.equal(pointsForPlace(2), 1);
  assert.equal(pointsForPlace(3), 0);
  assert.equal(pointsForPlace(4), 0);
});

test('four humans get points by placement', () => {
  const seats = normalizeSeats([
    { place: 3, userId: 3 }, { place: 1, userId: 1 }, { place: 4, userId: 4 }, { place: 2, userId: 2 },
  ]);
  assert.deepEqual(seats.map((s) => [s.place, s.userId, s.points]), [[1, 1, 2], [2, 2, 1], [3, 3, 0], [4, 4, 0]]);
});

test('bots never receive points, even when they win', () => {
  const seats = normalizeSeats([
    { place: 1, bot: true }, { place: 2, bot: true }, { place: 3, userId: 1 }, { place: 4, userId: 2 },
  ]);
  assert.deepEqual(seats.map((s) => s.points), [0, 0, 0, 0]);
  assert.equal(seats[0].isBot, true);
});

test('two humans + two bots: humans only score what they actually place', () => {
  const seats = normalizeSeats([
    { place: 1, userId: 1 }, { place: 2, bot: true }, { place: 3, userId: 2 }, { place: 4, bot: true },
  ]);
  assert.deepEqual(seats.map((s) => [s.userId, s.points]), [[1, 2], [null, 0], [2, 0], [null, 0]]);
});

test('fewer than 4 seats is rejected unless fillWithBots is set', () => {
  assert.throws(() => normalizeSeats([{ place: 1, userId: 1 }, { place: 2, userId: 2 }]), /Empty seats must be filled by bots/);
});

test('fillWithBots fills the missing places with bots', () => {
  const seats = normalizeSeats([{ place: 1, userId: 1 }, { place: 3, userId: 2 }], { fillWithBots: true });
  assert.equal(seats.length, 4);
  assert.deepEqual(seats.map((s) => s.isBot), [false, true, false, true]);
});

test('rejects duplicate places, duplicate players, bad places, too many seats, no humans', () => {
  const bots = (n) => Array.from({ length: n }, (_, i) => ({ place: i + 1, bot: true }));
  assert.throws(() => normalizeSeats([{ place: 1, userId: 1 }, { place: 1, userId: 2 }, { place: 3, bot: true }, { place: 4, bot: true }]), /used twice/);
  assert.throws(() => normalizeSeats([{ place: 1, userId: 1 }, { place: 2, userId: 1 }, { place: 3, bot: true }, { place: 4, bot: true }]), /one seat/);
  assert.throws(() => normalizeSeats([{ place: 5, userId: 1 }, ...bots(3)]), /between 1 and 4/);
  assert.throws(() => normalizeSeats([{ place: 0, userId: 1 }, ...bots(3)]), /between 1 and 4/);
  assert.throws(() => normalizeSeats([...bots(4), { place: 5, userId: 1 }]), /exactly 4/);
  assert.throws(() => normalizeSeats(bots(4)), /at least one human/);
  assert.throws(() => normalizeSeats([]), /at least one seat/);
});

test('physical games: at least 3 humans, empty seats only at the end', () => {
  const physical = { kind: 'physical' };
  assert.throws(
    () => normalizeSeats([{ place: 1, userId: 1 }, { place: 2, userId: 2 }, { place: 3, bot: true }, { place: 4, bot: true }], physical),
    /at least 3 real players/
  );
  assert.throws(
    () => normalizeSeats([{ place: 1, bot: true }, { place: 2, userId: 1 }, { place: 3, userId: 2 }, { place: 4, userId: 3 }], physical),
    /last places/
  );
  const three = normalizeSeats([{ place: 1, userId: 1 }, { place: 2, userId: 2 }, { place: 3, userId: 3 }, { place: 4, bot: true }], physical);
  assert.deepEqual(three.map((s) => s.points), [2, 1, 0, 0]);
  const four = normalizeSeats([1, 2, 3, 4].map((n) => ({ place: n, userId: n })), physical);
  assert.deepEqual(four.map((s) => s.points), [2, 1, 0, 0]);
});

test('online games need at least 2 real players; bots can sit anywhere', () => {
  const digital = { fillWithBots: true, kind: 'digital' };
  assert.throws(() => normalizeSeats([{ place: 1, userId: 1 }], digital), /Online games need at least 2 real players/);
  const two = normalizeSeats([{ place: 2, userId: 1 }, { place: 4, userId: 2 }], digital);
  assert.deepEqual(two.map((s) => (s.isBot ? 'bot' : s.userId)), ['bot', 1, 'bot', 2]);
  assert.deepEqual(two.map((s) => s.points), [0, 1, 0, 0]);
});
