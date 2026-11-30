'use strict';

const { SEATS_PER_MATCH, POINTS_BY_PLACE, MIN_HUMANS_PHYSICAL, MIN_HUMANS_DIGITAL } = require('./config');

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
  }
}

function pointsForPlace(place) {
  return POINTS_BY_PLACE[place] || 0;
}

/**
 * Normalise and validate the seats of a match.
 *
 * Input: an array of seats, each { place, userId } for a human or
 * { place, bot: true } for a bot. Fewer than SEATS_PER_MATCH entries is
 * allowed only when `fillWithBots` is true, in which case the *remaining
 * lowest* places are given to bots. (A human who wants a higher place than a
 * bot must say so explicitly.)
 *
 * Output: exactly SEATS_PER_MATCH seats sorted by place, each with
 * { place, userId|null, isBot, points }.
 *
 * Rules enforced:
 *  - places are integers 1..SEATS_PER_MATCH, each used exactly once
 *  - at least one human
 *  - a human appears at most once
 *  - bots never receive points
 *  - physical games (kind = 'physical'): at least MIN_HUMANS_PHYSICAL real
 *    players, and empty seats only in the last places
 *  - digital games: at least MIN_HUMANS_DIGITAL real players (bots anywhere)
 */
function normalizeSeats(rawSeats, { fillWithBots = false, kind = 'digital' } = {}) {
  if (!Array.isArray(rawSeats) || rawSeats.length === 0) {
    throw new ValidationError('A match needs at least one seat.');
  }
  if (rawSeats.length > SEATS_PER_MATCH) {
    throw new ValidationError(`A match has exactly ${SEATS_PER_MATCH} seats.`);
  }

  const seats = [];
  const usedPlaces = new Set();
  const usedUsers = new Set();

  for (const raw of rawSeats) {
    if (!raw || typeof raw !== 'object') throw new ValidationError('Invalid seat.');
    const place = Number(raw.place);
    if (!Number.isInteger(place) || place < 1 || place > SEATS_PER_MATCH) {
      throw new ValidationError(`Place must be between 1 and ${SEATS_PER_MATCH}.`);
    }
    if (usedPlaces.has(place)) throw new ValidationError(`Place ${place} is used twice.`);
    usedPlaces.add(place);

    const isBot = raw.bot === true || raw.userId === null || raw.userId === undefined;
    if (isBot) {
      seats.push({ place, userId: null, isBot: true });
      continue;
    }
    const userId = Number(raw.userId);
    if (!Number.isInteger(userId) || userId <= 0) throw new ValidationError('Invalid player.');
    if (usedUsers.has(userId)) throw new ValidationError('A player can only take one seat in a match.');
    usedUsers.add(userId);
    seats.push({ place, userId, isBot: false });
  }

  if (seats.length < SEATS_PER_MATCH) {
    if (!fillWithBots) {
      throw new ValidationError(
        `A match has exactly ${SEATS_PER_MATCH} seats. Empty seats must be filled by bots.`
      );
    }
    for (let place = 1; place <= SEATS_PER_MATCH; place++) {
      if (!usedPlaces.has(place)) seats.push({ place, userId: null, isBot: true });
    }
  }

  if (usedUsers.size === 0) throw new ValidationError('A match needs at least one human player.');

  seats.sort((a, b) => a.place - b.place);

  if (kind === 'physical') {
    if (usedUsers.size < MIN_HUMANS_PHYSICAL) {
      throw new ValidationError(
        `Physical games need at least ${MIN_HUMANS_PHYSICAL} real players to count (this one has ${usedUsers.size}).`
      );
    }
    // No real bots at a table: empty seats must come after every person.
    const lastHuman = Math.max(...seats.filter((s) => !s.isBot).map((s) => s.place));
    if (seats.some((s) => s.isBot && s.place < lastHuman)) {
      throw new ValidationError('In a physical game, the empty seats must be the last places.');
    }
  } else if (usedUsers.size < MIN_HUMANS_DIGITAL) {
    throw new ValidationError(
      `Online games need at least ${MIN_HUMANS_DIGITAL} real players to count (this one has ${usedUsers.size}).`
    );
  }

  return seats
    .sort((a, b) => a.place - b.place)
    .map((s) => ({ ...s, points: s.isBot ? 0 : pointsForPlace(s.place) }));
}

module.exports = { normalizeSeats, pointsForPlace, ValidationError };
