'use strict';

/**
 * Aggregates feedback rows into the numbers the admin results page shows.
 * Pure functions, no database, so they are easy to test.
 */
const { QUICK, PREGAME, SECTION_QUESTIONS, scale5 } = require('./feedback-questions');

const round1 = (n) => Math.round(n * 10) / 10;

function average(values) {
  const nums = values.filter((v) => typeof v === 'number');
  return nums.length ? round1(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
}

/** Net promoter score from 0-10 answers: % promoters (9-10) minus % detractors (0-6). */
function nps(values) {
  const nums = values.filter((v) => typeof v === 'number');
  if (!nums.length) return null;
  const promoters = nums.filter((v) => v >= 9).length;
  const detractors = nums.filter((v) => v <= 6).length;
  return Math.round(((promoters - detractors) / nums.length) * 100);
}

const share = (values, pred) => {
  const answered = values.filter((v) => v !== undefined);
  return answered.length ? Math.round((answered.filter(pred).length / answered.length) * 100) : null;
};

/** Distribution for one question: [{ label, value, count }] over its scale/options. */
function distribution(q, values) {
  const answered = values.filter((v) => v !== undefined);
  let buckets;
  if (q.type === 'single') buckets = q.options.map((o) => ({ label: o, value: o }));
  else if (q.type === 'nps') buckets = Array.from({ length: 11 }, (_, i) => ({ label: String(i), value: i }));
  else if (q.type === 'likert') buckets = scale5.map((l, i) => ({ label: l, value: i + 1 }));
  else buckets = Array.from({ length: 5 }, (_, i) => ({ label: String(i + 1), value: i + 1 }));
  return {
    id: q.id, label: q.label, type: q.type, answered: answered.length,
    average: ['rating', 'likert', 'nps'].includes(q.type) ? average(answered) : null,
    buckets: buckets.map((b) => ({ ...b, count: answered.filter((v) => v === b.value).length })),
  };
}

function textAnswers(questions, rows, context) {
  const out = [];
  for (const q of questions) {
    if (q.type !== 'text') continue;
    const items = rows
      .filter((r) => typeof r.answers[q.id] === 'string')
      .map((r) => ({ text: r.answers[q.id], ...context(r) }));
    if (items.length) out.push({ id: q.id, label: q.label, items });
  }
  return out;
}

function groupBy(rows, keyFn) {
  const map = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  return map;
}

function checkinGroup(label, rows) {
  const v = (id) => rows.map((r) => r.answers[id]);
  return {
    label,
    count: rows.length,
    fun: average(v('q_fun')),
    clear: average(v('q_clear')),
    tooLong: share(v('q_length'), (x) => x === 'Too long'),
    problems: share(v('q_issue'), (x) => x !== 'None'),
    again: share(v('q_again'), (x) => x === 'Yes'),
  };
}

/**
 * @param checkins rows from store.listMatchFeedback()
 * @param responses rows from store.listFeedbackResponses()
 */
function summarize(checkins, responses, pregame = []) {
  const live = checkins.filter((r) => !r.voided);
  const cv = (id) => live.map((r) => r.answers[id]);
  const rv = (id) => responses.map((r) => r.answers[id]);
  const ctx = (r) => ({ username: r.username, game: r.game, kind: r.kind, matchId: r.matchId, when: r.updatedAt });
  return {
    counts: { checkins: live.length, checkinsVoided: checkins.length - live.length, responses: responses.length, pregame: pregame.length },
    headline: {
      fun: average(cv('q_fun')),
      clear: average(cv('q_clear')),
      againTonight: share(cv('q_again'), (x) => x === 'Yes'),
      problems: share(cv('q_issue'), (x) => x !== 'None'),
      overallFun: average(rv('fun')),
      nps: nps(rv('nps')),
      playAgain: share(rv('again'), (x) => x === 'Definitely' || x === 'Probably'),
    },
    byKind: [...groupBy(live, (r) => r.kind)].map(([k, rows]) => checkinGroup(k, rows)).sort((a, b) => a.label.localeCompare(b.label)),
    byGame: [...groupBy(live, (r) => `${r.game}|${r.kind}`)]
      .map(([k, rows]) => ({ ...checkinGroup(k.split('|')[0], rows), kind: k.split('|')[1] }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
    quick: QUICK.filter((q) => q.type !== 'text').map((q) => distribution(q, cv(q.id))),
    questionnaire: SECTION_QUESTIONS.filter((q) => q.type !== 'text').map((q) => distribution(q, rv(q.id))),
    quickText: textAnswers(QUICK, live, ctx),
    questionnaireText: textAnswers(SECTION_QUESTIONS, responses, (r) => ({ username: r.username, when: r.updatedAt })),
    pregame: PREGAME.filter((q) => q.type !== 'text').map((q) => distribution(q, pregame.map((r) => r.answers[q.id]))),
    pregameText: textAnswers(PREGAME, pregame, (r) => ({ username: r.username, when: r.updatedAt })),
  };
}

module.exports = { summarize, average, nps, distribution };
