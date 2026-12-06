# Prompt re-check after round 1 (prompt-critic, Sol, 2026-12-05)

Live run: 10 live-set students × 10 admissible pairs, DeepInfra, reasoning low; 38 060 in / 43 413 out tokens
(35 375 reasoning, 81.5 %), $0.0159, p50 26.5 s, max 33.8 s. Raw files were kept in the session scratchpad only.

Verdict: do not approve; round 2 needed.

## Numbers (frozen rubric)

- JSON/schema/one item per id: 100/100. Ready (proxy for shown): 94/100; 6 ungrounded.
- Unsupported facts among shown: 6 (5 × opportunity type taken from the display title — "internship" for a
  Part-time or Research role; 1 × actor: "You tested … with eight students" where the source is passive). SC-007
  (zero) fails.
- 14/94 incomplete quotes for meaningful details (E), 7/94 weak bridges (W), 19/94 extra unrelated duties (P),
  19/94 transferable unchanged to another opportunity of the same student (T; 7 verbatim duplicates in one batch).
- Rich capture: 36/69 (52 %) pre-marked rich pairs got a correct rich sentence (target 80 %).
- Voice: 94/94 you/your; 0 titles, keys, ids, percents, gap lists, advice or hiring claims. Round-1 issues (third
  person, key leaks, non-fit reasons, cross-project mix-ups) gone.
- The 6 hidden: 2 false negatives of R6's capitalised-run heuristic ("Trip Planner React", "Habit Tracker Android"
  glued title + tool); 4 correct rejections of quotes that were serialized JSON fragments (`"fields": [...]`,
  `"language": …, "level": …`) instead of a value.
- SC-001: best fit in the first three for 10/10 (ranks 1,1,2,1,2,1,1,2,1,1).

## Root causes and round-2 direction

1. Syntactic proof taken for proof of the claim; the model classifies the role from the display title. → Evidence
   first, sentence second; rule that structured facts (type, field, skills) beat inferences from display metadata;
   consider not sending `role_title`; a short rule on subject, modality and completeness of evidence instead of the
   list of negative examples.
2. Citation is ambiguous on mixed records (title + description, language + level, preference lists). → Atomic
   addressable supports: structured facts referenced by record + field/item, free text by one readable span. Server
   checks form and ownership only. Replacing R6's name heuristic by structural addressing is an owner decision.
3. The priority rule does not steer the choice; one free `reason` field invites templates and tails. → A typed
   evidence category (task bridge > matched field/type > shared requirement) in payload, prompt and schema; one
   object/action per sentence, no unsupported tail; modest fallback is fine when only a weak fact exists.
4. Reasoning spends most tokens re-assembling the answer (173 verbatim final-sentence repeats in reasoning). → Reduce
   ambiguity first; do not change route or effort in the same round.

## What the numbers decide

Enough to reject SC-007 on this set. Not enough to accept anything: the live set is now a regression set. A frozen
holdout (new invented students and new opportunity texts: near-name projects, passive/team text, title contradicting
typed metadata, dotted and short tech names, long/truncated texts, near-threshold pairs) is needed before approval,
plus a UI/integration check that ready sentences really replace R9, and SC-006 on `--cold`.

## Round 2 changes (pre-run notes)

- Choose the strongest supported basis, address two supports, then write one sentence preserving the source's subject,
  modality and time. No extra duties or case-specific content rules.
- Address individual fields; quote only verbatim spans of free text. Preferences are separate typed label records and
  the role title is not sent. Use the existing pair overlap for matched preferences and shared requirements.
- Grounding now checks addresses, field spans, basis/kind compatibility and overlap instead of named terms. Storage
  persists the basis and supports; the upgrade drops obsolete evidence rows. Both diagnostics report the new shape.
- Model, provider route, reasoning effort and JSON mode are unchanged. Verification is offline only; no live result yet.


## Round 3 (owner decision, not yet run live)

- On 2026-12-06 the owner limited AI sentences to task bridges: a fact from the student's About, project or education
  connected to a task in the opportunity description. An explicit null is a successful result and leaves the R9
  skill sentence in place. Round 2 produced 22 task bridges, 46 preferences and 32 shared requirements; 98 were
  ready and 2 unavailable. SC-007 no longer sets a minimum show rate.
- Both Student 03 rejections had verbatim spans but named their prose fields as `about` or `description`, where the
  Round 2 payload used `text`. The 100% pair had both mismatches; the 93% pair had only the opportunity mismatch.
  The gate correctly rejected the addresses under the old contract, but this masked real task connections. Round 3
  uses the semantic field names in the wire payload, prompt and gate; it still requires exact field addresses.
- The prompt now asks for evidence first and strictly limits the sentence to the two cited values. The wire payload
  drops preferences, standalone skills and languages, and overlap. Route and effort are unchanged. No live call was
  made for this round; semantic acceptance remains unverified.

## Round 3 live check (2026-12-06, owner-approved, 10 calls)

Live set, DeepInfra, reasoning low: 100 pairs → 20 bridges, 80 null, 0 unavailable, 0 failed; every student got at
least one bridge, nearly all on their top-percent pairs. $0.0074 total, p50 12.7 s, max 23.7 s (about 1.35k prompt
tokens per call). Main-session read of all 20 shown sentences: no unsupported fact found; each links one student fact
(about or project) to one task in the description. Style is uniform ("…, which relates to …"). Four round-2 task
bridges became null (04/11, 05/8, 06/20, 08/12) — weaker links, acceptable. Not a formal SC-007 acceptance (no
holdout); prompt iterations stopped by the owner.
