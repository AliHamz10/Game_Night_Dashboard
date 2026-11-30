'use strict';

const express = require('express');
const { ValidationError } = require('../scoring');
const { SECTION_QUESTIONS, PREGAME, validateAnswers, pruneHidden, forClient } = require('../feedback-questions');

/**
 * Player-facing feedback: the end-of-night questionnaire. Mounted at
 * /api/feedback. Admin-side feedback lives under /api/admin.
 */
module.exports = function feedbackRoutes({ store, auth }) {
  const r = express.Router();

  r.get('/questions', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    const { feedbackOpen } = await store.getSettings();
    res.json({ ...forClient(), open: feedbackOpen });
  });

  r.get('/mine', auth.requireUser, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ response: await store.getFeedbackResponse(req.user.id) });
  });

  // Pre-game questions: offered once right after sign-up, always open, all optional.
  r.get('/pregame/mine', auth.requireUser, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ response: await store.getPregameResponse(req.user.id) });
  });

  r.put('/pregame', auth.requireUser, async (req, res) => {
    if (!(await store.hitRateLimit(`pregame:${req.user.id}`, { max: 20, windowMs: 10 * 60 * 1000 }))) {
      return res.status(429).json({ error: 'Too many submissions. Try again in a few minutes.' });
    }
    const answers = validateAnswers(PREGAME, req.body?.answers);
    res.json({ response: await store.savePregameResponse(req.user.id, answers) });
  });

  r.put('/', auth.requireUser, async (req, res) => {
    const { feedbackOpen } = await store.getSettings();
    if (!feedbackOpen) return res.status(403).json({ error: 'Feedback is closed right now.' });
    if (!(await store.hitRateLimit(`feedback:${req.user.id}`, { max: 30, windowMs: 10 * 60 * 1000 }))) {
      return res.status(429).json({ error: 'Too many submissions. Try again in a few minutes.' });
    }
    const answers = pruneHidden(validateAnswers(SECTION_QUESTIONS, req.body?.answers));
    if (!answers.played) throw new ValidationError('Tell us which versions you played first.');
    res.json({ response: await store.saveFeedbackResponse(req.user.id, answers) });
  });

  return r;
};
