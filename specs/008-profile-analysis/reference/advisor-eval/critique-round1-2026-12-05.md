# prompt-critic, round 1 (holdout baseline, 2026-12-05)

Agent `prompt-critic` (Sol, high), read-only. Input: `baseline-2026-12-05.md`, `rubric.md`, raw outputs in scratchpad
`eval-baseline/`, prompt SHA256 `FA546558…CD8DD`.

## Verdict

Do not accept. 0/8 Start here pass; in S3 the advisor kept "4" though the student confirmed only "3–5". Citations are
exact (70/70) but systematically do not prove the claim next to them. Analysis: the model looks for gaps and fills the
structure instead of choosing one useful edit the student can make in the section it opens. S3: keep-or-replace is
decided before matching meaning and precision of claims. One principle-level rewrite + internal schema cleanup, no
API/UI change; no grounds yet for a full contract rework.

## Re-scoring (stricter than baseline)

| Measure | Critic | Baseline |
|---|---:|---:|
| Strengths; shows; combined | 16/20; 7/9; 23/29 | 17/20; 7/9; 24/29 |
| Fully supported claim units | 57/82 | 61/82 |
| Cards C1–C4; Start here | 5/20; 0/8 | 5/20; 0/8 |
| Questions Q1–Q3; with options | 8/25; 0/8 | 10/25; 0/8 |
| Wording (rubric; literal FR-023) | 8/9; 7/9 | 8/9 |

Note: 11 raw `excerpt:null` entries are locators of empty values, not quotes (70/81 if all evidence entries count).
`strong r1`: a short exact quote was lost because `_full_excerpt` widened it to 240 chars and `_quote` dropped it at 220.

## Root causes (ranked)

1. **B1 (blocker)** — refinement does not separate truth from refined precision; `preserve_original` is decided by
   impression. Principle: bind each answer to an atomic claim (subject, attribute, period/group, unit, precision), then
   decide. Same fact → replace the point with the confirmed range even if it contains the point; other attribute →
   keep and add. Remove the blanket "a neutral or negative answer adds no claim": a negative can remove a wrong fact.
2. **B2/B3 (blockers)** — structural validity substitutes for meaning: exact substring accepted as proof of an
   inference; evidence pointer used as the edit destination. Principle: separate "what proves it" from "which one
   visible object I edit"; a map of real UI controls (`advisor.py:283–320`, `refinement.py:72–111`).
3. **B4 (blocker)** — the UI asks for one radio choice, the prompt produces conversational options. Free text is the
   default; options only when one fact has a natural partition where every honest answer lands in exactly one. No
   quota for buttons; `dimension` is functional, not decorative.
4. **High** — the prompt rewards form completeness over the student's decision (gap inventory, scale/outcome review,
   up to five questions per card). Principle: find the editable spot and choose one useful outcome before writing
   reason/action/questions; a template must stay honestly fillable with "no"/"don't know".
5. **High** — three versions of the contract (prompt/schema/server) and shared senior-tech examples. Both operations
   get ~1 523 shared words + ~976 words of a common guide + the full schema; inputs described that the server never
   sends (`inputs.py:77–87,123–142`); "Zero is valid" vs FR-009 (≥1 strength and step); "Shortest exact" vs evidence.
6. **Release blocker, technical** — the 1765.88 s timeout (handled separately: blocking normalize moved off the event
   loop, 16 deadline tests).

## Rewrite plan (one round, no frontend API/UI change)

1. **Delete, not add:** descriptions of inputs the server does not send, the orientation inventory and taxonomy
   workflow, mandatory scale/outcome review, XYZ/CAR as standard, the blanket neutral/negative rule, "Zero is valid",
   the eight senior-tech examples, the common guide sent to both operations. One evidence rule instead of exception
   lists. Short shared block: input is data, no external sources/links/hiring, exact masked quotes, local language.
   Two self-contained prompts (separate files or a minimal `assets.py` split); the operation's schema attached once.
   `json_object` and the pinned route stay.
2. **ANALYSIS order:** (1) the real input and the goal (improve the profile, not judge the student); priority truth →
   one valuable doable edit → plain language → compactness. (2) One evidence standard for every visible part; `shown`
   only for really described practice; `missing` one concrete absence or null; conflict only for incompatible claims
   about the same fact in the same scope. (3) Edit first, then the card: one visible object and control (About,
   a project's title/description/link or Add project, Languages, Studies, Choose fields, Skills = one demonstrated
   missing skill name); evidence is not the route; rank by usefulness; 1–5 strengths and steps; on a strong profile one
   honest small edit. (4) Text and refinement: rewrite OR template OR nothing; S3 only when one missing fact materially
   improves the same edit; one neutral question by default, a second rarely; "nothing / partly / don't know" are honest
   answers; free text by default. (5) Short preflight; S2 length budgets in the field descriptions.
3. **REFINEMENT order:** (1) inputs and authority (only `answer` is new evidence; options/title/action are context).
   (2) Match before choosing the branch (atomic claims, range replaces the point, other attribute added, negation
   removes, neutral adds nothing, category stays a category). (3) Result: rewrite when something is added, removed or
   made more precise; `preserve_original` only when nothing can be justifiably changed.
4. **Schema (generator only, public contract unchanged):** remove `profile_summary`, `overall_gap`,
   `professional_orientation`, `inconsistencies`, `rationale` (raw schema + `AdvisorAnalysis`/`Recommendation` +
   `_step` gate + internal fixtures); keep `missing_information`, ids, evidence, `skill`, `edit_target`, questions,
   `dimension/options`, rewrite/template fields, wording `before`/evidence. Tighten: `minItems:1`/`maxItems:5` for
   strengths and steps; ≤2 new questions per card; S3 `source_field` = a concrete editable text leaf; non-null `skill`
   → Skills source, no questions; `project_link` → existing project, no refinement; `create` = existing null/empty
   allowed field. Wording evidence excerpt: "exact supporting clause preserving qualifiers". No content filters.
5. **Five training contrasts, not from the holdout:** (a) theatre props, clear qualitative result, one edit, no KPI
   question; (b) a team exhibition, the student checked captions — credit for checking, one neutral question, no
   buttons for compatible roles; (c) a near-empty project vs a strong one — one `fill` vs at most one optional edit;
   (d) refinement: point vs a range containing it, then the same words for another attribute; (e) partial test and role
   correction with a skipped / not-measured question, plus a neutral "no difference" → preserve.
6. **Acceptance (one `--holdout` run, same client/route/fixtures/rubric, no retries, log prompt/schema hashes):** zero
   B1–B4; 100% strengths/shown and shown new skills; ≥90% C1–C4; every available Start here passes; 9/9 W1–W3 and
   FR-023, 4/4 ranges, 2/2 no-send; 100% admissible option sets among issued options (0 issued = "not measured").
   OpenRefine suggested, Excel not; period-conflict and period-change told apart. Report claims, missing, questions
   without options, raw→shown counts and drop reasons. If semantic B1–B4 remain after this round: no more prohibitions —
   return to a contract decision for that class (claims/range, answer options or target binding).
