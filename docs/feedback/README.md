# Feedback for the game-night test evening

| File | What it is |
| --- | --- |
| `questions.json` | The single source of truth for every question. The PDF and the dashboard feature are both generated from it. Edit this, not the others. |
| `game-night-feedback-questionnaire.pdf` | Printable. Page 1: two match check-in cards per sheet for the organiser at the table. Pages 2 to 5: the full questionnaire players fill in themselves. |
| `BUILD_PROMPT.md` | The spec both flows were built from (kept for reference). |
| `make_pdf.py` | Regenerates the PDF: `python3 docs/feedback/make_pdf.py docs/feedback/questions.json docs/feedback/game-night-feedback-questionnaire.pdf` (needs `reportlab`). |

## How the two flows fit together

1. **While recording a match** (Admin, Record match) the organiser asks each real
   player the six quick questions out loud and taps the answers. Under a minute
   per player, tied to that exact match, game and version (physical or digital).
   This is where most of the useful data comes from, because it is fresh.
2. **At the end of the night** players open Feedback on their phone and fill in
   the longer questionnaire once. Sections for physical, digital and the
   comparison only appear for the versions they played.

Both flows are built into the app:

- **Admin, Record match**: after "Save result" the "Ask the table" panel appears
  with one tab per real player. Also reachable later from Admin, Matches
  ("Ask feedback" / "Feedback ✓ n") and Admin, Feedback, match id in the URL.
- **Players**: Admin, Feedback (or Settings) has "Open feedback". Players then
  see a "Give feedback" button on the leaderboard and `#/feedback` on their phone.
- **Results**: Admin, Feedback shows headline numbers, table-versus-phone and
  per-game breakdowns, every answer's distribution, all free-text answers, two
  CSV exports and a reset for the next evening.

The PDF is the paper fallback if phones or Wi-Fi fail: one check-in sheet
covers two matches, and the questionnaire pages are handed out at the end.
