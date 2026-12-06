# Adversarial critique of the advisor prompt, round 4 (2026-12-05)

Sol (high), read-only, at the owner's request before any further prompt change. Material: round-4 raw outputs and
inputs (scratchpad `t056/round4`), earlier rounds, `live-2026-12-04.md`, prompt, schemas, `advisor.py`,
`refinement.py`, `inputs.py`, spec and ui-spec. Verdict: do not sign off round 4; the next change should rework the
contract and the prompt by principle, not add another prohibition.

## Re-scoring (stricter than the round-4 agent)

| Measure | Critic | Round-4 agent |
|---|---|---|
| Strengths / shows grounded | 18/19 literal; 15/19 if a "shows" item must be demonstrated in that field (Figma tag, dashboard, Cybersecurity major) | 19/19 |
| Useful, plain steps | 10/22 (45.5 %) | 18/22 |
| Options neutral and non-overlapping | 3/9 questions | 4/9 |
| Wording correct | 3/4 (range "3–5" lost via `preserve_original`, false explanation) | 3/4 |
| New-skill steps | 0/0, not measured | 0/0 |
| Technical | 6/6 accepted, within budget, 56/56 quotes found in source | same |

"Quote found in the source" is not "quote proves the claim".

## Ranked root causes and principle-level fixes

1. **Blocker — wording has no notion of a claim and its precision, only a string.** The model gets a baseline line and
   answer strings; nothing ties an answer to the subject, attribute, scope or precision of the claim ("for 3 cafes" vs
   "used by 3–5"). Fix: treat the unit of work as a claim (subject, attribute, scope, precision); distinguish new fact,
   refinement of the same fact, conflicting answer and skip; a range never collapses to a point. Decide "preserve" only
   after matching facts. Drop the blanket "a neutral or negative answer adds no claim".
2. **Blocker — answer options are free-text labels pretending to be radio buttons.** `question + dimension + list[str]`
   cannot express exclusivity, unknown, negation or combinations ("Both equally", "Python / C++", "Registered / Active /
   Total"). Dimension both classifies and drives "I didn't measure this" (GPA scale got it). Fix: one fact per question;
   free text by default; options only for a natural partition of one fact; separate "measurable" from the category.
3. **High — presence of a string is treated as proof of a claim.** Tag lists as "shows", languages as team readiness,
   "Built a bot" when authorship is unknown. Schema says shortest excerpt, prompt says supporting excerpt; one-character
   quotes were accepted earlier. Fix: one principle for all surfaces — state only the narrowest claim the source supports
   with the same subject and scope; interest/self-description ≠ observed action. Remove the round-4 patch rules (skill tag
   proof, tool attribution, data origin list).
4. **High — steps are optimized for the schema, not for the student's next move.** Steps point to fields that do not
   exist (coursework, GPA scale in Studies), skill steps without a skill vanish, project-container targets give S3 no
   original text. The prompt describes inputs the server never sends (CV content, achievements, confirmed answers…).
   Fix: send the real input contract and the list of real edit targets; a step = useful edit → real UI destination →
   real text, or explicit advice without replacement.
5. **High — templates assert invented achievements; questionnaires duplicate the card.** "found 3 error-handling
   defects", "Built a home lab … and used it". Up to 5 questions per step invites five versions of one question. Fix: one
   outcome, one clarifying question by default; a template never asserts work or results the student has not stated.
6. **High — overloaded, contradictory contract explains the oscillation.** "Zero is valid" vs the server requiring ≥1
   strength and step; length limits in prose but not in schema; `create` allowed by schema, rejected by `_safe_target`;
   summary / gap / orientation / inconsistencies generated but not used. ~1.5k words shared + 1k analysis + ~1k examples +
   17.5 KB schema, all 14 examples sent to both modes. Fix: short separate prompts per operation, priorities stated
   (truth and precision → useful, doable action → natural text → structure); the model outputs only what the product
   reads; the app assigns ids, availability, destinations and baselines.
7. **Medium, systemic — examples teach the wrong job.** Eight of the first examples are senior LLM/production/p95
   cases; the model copies the pattern (p95, load, tools). Fix: drop examples 1–8 as a block; a few contrasting student
   cases per mode (qualitative result without a number, someone else's contribution, partial answer, range with another
   attribute).

## Evaluation

The six fixtures are regression cases, not a holdout; four reruns are not 24 independent profiles. Fix the rubric before
the next change: (a) support of every claim, (b) value of the card (priority, clarity for a second-year student, doable
in the current UI, no duplicates), (c) admissibility of questions and options (find a real answer no option expresses).
Add unseen invented fixtures (strong profile with no obvious fix, empty target, a truly new skill, team vs personal
role, non-technical and mixed-language profiles) and test the full path analysis → S2/S3 → wording with a matrix
(range vs point on the same and another attribute, not_measured, skip, partial runs). Blocking classes (lost range,
unsupported authorship or metric, unusable destination, overlapping options) are not offset by good quotes or speed.
