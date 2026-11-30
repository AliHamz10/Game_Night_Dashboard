'use strict';

/**
 * The feedback question set. `docs/feedback/questions.json` is the single
 * source of truth (the printable PDF is generated from the same file).
 *
 *   quick:    six questions an organiser asks each player at the table while
 *             recording a match (stored per match + player).
 *   sections: the end-of-night questionnaire players fill in themselves
 *             (stored once per player). Sections can carry `showIf`.
 *
 * Question types: text, single (options), rating (1-5), nps (0-10),
 * likert (1-5, labelled with scale5).
 */
const { ValidationError } = require('./scoring');

const raw = require('../docs/feedback/questions.json');

const TYPES = new Set(['text', 'single', 'rating', 'nps', 'likert']);
const TEXT_MAX = 500;

function checkQuestion(q, where) {
  if (!q || typeof q.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(q.id)) throw new Error(`${where}: bad question id`);
  if (!TYPES.has(q.type)) throw new Error(`${where}: unknown type ${q.type} on ${q.id}`);
  if (typeof q.label !== 'string' || !q.label) throw new Error(`${where}: ${q.id} has no label`);
  if (q.type === 'single' && (!Array.isArray(q.options) || q.options.length < 2)) throw new Error(`${where}: ${q.id} needs options`);
}

const seen = new Set();
for (const q of raw.quick.questions) { checkQuestion(q, 'quick'); seen.add(q.id); }
for (const q of raw.pregame.questions) {
  checkQuestion(q, 'pregame');
  if (seen.has(q.id)) throw new Error(`duplicate question id ${q.id}`);
  seen.add(q.id);
}
for (const s of raw.sections) {
  if (!s.id || !s.title || !Array.isArray(s.questions)) throw new Error('bad section in questions.json');
  for (const q of s.questions) {
    checkQuestion(q, s.id);
    if (seen.has(q.id)) throw new Error(`duplicate question id ${q.id}`);
    seen.add(q.id);
  }
}

const QUICK = Object.freeze(raw.quick.questions);
const PREGAME = Object.freeze(raw.pregame.questions);
const SECTIONS = Object.freeze(raw.sections);
const SECTION_QUESTIONS = Object.freeze(SECTIONS.flatMap((s) => s.questions));

/**
 * Validate a map of answers against a question list. Unknown ids are
 * rejected, every value must suit its question, and empty values are dropped
 * so that "no answer" is simply absent. Returns the cleaned object.
 */
function validateAnswers(questions, answers) {
  if (answers === undefined || answers === null) return {};
  if (typeof answers !== 'object' || Array.isArray(answers)) throw new ValidationError('Answers must be an object.');
  const byId = new Map(questions.map((q) => [q.id, q]));
  const clean = {};
  for (const [id, value] of Object.entries(answers)) {
    const q = byId.get(id);
    if (!q) throw new ValidationError(`Unknown question "${id}".`);
    if (value === null || value === undefined || value === '') continue;
    switch (q.type) {
      case 'text': {
        const text = String(value).trim();
        if (!text) continue;
        if (text.length > TEXT_MAX) throw new ValidationError(`"${q.label}" is too long (max ${TEXT_MAX} characters).`);
        clean[id] = text;
        break;
      }
      case 'single':
        if (!q.options.includes(value)) throw new ValidationError(`"${q.label}": pick one of the given options.`);
        clean[id] = value;
        break;
      case 'rating':
      case 'likert':
      case 'nps': {
        const n = Number(value);
        const [lo, hi] = q.type === 'nps' ? [0, 10] : [1, 5];
        if (!Number.isInteger(n) || n < lo || n > hi) throw new ValidationError(`"${q.label}": answer must be a whole number from ${lo} to ${hi}.`);
        clean[id] = n;
        break;
      }
      default:
        throw new ValidationError(`Unknown question type for "${id}".`);
    }
  }
  return clean;
}

/** Which sections apply given the answers so far (honours `showIf`). */
function visibleSections(answers = {}) {
  return SECTIONS.filter((s) => {
    if (!s.showIf) return true;
    return Object.entries(s.showIf).every(([qid, allowed]) => allowed.includes(answers[qid]));
  });
}

/** Strip answers that belong to sections hidden by the current answers. */
function pruneHidden(answers) {
  const keep = new Set(visibleSections(answers).flatMap((s) => s.questions.map((q) => q.id)));
  return Object.fromEntries(Object.entries(answers).filter(([id]) => keep.has(id)));
}

const forClient = () => ({
  title: raw.title,
  intro: raw.intro,
  scale5: raw.scale5,
  quick: { title: raw.quick.title, intro: raw.quick.intro, questions: QUICK },
  pregame: { title: raw.pregame.title, intro: raw.pregame.intro, questions: PREGAME },
  sections: SECTIONS,
});

module.exports = { QUICK, PREGAME, SECTIONS, SECTION_QUESTIONS, validateAnswers, visibleSections, pruneHidden, forClient, scale5: raw.scale5 };
