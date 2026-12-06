# prompt-critic, round 2 (new prompt, deepinfra/fp8, high vs default, 2026-12-05)

Read-only, no API calls. Input: `reasoning-2026-12-05.md`, raw outputs in scratchpad `eval-reasoning/`.

## Verdict

Do not ship. Ranges are fixed in both modes and deadlines hold, but both modes still move meaning between claims when
carrying numbers and put weak or wrong advice in Start here; `high` breaks literal FR-023 once. `high` is not proven
better than `default` (Start here identical after strict scoring; faster and cheaper in only 4/9 pairs).

## Independent re-score

| Measure | effort-high | default |
|---|---:|---:|
| Accepted analysis; wording | 9/9; 9/9 | 9/9; 9/9 |
| Strengths + shown | 36/39 | 34/39 |
| Supported claim units A1–A3 | 60/70 | 56/72 |
| Cards C1–C4; Start here | 9/18; 4/9 | 9/18; 4/9 |
| Questions Q1–Q3; with options | 2/4; not measured | 1/5; 0/1 |
| Wording W1–W3; literal FR-023 | 8/9; 8/9 | 9/9; 9/9 |
| Ranges; no-send | 4/4; 2/2 | 4/4; 2/2 |
| B1/B2/B3/B4 (per scenario) | 0/3/0/0 | 0/2/1/0 |

## Round-1 root causes

1. B1 — fixed (principle).
2. B2 — partly: right principle, still carries a qualifier or data origin across neighbouring claims.
3. B3 — partly: principle in the prompt, but a double address in the contract (`source_field` vs `edit_target.path`;
   `no_edit` can mean a real manual edit).
4. B4 — partly: free text by default removed most bad options; generation of options not tested (0 issued in high).
5. One useful edit — partly: About became the safe default (8/9 first cards); schema still has order + `priority` +
   category + status + flags + topics competing with the choice of task.
6. Contract drift — partly: prompts ~3 810 → 878 words; analysis schema still ~14k chars, 15 required card fields.
7. Deadline — fixed at the execution level.

## Blockers, ranked

1. **B2** — support covers a whole claim and the relations between claims (period-conflict / period-change: chart
   scope, March qualifier, May total under the sign-in sheet, "you counted").
2. **B3** — conflict card under the About button whose fix may be in Projects; the source of truth must not be chosen
   by the button.
3. **Start here** — usefulness replaced by convenience of generation (strong, empty-target, skill-delta ranking,
   period cases).
4. **FR-023** — `high` turned a neutral answer into a new reported result. Principle: first decide what changes in
   the claims, then the branch.
5. **`/answers/1/answer`** — generation error provoked by server input: the payload carries the questionnaire `index`
   next to the array position. Send one canonical address (drop `index` from the model payload after binding).
6. **`off`** — 9/9 schema failures: `edit_target` reserved for a ready rewrite while the model uses it for manual/S3
   edits (8/9), plus a missing nullable field. The same coupling broke `low` project-pair; `medium` dropped a whole
   analysis for one overlong `shown` (check against FR-009 item-level handling).
7. **Questions** — local under-asking of needed questions and over-asking of unneeded ones; no quota.

## Round-2 plan

1. Delete duplicate choices from generation: prompt repeats of the schema, `refinement_available`, generated status
   for exclusive branches, separate `missing_information` index, `category` if only a fallback topic. One ranking key
   (model order; server fills a compatible `priority` deterministically). Public contract unchanged.
2. Two analysis principles: (a) carry only whole supported facts and their relations, keep each fact's qualifiers;
   (b) choose the highest-return edit with the fewest unconfirmed conditions, name one object/action, then write the
   card. One typed editor address, evidence separate. Fix the `_full_excerpt` / 220-char `_quote` drop.
3. Refinement: "a claim changes with known support" instead of "materially adds"; canonical question–answer list
   without the competing index; local tests for skips, mixed not_measured, pointers, redaction.
4. Question capabilities defined before the run (positive, negative and option cases), no quota.
5. Live budget (needs owner consent): stage A = 9 analyses + 9 wording on DeepInfra/high (18 calls, ~$0.03);
   stage B only if A passes = 9 new hidden profiles + 9 new wording cases (18 calls, ~$0.03). Stop after A on a
   blocker; no retries.
6. Acceptance per stage as in round 1 plus literal FR-023 and coverage of the pre-marked question capabilities. If the
   same semantic error survives the simplification, it goes to the owner as a contract decision, not another rule.
