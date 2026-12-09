# 013 Career recommendations — product proposal, round 1 (not approved)

Story US-22 (backlog sheet): "As a student, I want to receive personalized career recommendations based on my skills and
academic profile so that I can understand suitable career directions." System must: generate personalized career
directions from skills + academic profile; present each clearly (role / track name + brief rationale); refresh when the
academic profile or reviewed skills change; show an informative prompt when data is insufficient. Constraints: reviewed
skills + academic info required; student sees only their own; applications out of scope; learning roadmaps and course
suggestions deferred. QA: complete profile → directions with clear rationale, refreshed after edits; insufficient data →
no full list, no unhandled error, a prompt to complete profile/skills.

## Owner decisions so far

- Directions come from a **fixed catalogue of ~25–30 career tracks** (Backend developer, Data analyst, QA engineer, …),
  each tied to one opportunity field (`src/catalog/enums.py` VacancyField) and a set of core skills. **AI picks from the
  catalogue** and writes the rationale; it never invents track names.
- **Own page** `/app/career`, nav "Career" (Matches · Opportunities · Career · Applications).
- Each direction shows: name + rationale, skills you have / lack, a degree of fit, a link to opportunities.
- Owner's challenge: make it genuinely useful — concrete "what to learn" grounded in what opportunities ask for — but
  postings of one role differ by stack (Backend PHP vs Backend Python are different things).

## Proposal (Claude, to be attacked)

1. **Refresh automatically on open.** The AI result (chosen tracks + rationale) is stored; when skills or academic data
   changed since it was made, opening the page re-runs it in the background (old result shown, marked "updating"), like
   010's reason sentences (~12 s, ~$0.0005 a run, DeepSeek via OpenRouter, reasoning low). Soft daily cap per student.
   Rationale vs 008, which uses an Update button: 008 runs took 75–291 s with a limit of 5/day, so auto-runs would burn
   the limit on every edit.
2. **Direction** = catalogue track; AI picks 3 and writes a rationale grounded in profile facts (major, projects, skills).
3. **"Your stack" inside a track:** take active opportunities of the track's field whose required skills include at
   least one of the student's skills (Python student → Python backend postings, not PHP). If none, use the most common
   entry stack in that field and say so.
4. **"Learn next" with a payoff:** 2–3 skills not on the profile, ranked by frequency in those near postings ("Docker —
   asked by 7 of 12 Python backend openings"), each with "+N opportunities you would match at 50 %+" computed with the
   010 match formula (`src/matching/score.py`). No AI for numbers. No courses/roadmaps.
5. **Fit:** 3-bar signal from the share of the track's core skills on the profile, plus "You match 4 of 12 open
   opportunities in this track".
6. **Link:** "See N opportunities" → Opportunities catalogue filtered by the track's field.
7. **Thin data:** fewer than 3 near postings → show the catalogue's "typical skills for this role" instead of
   frequencies, never pretend it is market data.
8. **Insufficient profile:** as 008 — a student profile (studies required) and at least 5 saved (reviewed) skills; else a
   prompt to complete them.

Known weakness: the platform has few postings today, so point 7 will trigger often.
