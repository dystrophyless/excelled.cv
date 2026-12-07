# Handoff: profile-analysis system prompt work (2026-12-02)

For a new chat that only works on the AI advisor prompt/schema of feature 008. Read this first, then
`research.md` R4–R6 and R15, then `src/profile_analysis/client.py`.

## Where things stand

- Branch `008-profile-analysis`, last commit `ba7ab63`. Everything committed; working tree clean except untracked
  `output/`, `test-results/` and QA screenshot folders (never commit those).
- Feature tasks: all done except **T025** (owner's manual check) and **T026** (push + PR, only after the owner
  confirms). Version 0.9.0, CHANGELOG/README up to date. The step-card UI (ui-spec revision 14) is approved and wired.
- Analysis provider: **NeuralDeep** (`https://api.neuraldeep.tech/v1`, OpenAI-compatible), model
  **`qwen3.6-fp8-noreason`** (Free plan; Qwen 3.6 35B-A3B, 3B active), strict `response_format: json_schema`. Settings:
  `NEURALDEEP_API_KEY`, `NEURALDEEP_MODEL`, `NEURALDEEP_BASE_URL`; allowlist of Russia-hosted NeuralDeep models in
  client.py. Without a NeuralDeep key it falls back to ScaleDown `toolcall` (host now `api.scaledown.ai`).
  CV skill extraction stays on ScaleDown `extract`.
- Free plan limits: 5 req/min, 3 parallel, 100 per 3 h, 500 per week, ≤ 46k input tokens; 429 → run fails, no retry.
  The app sends one call per run, 60 s deadline (57 s dispatch budget), max_tokens 4000, temperature 0, seed 42.

## How the prompt works now (client.py)

- One `SYSTEM_MESSAGE` for both providers (~4.5–5k chars) + a NeuralDeep-only **field guide** (NeuralDeep's strict mode
  breaks on `pattern`, and long `description`s blew the token budget, so the wire schema has no descriptions/patterns/
  string caps; the guide tells the model what each field holds and the char limits).
- Answer shape: `notes` (one per target area: `shown`, `missing`), `strengths` (title, evidence), and step blocks
  `about_edit`, `project_edits` (project index + edit type), `practice` (skill exercise), plus a hidden `review`
  worksheet (tags what the About/bullets already contain: values/approach, stated effect, scale, measured change,
  tools-only, feature list; verbatim project results). The parser maps blocks into REST steps and ignores the worksheet.
- **Quotes are by reference**: the server splits About and each project description into numbered units (sentence or
  bullet; PDF soft-wraps joined, bullet markers stripped) and the model picks an id; the stored evidence is the server's
  exact text. Invalid/missing id → null. Project indices and practice skills are validated against what was sent.
- Stored caps (FR-009): note 120, title 80, evidence/issue/reason 220, action 260, example 360; over-limit text up to 4×
  is shortened at a word with "…", beyond 4× dropped before normalisation.
- Privacy: masks emails, phones, links, bare domains (keeps Node.js/Vue.js/ASP.NET/socket.io); demand skill labels that
  look like contacts are dropped; never name, contacts, city, CV. Real-person data must never go to agents.

## Owner's rules for this work

- **Fix bad AI output in the prompt, the schema or the model — never with server-side content filters.** Structural
  validation (types, enums, ids, bounds) is fine.
- Verify every change live on **invented** fixtures only; report raw before/after. Real CVs/profiles never leave the
  main session (for the owner's own profile, reproduce the problem with an invented look-alike).
- Questions to the owner in Russian; code, specs and commits in English. Small logical commits, author
  dystrophyless@gmail.com, **no Claude attribution** lines. Push/PR only after the owner confirms.
- The main session doesn't implement: `implementer-sol` (Sol) does prompt/schema/code; Sol High (`design-qa`, high
  effort) or Opus (`general-purpose`/fork) for critique and independent experiments. pytest only on `novio_test`.
- The owner runs backend/frontend in visible terminals (`uv run fastapi dev src/main.py`, `npm run dev`); don't start or
  stop them unless asked.

## Tools

- Live fixture run (owner-approved, invented data):
  `uv run python -m src.scripts.profile_analysis_check --provider neuraldeep [--model …] [--max-tokens …]`
  (prints parsed results, latency, tokens, finish reason; paces for the Free plan). `--provider scaledown` for the
  fallback. Fixtures: `tests/profile_analysis/fixtures/sc002_profiles.json` (15): backend-no-docker, fe-weak-text,
  data-mid, qa-junior, no-fields, injection, web-bot-feature-list, opus-fullstack-bot, opus-research-ru,
  max-text-part-time, pdf-wrapped-design, positioning-study-helper, evidence-about-engineering-values,
  evidence-project-stated-effect, area-frontend-zustand-depth.
- Raw-response debug script (scratchpad, may be gone after a reboot): `nd_debug.py <fixture-id> <model> <outfile>`.
- Tests: Git Bash `export TEST_DATABASE_URL=$(grep '^DATABASE_URL=' .env | cut -d= -f2- | sed -E 's#/[^/]+$#/novio_test#')`
  then `uv run pytest tests/profile_analysis -q --basetemp=<scratchpad>/pt --tb=line`; full suite once at the end
  (986 passing at handoff). E2E only from inside `frontend/`, one file at a time, `--workers=2`.
- Reset the test student's limits (dev DB `novio`, profile_id 1): delete finished rows from `profile_analysis_runs`
  and `cv_analyses` for that profile.

## What has been learned (don't repeat)

- ScaleDown `toolcall` is a routing model ("not a fit" for prose per its own docs); temperature/seed ignored; no
  anyOf/pattern. That's why we moved to NeuralDeep.
- NeuralDeep: tiny strict schemas are enforced; `pattern` silently disables enforcement; reasoning variant
  (`qwen3.6-fp8`) often burns max_tokens or the 60 s deadline (4/11 then 10/11 done at 8000 tokens, slower, not clearly
  better). Default stays `-noreason`.
- Few-shot examples with concrete facts get copied into answers — keep examples symbolic.
- Long prompts (>~9k) got worse; very short (1.3k) was worst.
- Opus/Sol cross-reviews and evals: `reference/advisor-*.md` (requirements, prompt drafts, reviews, merge eval).

## Open problems to fix (from the owner's checks, latest first)

1. **"Try writing" examples still invent details** (e.g. "linting and tests on every push", "manual testing",
   "keyboard navigation") and sometimes drop real facts from the source. Options discussed: allow examples only for
   fact-preserving edits (reorder, cut filler, put result first) and leave the field null otherwise; or a larger model
   (`qwen3.8-27b`, Starter plan) — owner is on the Free plan for now.
2. **Area `shown` summaries are imprecise** (merges facts across projects, e.g. "both services use FastAPI").
3. **Language**: rewrites sometimes in English for Russian source text.
4. **About step proposed even when the focus is clear** (occasional).
5. **Strength titles/evidence** sometimes generic.
6. Occasional format failures (2/15 in the last run: token limit, invalid structure).
Already fixed (verify they stay fixed): demanding work experience; leaked keys/ids; "re:Kassa is a product not a role";
About repeating Education/Looking-for facts; metrics/baseline demanded for design bullets; truncated quotes; critiques
contradicting their own quote; About = project story; speculative "missing" depth gaps.

## Owner's brief

`reference/advisor-requirements.md` — achievement-based writing, XYZ, result first, technical specificity, ownership,
evidence, relevance; tell apart missing competence / missing evidence / weak presentation; no invented facts; keep the
student's language; quality over quantity.
