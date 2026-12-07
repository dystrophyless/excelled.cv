# Cross-review of the Opus advisor prompt, by Sol (2026-12-01)

Saved by the main session from Sol's report. Sources read: advisor-prompt-opus.md, its eval script and raw rounds, the
owner's brief (advisor-requirements.md), Sol's own output and code. No live calls in this round.

## Verdict
Adopt Opus's target schema, not its content guards or full prompt. Neither candidate passes live editorial quality.
Opus did better at separating action targets, suppressing listed/off-demand skill targets in the measured skill branch,
and identifying the weak feature-list bot as a presentation problem. Adopt concise field descriptions, contrasting
good/bad guidance, and a first priority of improving what is actually described. Sol's flatter schema accepted generic
Testing/Deployment as skills; Sol did keep the requested wire bounds and one-item minimum, and its final run was
structurally usable 7/7. Both copied sample facts (Opus r4 Kotlin/Firebase; Sol final Ruby/SQLite). Use very short
symbolic examples, especially for localized rewrites, with no reusable facts or demand counts.

## Opus's server checks against the owner's rule
- **G1 (per-request skill enum):** allowed — schema-level targeting. Normalize with production skill_key/normalize
  against raw saved skills, dedupe by key, emit only existing permitted demand names. A union across areas cannot prove
  fit to a project. Demand-only turns "prefer demand" into "require demand" and removes all skill steps for thin or empty
  demand — needs the owner's agreement.
- **G2 (0.4 × top count):** applied at schema construction, but a fixed ratio is a hardcoded relevance heuristic with no
  basis in the brief. Reject: it removes Jest 3/8 and can keep an unsuitable skill when counts are flat. Rank by demand
  only after fit; allow no skill step when fit is unclear.
- **G3 (numbers not in data) and G4 (alphabet mismatch):** rejected server content filters. A number in the payload does
  not establish a project metric; the checker accepts coincidental counts/GPA and rejects metric names like Recall@10;
  it misses invented qualitative claims. Script is not language; deleting the example defeats the brief. Use a
  rewrite-only rule: keep specific source facts, bracket every unknown outcome/metric/ownership, no rewrite for a new
  skill exercise; select the source language explicitly in the field description and bind the rewrite to the exact
  fragment. If ScaleDown stays unreliable, change the model rather than delete outputs.
- **G5 (80-char cut-off guess):** a value at the cap is valid; guessing clipping from punctuation is a prose heuristic.
  Keep the note cap 100 and the existing shortening; ask for a short complete thought well below it; measure cap hits.
- **G6 (max 2 skill steps):** a product-mix restriction, not validation. Express any quota in the tool schema (separate
  capped buckets), not by discarding valid items. Prompt default: one presentation step, zero to two skill steps.
- **G7:** existing dedupe; keep priority-first selection.

## Schema, UI and robustness
The two step variants encode the invariant well; a flat enum with structural cross-field validation is a tested
fallback. Never auto-retry a 502 with another schema (one call per run, quota). The scratch eval bypasses production
transport and parser and its "ok" misses wrong branch fields, language and numbers. Test both branches plus
profile-only, no fields, all-listed demand and max size; record every attempt, outcome and latency. Keep the REST limits
(100/160/200), 1–5 steps, nullable legacy fields. Don't expose `gap` or the worksheet in the UI without spec approval;
`missing_skill` means unlisted, not missing competence — put the distinction in the issue guidance. Skill evidence must
quote the student's project, not a market count (that belongs in reason). One concrete action beats "if you already use
it, add it".

## Worksheet and privacy
An optional experiment, not a shipping prerequisite. A required on-wire review is output even if hidden; it duplicates
user text, can assert false facts (r6 labelled Docker/Redis/Kubernetes as listed when they were not), omits About and
conflates result and scale. The gain seen is correlation across changed rounds, not an ablation. If kept: minimal
structured facts, measure cost/latency, keep FR-006 masking and FR-007 no raw storage/logging, never put unsanitized
saved skills into tool descriptions. The r6 injection case parroted the instruction in a visible evidence field — tell
the model not to quote it, treat it as no evidence, and ask for a factual description instead.

## What both missed
Reliable same-language rewrites; qualitative hallucinations as well as invented metrics; source-specific contradiction
checks; recognising an already strong project; fit for part-time and research. Fixtures lack research, part-time,
competing projects, bilingual About vs project, sparse demand across areas. Opus r6 still invents "50+ gym", cuts its one
Russian rewrite after a bracket, and invents 15% and Jira for QA and schema ownership plus a latency cut for the strong
backend profile. Use a shared invented fixture set and a scored manual review (grounding, kind/target, note consistency,
priority, relevance, language, truth of each example); score transport and editorial quality separately.
