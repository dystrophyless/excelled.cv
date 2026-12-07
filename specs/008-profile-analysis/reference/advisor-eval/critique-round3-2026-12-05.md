# prompt-critic, round 3 (stage A outputs, 2026-12-05)

Read-only, no API calls. Verdict: do not ship; do not run stage B yet.

Independent stage-A score: strengths+shows 32/38; missing 8/9; claims 65/83; cards 16/25, Start here **3/9** (strong
fails C2: "Put the backend stack in the project title"); questions 3/10, options 0/1; wording 9/9, FR-023 9/9,
ranges 4/4, no-send 2/2; B1/B2/B3/B4 = 0/3/1/1 by profile.

Round-2 findings: B1, FR-023 and the answer pointer fixed by principle; schema simplification real (card fields
15 → 6); B2 not fixed by result; B3, ranking, questions only partly.

## Failure classes — prompt, contract or model

1. **B2, rule/provenance carried across claims** (period-conflict, period-change) — probably a Flash/route limit
   (medium confidence), not the format. Last reasonable prompt try: build every claim from one supported relation
   (who — what — which object/period — which source); combining facts needs its own supported relation; neighbouring
   sentences or the same project do not create one. Applies to titles, missing, question premises, fixed text.
2. **Compatible totals called a conflict** (period-change) — prompt (high confidence the format suffices): a
   conflict only when incompatible values share subject, measure, unit, period and scope; different windows are
   different facts; unknown comparability is uncertainty. Replace one training contrast, do not add cases.
3. **B3, real conflict across two fields** — contract (high confidence). Option A without new fields: no paste-ready
   rewrite / S3 when the true value is unknown; manual reconciliation naming both lines. Option B: a `verify_conflict`
   card with two field references, no edit target until confirmed (new UI → ui-spec approval).
4. **Title-only project** (empty-target) — prompt: knowing an object exists does not prove a result, stage or role;
   ask without the premise; no role/tool in fixed text.
5. **Start here** — skill-delta: UI policy (proved): `shownSteps` groups profile before skill and Start here is taken
   after grouping (`model.ts:135–150`, `ProfileAnalysisView.tsx:137–138`); decide whether Skills may be Start here.
   mixed-language: prompt usefulness criterion (new useful signal for the target vs effort and unknowns).
6. **B4, value mixed with verification status** — prompt/schema: one attribute per question; options only as values
   of that attribute, exhaustive and disjoint; otherwise free text or manual check.
7. **Other A1/A2 over-reach** (strong, team-role, mixed-language) — prompt: `shown` needs the student's own action
   relevant to the field; account for premises; separate plan / action / observation.

## Cheapest decisive experiment (needs owner consent)

Three analyses (period-conflict, period-change, empty-target) on one stronger model with unchanged inputs,
stage-A prompt/schema, json_object, current normalizer, 330 s. Candidate `openai/gpt-5.4` (direct OpenAI endpoint)
if it is ZDR + data_collection deny + json_object today; fallback `google/gemini-2.5-pro` on Vertex. Estimate ~$0.32,
cap $0.85 (GPT-5.4); ~$0.21, cap ~$0.52 (Gemini). Verify endpoint, ZDR and format from free metadata first.
Decision: strong model passes → the route matters; then optionally 3 Flash calls (~$0.006) with the relation/conflict
principle. Strong model repeats the error → Flash ceiling not shown; revisit the task and contract, do not buy runs.
