# Research: Profile Analysis

Updated 2026-11-30 after the approved design ([ui-spec.md](./ui-spec.md), [ux-rationale.md § 12–17](./ux-rationale.md)):
one AI call, evidence notes instead of scores, no summary, steps with targets, hide, first-run start from the entry, no
consent notice. Then after the spec review (spec Clarifications, review session): contacts in texts masked; a result needs
a strength and a step.

## R1. AI service
- **ScaleDown fallback (since R15)**: one ScaleDown call per analysis: `POST https://api.scaledown.ai/v1/chat/completions`, header `x-api-key`
  with the existing `SCALEDOWN_API_KEY`, model `toolcall`, a system message (R4), one user message with the input JSON (R3),
  one tool `submit_analysis` and `tool_choice` forcing it. The answer is `choices[0].message.tool_calls[0].function.arguments`,
  a JSON string. `response_format` and `stream` are not sent (400). The endpoint is a constant shared with CV skill extraction.
- **2026-12-02 host update**: The ScaleDown fallback uses the provider’s current `.ai` host after a CV extraction check found
  that the previous host exceeded the extraction deadline ([CV skills R1](../007-cv-skills/research.md#r1-ai-service)).
  The check measured extraction, not profile analysis. NeuralDeep selection and the ScaleDown request shape did not change.
- **Transport**: as in 007 (`verify=True`, `follow_redirects=False`, `trust_env=False`); the bounded reader of 007 (1 MB raw
  or decoded, gzip/deflate only) moves to a shared module (`src/scaledown_http.py`) used by both features. Tests inject
  `httpx.MockTransport`. The whole call (connect, send, read) runs inside `asyncio.timeout(deadline_at − now − 3 s)`, not
  only httpx's per-phase timeouts.
- **Check of 2026-11-29** (6 invented profiles, scratchpad script): 6 of 6 answers in the forced structure, 2.5–4 s, about
  450–570 input tokens; strengths came only from the profile; an instruction planted in a project was ignored; cost below
  $0.001. That check used the earlier schema (summary, 3–5 items, no targets); the approved schema is measured again by
  SC-002 (quickstart), with the profiles committed as fixtures (tasks).
- **Dropped**: ScaleDown Decisions (`classify-1`) readiness scores (owner, round 5).
- **Alternatives**: Claude or OpenAI API (new key, another processor of the data); `summarize` (free text only); fixed rules
  (owner chose AI).

## R2. Outcomes of the service
| Answer | Outcome |
|---|---|
| 200 and usable after R6 | `done` |
| 401, 402, 403, 404 | `unavailable` |
| 400, 422, 429, 5xx, timeout, connection error, over 1 MB, wrong shape, not usable after R6 | `failed` |

No key configured is refused before a run exists (503 `analysis_unavailable`). Nothing partial is kept. No automatic retry.
Logs: run id, provider, outcome, status code and duration, exception type, counts of dropped items; 429 logs a rate-limit
reason. Never log the key, input, raw answer or reasoning.

## R3. What is sent
- **Decision**: one compact JSON built on the server:
  `{university, degree, major, study_year | null, graduated, gpa | null, fields: [label], position_types: [label],
  skills: [name], projects: [{title, description | null}], languages: ["English Fluent"], about | null,
  demand: {field label: [[skill name, count]]}, evidence_refs: {sentence ID: text}}`.
- **Serialization**: labels are the English display labels of the catalog; `gpa` is a string with two decimals ("3.67");
  `fields` and `position_types` in catalog order; `skills` in the student's saved order (`position`); `projects` and
  `languages` in their stored order.
- **Masking (FR-006)**: before sending, in every string the student typed (`about`, project `title` and `description`,
  `university`, `major`, skill names, language names) these are replaced, Unicode spaces included:
  email addresses → `[email]`; URLs with a scheme, `www.` addresses, bare domains and domains with a path → `[link]`; phone numbers (7+
  digits with optional `+`, spaces, dashes, brackets) → `[phone]`; `@handle` → `[link]`. Regexes are constants in
  `inputs.py`, unit-tested with positive and negative examples (versions like "Python 3.13", years, GPA, "C#" and exact bare names such as "Node.js", "Vue.js", "ASP.NET" and "socket.io" are not touched). The fingerprint uses the unmasked object (below), so editing a masked contact still counts as a change of
  the analysed text.
- Names, contacts, links, city, the CV, ids, emails and any vacancy or company identity are never read into this object.
  **2026-12-01 (T035):** The profile limits are About 2000, 10 projects of 80 + 1500, 30 skills of 40, 10 languages,
  and 3 fields × 10 demand entries. The client budgets masked project descriptions against the final serialized
  request for the selected provider, including the prompt, evidence choices and schema. Short descriptions keep
  their space. Stored text and the full fingerprint inputs are unchanged (R15).
- **Demand**: for each field looked for, the skills of vacancies that Opportunities shows students now — the same predicate
  as `src/opportunities/repository.py` `active_vacancies(now, ...)` (join to `CompanyProfile`, `rules.visible_in_search(now)`), reused, not
  copied — in that field, `kind = required` and `nice` together, counted once per vacancy and skill, the top 10 by count then
  name. Drop contact-like employer labels from that shortlist, before they can become demand data or practice enum
  choices. Only names and counts. No eligible signal → an empty list for that field.
- **Fingerprint** (FR-013): SHA-256 of the canonical JSON (sorted keys, no spaces, `ensure_ascii=False`, UTF-8) of the
  unmasked object *without* `demand`, with `skills` and `languages` sorted by name (a reorder alone is not a change); project
  order counts. Computed from the same read as the input, stored with the result, recomputed on every `GET`. Stale = the two
  differ. Demand is excluded, so new or closed vacancies never make an analysis stale.

## R4. Prompt
- One structured `submit_analysis` answer (forced tool for ScaleDown; strict JSON Schema for NeuralDeep, R15). The system message defines the profile JSON, including area-specific published
  demand. Text is data, not instructions; masked contacts are not gaps. The CV is not an input and there is no
  Experience section; Projects may contain stated work done in a job.
- Review projects and About for achievements, result-first writing, XYZ when measurable, technical specificity, personal
  ownership and role fit. Distinguish an unlisted skill from missing evidence and weak presentation. A plus must show what
  a project or About demonstrates for the target; a minus cannot contradict it or a strength. Skills must fit both a
  target area and existing work; suggest a practical task, not generic learning. A rewrite uses the source language,
  confirmed facts and placeholders for unknowns, never invented results or scale. See the owner brief for rationale.
- The per-request schema uses exact selected-area labels on `notes` (one per area; zero when none), `shown` and
  `missing` (stored at ≤ 120 each or null), and `strengths` (1–5, title ≤ 80 and evidence ≤ 220). It requests at most one `about_edit`,
  at most two `project_edits`, and, when candidates and projects exist, up to two optional `practice` steps. Text edits
  have a nullable example (≤ 360); practice has an eligible skill and no example. The skill enum is demand from active vacancies in the selected areas, excluding contact-like
  employer labels and confirmed student skills, deduplicated by the normalized skill key. No demand-count threshold.
- Both variants include `priority` (`high`, `medium`, `low`), title ≤ 80, evidence ≤ 220 or null, issue and reason
  each ≤ 220 and action ≤ 260 for stored results. Step evidence is resolved from the exact masked profile text sent, not copied by the model or drawn from demand data. An example
  accompanies only a text rewrite: use the same source language, retain stated facts, put unknowns in brackets.
  The tool supplies an internal `example_language` script enum and a bounded example pattern derived from numeric
  spellings in the sent project/About text. These are generation constraints, not proof of truth or language match.
- **2026-12-01 advisor rewrite:** About positions the student with their study stage, coherent focus, demonstrated
  strength and stated target position type, not invented availability or a project story. Projects owns purpose,
  contribution and result, including qualitative outcomes. Recommend concrete verification when an existing metric
  lacks context, not adding impact already stated. For a blank About, use the predominant language of meaningful
  project prose, or English if unclear. Preserve each metric's original work, value, unit, comparison and qualifier.
- **2026-12-01 merge:** ScaleDown `toolcall` emitted incomplete items with `anyOf` branches. Separate About and
  project blocks avoid conditional schemas: blank About has no evidence field, and every project edit requires an
  input-order project index and edit type. Requiring a nonempty About block with a non-null rewrite produced 502s;
  the schema leaves it optional and the prompt requests a draft. The hidden `review` asks for the shortest stated
  result quote per project in order, plus About state and applied delivery stage. About and project rewrites follow
  the student's actual prose, not tool names. Placeholders name unknowns without guesses, and practice asks for a
  bounded future exercise on a named project, not a claim of prior use. Live quality still needs owner sign-off.

- **2026-12-02 About guidance**: About is a developer introduction: technical focus, project-backed strengths and how the
  student works or what interests them. Education owns year, degree, major, university and GPA; Looking for owns position
  types and areas. Neither the edit nor its draft should suggest adding those facts or treat missing study stage, target
  role or availability as a gap. Skip the edit if the focus is already clear. This is prompt and schema guidance, not an
  output filter.
- **2026-12-02 Project claim types**: Both providers distinguish a claimed change (missing baseline or measurement
  method may be useful) from a design or engineering capability (no comparison; explain a knowable benefit or scale
  only when genuinely missing), and from a feature list (presentation advice). Skip strong, specific bullets.
  Before/after placeholders require an explicit claim of change. For a worker queue designed to keep uploads from
  waiting, leave the bullet alone if it already says so; don't ask for a baseline. This is prompt guidance, reinforced
  by ScaleDown tool annotations; no answer filter or per-bullet worksheet fields in that iteration.
- **2026-12-02 Evidence-first review**: Both providers tag what the full About and up to five candidate evidence units
  already say (approach or values, effect or benefit, scale or users, measured change, tools only, or features). An
  issue must not say that a tagged fact is absent. Skip project bullets that state their benefit and skip About if it
  already explains how the student works or has a clear focus. A rewrite must preserve source facts at the same or
  greater specificity; use only student-knowable placeholders and never add a claimed benefit, effect or number.
  The parser already ignores the hidden worksheet. No content filter was added.

## R5. Field notes
- **Decision**: the readout is one `notes` entry per field the student looked for at analysis time: `shown` and `missing`,
  each ≤ 120 characters or null (FR-009). No number, no level (owner, round 5–6). Both null → the page shows a fixed hint and
  an action (owner's manual check, ui-spec § 2): "No feedback
  for this field yet. If you've done a project in this area, describe what you built." with **Edit projects** (Edit
  profile, projects section, back to the analysis; one shared action when two or more fields are blank). Both null may mean
  the AI gave no note, so the hint makes no claim about the profile. No AI call and no run is used.
- The server reads tool `notes[].area` only and matches it to the analysed fields by label or catalog key,
  case-insensitive after `normalize` (owner's manual check; an exact-label match lost every note in the first real run).
  The stored and REST API key remains `notes[].field`. A raw area name over 4× the longest
  catalog label or key is dropped before normalization. A note for a field not looked for is dropped; repeated notes for
  one field: the first wins; a field without a note gets `{shown: null, missing: null}`. No fields looked for → matching
  is skipped, `notes` is empty and the page shows "No fields chosen." with Choose fields.
- The page always shows the stored `notes` (the fields at analysis time), also when the student has since removed a field;
  the analysis is then out of date anyway.

- **2026-12-01:** The producer asks for delivered behavior/results and what they show for the exact area.
  A missing line must name a gap in evidence for that area, never a deficit in About or profile structure. Either
  line can be null when unsupported. Area matching, storage shape and the empty state are unchanged. Notes and strengths remain model-written observations, not source quotes.
- **2026-12-02:** A design choice is evidence of applied work even without a baseline. Project edit guidance (R4)
  distinguishes that from an actual change claim; field note matching and output shape stay unchanged.
- **2026-12-02 Area synthesis**: `shown` summarizes the strongest area-relevant evidence across projects and About, not
  an incidental tool. `missing` is the most important evidence gap grounded in the area's demand or ordinary target-level
  expectations. Describe what's not shown in the profile yet, not a skill deficit or an assumed lack of advanced depth.
  Use null if unsupported. The one-plus-one shape and 120-character cap stay unchanged.

## R6. Validation and filtering of the answer
- Validate project indices and practice skills against the final request's project list and exact eligible skill enum
  before mapping steps to the existing stored shape. Ignore the worksheet, edit type and language cue; no legacy
  fresh-tool fallback. Legacy **stored** rows are still readable.
- Offer up to 24 numbered quote units per About or project description (each ≤ 220 characters), plus
  each project title. Only complete units within the sent prefix are quoteable. Both providers get nullable evidence
  ID enums; About may use only `a.sN`, and project/practice steps may use only `pN.sM` or `pN.title` for the selected
  project. Missing, invalid or cross-source IDs yield null; ignore model-written quote text. No new content filters,
  retries or calls. The IDs and source lookup are not stored, logged or exposed.
- **2026-12-02 Evidence layout**: Split masked text at sentence-final punctuation, list markers at line starts, or
  blank lines. Join PDF-style soft wraps with one space and omit leading bullet markers in quotes; otherwise preserve
  the masked wording and internal spacing. Determine completeness against the original source spans before formatting,
  so a request-size cut inside a wrapped item cannot offer a partial quote.
- Missing/malformed list envelope or unusable JSON → `failed`. Extra keys are ignored. Text keeps the 007 `normalize`
  rules. Nonempty text slightly over its bound is shortened at the last word boundary with room for `…` (or cut in the
  first word). Raw strings over 4× the bound are rejected before normalization. The bounds for stored
  results and REST responses are 120 per note line, 80 per title, 220 for evidence/issue/reason, 260 for action,
  and 360 for examples. Skill names are never shortened. The wider limits do not rewrite existing rows.
- Missing or invalid strength title/evidence drops the strength. An invalid note line becomes null. A step must have a
  valid priority and target, and nonempty title, issue, reason and action. Text edits must have a string or null example;
  practice has no example. Map block type to kind and store the inactive target as null. No server heuristics for
  recommendation quality.
- Sort steps by priority before deduplication and the 5-step cap; provider order breaks ties. Deduplicate by section,
  normalized skill key or case-insensitive title. Strengths are deduplicated by title and capped at 5. A usable result
  needs ≥ 1 strength and ≥ 1 step. Assign `s1`…`s5` only after ordering and filtering. Ids are scoped to `made_at`.
- The stored result contains cleaned values only, not the raw answer. At read time only, map a legacy strength's `reason`
  to `evidence`. For a legacy step keep `reason` as the old explanatory text and expose `priority`, `evidence`, `issue`,
  `action`, and `example` as null rather than guessing. Preserve IDs, order, `made_at` and hidden IDs. No backfill and
  no legacy fallback for fresh tool arguments. Render plain text, not Markdown or HTML.

## R7. Running an analysis
Same lifecycle as 007 (`src/student_skills/analysis.py` lines 90–135 and 155–193, `repository.py` 50–61), in a new
`ProfileAnalysisService` on `app.state`:
- **Start (`POST /runs`)**: checks of the contract in order. Admission: a process-wide slot (at most 3 for NeuralDeep, 4 for ScaleDown) is reserved before
  the insert and held until the task ends; the insert commits; the 202 snapshot is read before the task is scheduled; if
  scheduling fails the slot is released and the run finished `failed` unsent. No slot → 503 `analysis_busy`, nothing
  inserted. `expected_made_at` (R13) is compared with the stored analysis under the profile lock in the same transaction as
  the insert.
- **Claim**: one transaction: lock the profile row; the run must be unfinished, unclaimed (`sent_at IS NULL`), with at
  least 10 s left before `deadline_at`; the profile must still have ≥ 5 skills and ≥ 1 project; build input and fingerprint
  from this read; check the rolling limit again counting this run; set `sent_at = now`; commit. Any check failing → finish
  `incomplete` (skills or projects) or `failed` (time, limit) unsent and not counted.
- **Call**: R1/R15, inside `asyncio.timeout`. The request is built and checked before the claim; if the call is abandoned
  locally before any byte is sent (no time left after the claim commit), the run clears its own `sent_at` under the profile
  lock, also when it is already expired. Raw answer strings longer than 4× their limit are dropped before normalization, so
  processing stays bounded.
- **Finish**: one transaction: lock the profile row — if the profile is gone, discard (no resurrection); `UPDATE
  profile_analysis_runs SET finished_at, outcome WHERE id AND finished_at IS NULL AND deadline_at > now`; zero rows →
  discard. On `done`, upsert `profile_analyses` with the result, the claim's fingerprint, `made_at = now`, `hidden = []`.
  Data changed since the claim → the result is still kept; the fingerprint shows it stale at once.
- **Confirmed no-send vs unknown delivery**: `sent_at` is cleared (not counted) only for `httpx.ConnectError` /
  `ConnectTimeout` raised before any request byte was written; every other failure after the claim counts.
- **Deadline and restart**: expiry is logical. `GET` reports a run past `deadline_at` as not running and `last` as `failed`
  (counted only if `sent_at` is set); the next `POST` retires it in its transaction. No startup sweeper is needed: after a
  restart nothing runs, and the state reads correctly. Shutdown cancels and awaits the tasks before the engine is disposed;
  a cancelled run stays unfinished and expires logically.
- **Polling**: 1.5 s while running, as in 007.
- **Alternatives**: reuse 007's `AnalysisService` with a strategy (its finish logic is CV-specific; a shared base would touch
  released code for little gain).

## R8. Limit
- Counted runs: `sent_at IS NOT NULL` and `sent_at > now − 24 h`. `remaining = 5 − counted`; `resets_at` = oldest counted
  `sent_at` + 24 h. Pruning on the next start deletes only finished runs with `coalesce(sent_at, started_at) < now − 24 h`,
  so a dispatch inside the window is never pruned. Hiding a step never counts.

## R9. Completeness
- Complete = a student profile, at least 5 rows in `student_skills` and at least 1 project (owner's manual check). The
  study fields are required by the profile schema.
- `GET` when incomplete returns `complete: false`, `skills_count`, `projects_count`, no analysis, and `has_saved` (FR-015),
  even if one is stored; the stored one is kept and shown again when the profile is complete, marked stale if the data
  changed.
- `POST` when incomplete → 409 `profile_incomplete`; nothing stored. The claim re-checks both counts (incomplete outcome).
- No student profile → 403 as in 007; the app's profile guard sends the student to onboarding before the page loads.

## R10. Client data (same rules as 007 R11)
- Query key `["me", userId, "profile-analysis"]`, cleared with the other private queries on account change.
- Every `State` — GET, mutation success, and the `state` inside 409/429 bodies — is checked: `account_id` must equal the
  signed-in account, else it is dropped, the account is read again, and nothing is written to the cache (as
  `frontend/src/features/skills/hooks.ts` lines 21–32). A snapshot older than the cached one is ignored: `now` is taken inside the snapshot transaction, sent with microseconds,
  and compared exactly (not via `Date.parse`) at the final cache write of GETs, mutations and adopted error states.
- On an account mismatch the page hides all private content at once until `/me` confirms the account; mutations check the
  live account again at their final cache write. The hidden-step queue and rollback are scoped to `(account_id, made_at)`:
  a 409 for an old analysis does not drop pending work on the new one.
- Saving the profile (003) or the skills (007) invalidates this query, so "out of date" shows without a reload.
- Client-only state — edited markers, the pending Undo, optimistic hidden ids — is keyed by account id and `made_at` and is
  discarded when either changes.
- 401: cached content is hidden, polling stops, the page shows "Your session ended" (007 rule).

## R11. Hidden steps
- `PUT /api/student/profile-analysis/hidden` `{account_id, made_at, ids}` replaces the hidden set of the stored analysis.
  `made_at` must equal the stored one (else 409 `analysis_changed` with `state`); ids must be ids of its steps (else 422
  `malformed`). Body at most 4 KB, read after the session check; no AI call, not counted. A new analysis starts with `[]`.
- **Concurrency**: last write wins for the same analysis (a second tab's set replaces the first's); this is accepted because
  the set is small, visible and reversible. Within a tab, writes are serialized: each PUT sends the full set from the latest
  local state after the previous PUT settled; the optimistic set overrides polled snapshots until the queue is empty; on an
  error the tab rolls back to the server's `state`. Undo is bound to the analysis (`made_at`) and the step id it hid; after a
  new analysis it is dropped.

## R12. Steps lead to their target and back
- **Return context**: the analysis page builds the return path with URL APIs:
  `/app/profile/analysis?step=<id>&made=<made_at as epoch ms>`. Edit profile and Skills accept `back` only when, parsed
  against the app origin, it is same-origin with the exact path `/app/profile/analysis`; anything else is ignored (their
  normal back link is used).
- **Profile step** → `/app/profile/edit?back=<return path>#<section anchor>`; back link label "Profile analysis". A successful
  Save returns to the return path plus `edited=<section>` and one toast "Saved"; Back/Cancel returns without `edited`. Save
  appears only after a change (003 behaviour); a section that is already right is left with Back, and the step can be hidden.
- **Skill step** → `/app/profile/skills?add=<skill>&back=<return path>`; the skill is seeded into the draft once, after the
  signed-in account's skills state loaded; if already saved, nothing is added; if the list is full (30), the normal 007 limit
  message shows. A successful Save uses 007's leave-blocker bypass and returns to the return path with one toast "Saved";
  Back/Discard returns without saving.
- **Done state on return**: a skill step is "added" when the current skills (GET `/api/student/skills`) list the skill; a
  profile step is "edited" when `edited=<section>` arrived for the same `made`, remembered in sessionStorage keyed by account
  and `made_at` (R10). Focus goes to `li#step-{id}` if `made` equals the current analysis's `made_at`, otherwise to the tray
  heading and no marker is set. Invalid or missing `step` → no focus change.
- **Choose fields** (no-fields readout) opens Edit profile `#looking-for` and **Add skills** (incomplete) opens Skills, both
  with `back` = `/app/profile/analysis`; they are not steps and set no markers.
- **`keep_suggestions`**: 007's `PUT /api/student/skills` deletes all waiting suggestions when the draft's
  `suggestions_version` is current, and only the suggestions now saved when it is not (`src/student_skills/router.py`
  165–169). With `keep_suggestions: true` the save always takes the second branch: suggestions equal to a saved skill are
  deleted (so the aside and the My profile count stay right), all others are kept; `suggestions_version` bumps only if rows
  were deleted, as today. Strict boolean, default `false`; every other 007 rule (validation, 30 skills, `skills_changed`) is
  unchanged. The Skills page sends `true` only when opened with `?add=`.

## R13. First analysis from the entry
- The My profile entry, while no analysis is stored and `entryStarts` holds, navigates to `/app/profile/analysis?start=1`
  with router state `{fromEntry: true}`. The page starts a run on load only when both the flag and the router state are
  present (a copied or bookmarked URL has no router state and does not send) and `canAutoStart` holds (complete, no analysis,
  nothing running, key available, `remaining > 0`, no busy refusal, no failed or unavailable run newer than the analysis).
- The page consumes the intent synchronously before posting: it replaces the URL without `start` and clears the router
  state, and guards with a ref so StrictMode's double effect posts once. It does not wait for eligibility to change later.
- `POST /runs` carries `expected_made_at`: `null` for a first run, the shown analysis's `made_at` for Update/Try again over a
  result. The server compares it with the stored analysis under the profile lock; a mismatch → 409 `analysis_changed` with
  `state`, nothing inserted or counted. So a stale first-run tab cannot start an update after another tab finished.
- The automatic start sends `auto: true`; the server then also refuses (409 `analysis_changed`, not counted) when a run
  finished `failed` or `unavailable` after the stored analysis (or at all, when none is stored), so a second entry tab cannot
  turn a failed first run into a retry. Try again sends `auto: false`.
- `expected_made_at` is the `made_at` of the snapshot the student saw when acting (the rendered one), never a newer cached
  one; if the cache already holds a different analysis, the page shows it instead of posting.
- A lost POST response (network error) is reconciled by refetching GET; it is never retried automatically. A failure waits
  for Try again. Updates are manual (Update analysis). No consent notice (FR-002).

## R14. Which message the tray shows
Precedence, top first; the saved result always stays beneath:
1. `run.running` → running / updating.
2. key not configured (`available: false`) → "Analysis isn't available right now.", no action.
3. limit reached (`remaining = 0`) → "You can analyze/update again {resets_at}.", no action — also when the last run failed
   (the reset time is the actionable fact).
4. busy refusal of this tab (the newest event the student caused) → neutral line with Try again.
5. last run newer than the analysis is `failed` → "Analysis failed." / "Update failed." with Try again.
6. last run newer than the analysis is `unavailable` (provider refused) → "Analysis isn't available right now." with Try
   again, so a recovered provider is usable without an automatic send.
7. out of date → Update analysis; no analysis → Analyze profile.

## R15. NeuralDeep Hub for profile writing (2026-12-01)

- **Decision**: ScaleDown describes `toolcall` as a routing model in its own docs; it gave structured outputs but is not
  suitable for drafting prose. The owner chose NeuralDeep Hub for profile analysis. If `NEURALDEEP_API_KEY` is absent,
  keep the existing ScaleDown tool-call path when `SCALEDOWN_API_KEY` is set. CV skill extraction stays on ScaleDown.
  Exactly one provider receives each run; do not fail over or retry after a sent request.
- **Data handling**: models on NeuralDeep's own GPUs process data in Russia. NeuralDeep's offer permits technical logs
  for up to 30 days and no training on customer data. The allowlist accepts only `qwen3.6-35b-a3b`, `qwen3.6-fp8`, and `qwen3.8-27b` and their `-noreason` variants.
  An unlisted model makes analysis unavailable with a reason in server logs; do not fall back to ScaleDown in that
  case. Verify GPU residency in the catalog before changing the allowlist. The masking, validation and no-body logging rules still apply.
- **Gateway**: HTTPS `POST https://api.neuraldeep.tech/v1/chat/completions` (base configurable), bearer auth, strict
  `response_format: json_schema` built per request. Close every object and require all of its properties; use nullable
  strings/enums for absent text and `[]` for empty lists. Keep `pattern`, `description`, `minLength` and `maxLength`
  off the NeuralDeep wire: constrained decoding can stop a string at the cap mid-sentence. Array and enum constraints
  remain. The shared prompt asks for complete notes of about 12 words and examples of at most two complete sentences.
  It rules out demanding employment evidence or job titles and limits renaming to genuinely generic project names.
  Use project titles in visible text and keep IDs, indices and keys internal; the ScaleDown tool annotations reinforce
  that distinction. ScaleDown retains its forced tool schema and regex, with the updated visible string limits (R6). Parse only
  `choices[0].message.content`; ignore `reasoning_content`. App-side structural bounds and word-boundary shortening
  (R6) still apply; there are no new content filters.
- **Live bisect**: A tiny enum/object control constrained output. An otherwise tiny schema with `^[^0-9]*$` returned
  multiple objects interleaved with trailing text. Nullable type arrays, a null enum member, `anyOf`, and zero-length
  arrays (with and without `items`) each worked in a small probe. The nullable string's `maxLength` worked in that
  probe, but a bare array returned `[]` despite `minItems: 1`, and a combined probe exceeded `maxItems: 2`. On one
  numeric fixture variant where the old strict schema already omitted its regex, the full annotated schema exhausted
  4,000 tokens; removing descriptions completed in 5.9 s, and omitting the worksheet instead took 5.0 s. Thus regex
  is a reproducible problem, not the sole cause. [vLLM](https://docs.vllm.ai/en/latest/features/structured_outputs/)
  supports multiple backends; [LLGuidance's schema docs](https://github.com/guidance-ai/llguidance/blob/main/docs/json_schema.md)
  cover bounds, unions and patterns without lookarounds, but upstream support does not prove enforcement at this gateway.
- **Model and quality**: Keep `qwen3.6-fp8-noreason` and its 4,000-token budget. After the prompt and wire-schema change,
  the paced invented-fixture check returned 11/11 usable with `noreason` (5.17–15.24 s) and 10/11 with `qwen3.6-fp8`
  at 8,000 tokens (10.87–28.83 s, including one HTTP 200 rejected by the parser). All responses reported `finish_reason: stop`;
  the runner can collect latency and completion tokens with `--max-tokens` as a probe-only override. Neither model
  asked for commercial experience or suggested replacing a project name with a job title in the accepted outputs.
  Exact internal keys appeared in 2 of the 10 accepted reasoning results and all 11 non-reasoning results. Both also
  used internal-looking labels, invented or overclaimed facts, and missed exact quotes or source language. App-side
  shortening was still visible on some lines. The reasoning model
  was not clearly better overall; `done` measures parser acceptance, not prose quality, and does not establish SC-002.
  Keep temperature 0, seed 42 and the 60 s run deadline; send `reasoning_effort: low` only for `qwen3.8-27b`.
- **NeuralDeep field guide**: Keep schema descriptions off the wire. A compact system-prompt guide distinguishes
  visible prose from container names, gives examples of the expected wording, and names the exact character limits
  without reintroducing constrained-decoding string caps. A second paced `noreason` pass accepted all 11 invented
  fixtures (4.25–11.92 s). Visible key leaks fell from 26 strings to zero and clipped strings from 14 to two (one
  note and one quote in the same fixture). Unsupported claims and wrong-language drafts still occurred. That guide-only test
  used the earlier caps. The guide now names the wider FR-009 caps and aims below them (100/65/185/220/300 for
  note/title/detail/action/example). The wider-cap pass accepted 9/11 fixtures: one provider timeout and one HTTP 429.
  Among the nine accepted responses, no visible value was clipped and none exposed an internal key; unsupported
  claims and wrong-language rewrites persisted. The failed fixtures cannot be assessed for text quality. These checks
  do not establish SC-002.
- **2026-12-02 About guidance**: The NeuralDeep field guide reinforces R4 with a developer-introduction example grounded in
  demonstrated work, not Education or Looking for facts. The strict schema shape and server parsing are unchanged.
- **2026-12-02 Project claim guidance**: The field guide uses a non-comparative example instead of modeling a
  before/after rewrite in every request. The shared prompt makes baseline advice conditional on an actual claim of
  change. Strict schema shape, string constraints and answer parsing are unchanged. A paced run accepted 12/12
  invented fixtures, with 24/24 non-null quotes matching the sent refs and one null quote. The PDF-wrap fixture
  offered three complete design bullets. The only project edit asked for the middleware's benefit and quoted its
  complete bullet with wraps joined; no step asked for a baseline or before/after. The queue and CI bullets were
  not selected for edits. The model still suggested an About edit despite a clear focus; this run is not SC-002 sign-off.
- **2026-12-02 Evidence-first review check**: Both wire schemas carry the hidden tags (R4). NeuralDeep keeps the
  character budgets in the field guide, not decoder string limits. The first paced run with the expanded worksheet
  accepted 13/15 invented profiles, with 20/20 non-null quotes matching. One HTTP 200 failed answer validation at
  `stop`; one exhausted the 4,000-token budget. After making the skip rules explicit in the final prompt check, a
  paced pass over the three new fixtures accepted 3/3 with 3/3 matching quotes. It skipped the About with stated
  engineering values and the bullet with an explicit design benefit. The Zustand note did not speculate about depth.
  The notes were still uneven: one generalized FastAPI across projects, one summarized only the design system and
  wrongly grouped build tooling with missing testing, and one listed tools alongside responsive layouts rather
  than summarizing the delivered interfaces. The three examples added unstated CI checks, manual testing or keyboard
  navigation; two substantively omitted source facts. This is not quality sign-off.
- **Evidence-ID check:** One paced `qwen3.6-fp8-noreason` run accepted 10 of 11 invented fixtures (5.57–14.04 s).
  All 21 non-null step quotes matched the sent source, with one null step quote. The remaining fixture received HTTP 500
  and was not retried. Exact quotation does not establish that the recommendation or the other model-written prose is accurate.
- **Free plan**: The model is configurable; alternatives include `qwen3.6-fp8`, `qwen3.6-35b-a3b`, and
  `qwen3.6-35b-a3b-noreason`. The Free quota is 46,112 input tokens including the schema,
  5 requests/minute, 3 in parallel, 100 per 3 hours and 500 per week. Send at most 40 KiB per NeuralDeep request (prompt,
  data and schema together, leaving token headroom). Trim masked project descriptions against the actual serialized
  request, including the changing evidence enums; retain the final size check and fingerprint the full profile.
  ScaleDown uses the same budgeting with its 64 KiB limit. Requests still over the cap fail before dispatch. Admission caps active runs
  at 3 per backend process. The gateway enforces the remaining account-wide quotas. A 429 with `Retry-After` is a failed
  run with a rate-limit log reason; the header is not used to schedule another attempt.

## Revision 2026-12-04: production on OpenRouter (supersedes R1, R2, R3 demand/position types, R4 location, R7 deadline, R15)

Owner decisions are in spec Clarifications "Session 2026-12-04". Facts behind them: 0.9.0 is unreleased (no
`src/profile_analysis` on `main`), so stored analyses exist only in dev databases; seven local DeepSeek runs took
74.9–290.6 s and returned 3–6 recommendations; the production deploy (`deploy/compose.yaml`, `deploy/aws.yaml`) passes no
AI key yet; the Docker image copies only `src/`.

### R16. Provider and request

- The route asset, `src/profile_analysis/assets/openrouter-route.json`, is the source of truth for model
  `deepseek/deepseek-v4.1-flash-1017`, provider order, caps and optional reasoning. Owner decision 2026-12-05 after
  Sail Research returned 429 (`ttft_deadline_guard`): OpenRouter tries only `deepinfra/fp8`, `pareto-inference/fp8`,
  `tenstorrent/fp8`, in order, with ZDR and data collection denied.
  `order` determines the sequence, identical `only` limits eligibility and `allow_fallbacks: false` disables unlisted
  public providers, not later entries in `order`. Keep `require_parameters: true` and `json_object`. When absent
  or null, omit `reasoning` from the request. Owner decision 2026-12-05: production sends
  `reasoning: {"effort": "high"}` for both analysis and wording; see
  [reasoning evaluation](reference/advisor-eval/reasoning-2026-12-05.md).
- `max_price` filters eligible providers at $0.10/M prompt and $0.40/M completion. This excludes DeepInfra outside its
  discount and Pareto at peak pricing, leaving Tenstorrent when neither passes. Inference Net cannot serve at these caps.
  See [OpenRouter provider routing](https://openrouter.ai/docs/guides/routing/provider-selection#max-price).
  Live invented-data probe: production caps returned 200 DeepInfra; lowering prompt cap to $0.07/M returned 200
  Tenstorrent with the same list and 404 with DeepInfra alone. A non-serving first entry still returned 200 DeepInfra.
- Outcome map: 401/402/403/404 → unavailable; 429, 5xx, transport errors, timeout, an `error` object in a 200 body,
  `finish_reason != "stop"`, unparsable or structurally invalid content → failed. No app retry or model fallback. A connect error
  before sending clears `sent_at` (not counted), as today.
- Deadlines: analysis 330 s from the start (setting `profile_analysis_deadline_s`), wording 120 s (setting
  `refinement_deadline_s`), each enforced with `asyncio.timeout` around the whole call; bounded body read kept
  (`src/scaledown_http.read`). Capacity: 8 analyses and, separately, 8 wording requests per process.
- Wire format: strict `json_schema` response format on the original route. The working comparison path used `json_object`
  and a DeepSeek native-schema probe was inconclusive (429; `reference/advisor-study/openrouter/report.md`), so task
  T044a proves both schemas on the original ZDR route with invented data before the client is built. If the route
  cannot honour it, work stops and the owner decides; no silent fallback.
- Logs: ids, outcome, status code, duration, provider name and error type only; never the key, inputs, answers or model output.

**Decision update 2026-12-04:** The strict `json_schema` checkpoint above is historical. The
[A/B check](reference/live-2026-12-04.md#ab-json_schema-vs-json_object-owner-authorized-invented-data) on the same historical
route returned schema-valid placeholders in all three strict runs and usable advice or wording in all three `json_object`
runs. Both operations now use `response_format: {"type": "json_object"}` with the full operation schema appended to the
system prompt after a blank line. There is no wire schema, keyword stripping, or wire-format fallback. The server checks the full
schema and applies `advisor.normalize` for analysis.

### R17. Sent data and fingerprint

The advisor receives the masked snapshot (`PROFILE_KEYS`): academic data, target field labels, confirmed skills (sorted),
projects (title, description, `has_link`), languages (sorted), About. Position types and opportunity demand are not sent.
The fingerprint is computed over exactly this masked snapshot (so an edit that only changes masked contact text, or a
project URL that stays present, does not make it out of date), read by the same reader for state, claim and refinement (today
`read_state` → `read_inputs` without `has_link` (`repository.py:54`), while the comparison sends it; using them unchanged would make
every analysis out of date). Adding or removing a project link makes the analysis out of date; vacancies and position
types do not.

### R18. Assets in the repository

`system-prompt.txt` (one prompt with ANALYSIS and REFINEMENT sections; the selected schema is appended per call),
`response-schema.json`, `refinement-response-schema.json`, `openrouter-route.json` live in `src/profile_analysis/assets/`,
are tracked in git and loaded once at import by `assets.py`; a broken checkout fails at startup and in tests. Schema adds
`maxItems: 5` for recommendations and strengths, and `refinement_questions[].options` (0–3, 1–48 characters, unique).

### R19. Wording requests (refinement)

- Endpoint `POST /api/student/profile-analysis/refinements` on the stored analysis (`made_at`, recommendation id).
  Refused (404 `refinement_unavailable`) when the analysis is out of date (fingerprint differs), the step has no questions or
  is unknown; 409 `analysis_changed` when `made_at` is not the stored one.
- Binding: answers by question index, at most one each; `not_measured` only for `scale` and `quantification` (422
  otherwise); at least one `answer` action (a batch with only `not_measured` is finished on the client and never sent).
  Outbound allowlist for a wording request: the step's title and action, the current original text of its target
  (from the masked snapshot), and per question the question text, kind, options and the answer — nothing else of the
  stored recommendation. All pass through the same profile-aware redactor as the analysis inputs (`inputs.py`). The model's rewrite is checked structurally (original text matches the current profile text, evidence
  pointers valid); precision is enforced by the prompt and measured by SC-008 (owner rule: fix at the source).
- Limit: table `profile_refinement_calls`; the quota is successes plus live reservations in the last 24 h (failed calls
  are refunded, so it is not "20 sent"). Count and insert under `SELECT … FOR UPDATE` on the profile row. The 120 s clock
  starts at the reservation insert; a reservation counts until it finishes or `started_at + 120 s + 30 s` passes; a failed,
  timed-out or cancelled call (client disconnect) deletes its row; a success sets `finished_at`; a call cannot finish after
  its deadline (`asyncio.timeout`), so an expired reservation is never resurrected; rows older than
  24 h are pruned on insert. 429 `refinement_limit` carries `resets_at`. The state exposes `refinements.remaining` and
  `resets_at`, so the dialog can warn on open.
- No profile snapshot is stored: wording always uses the current masked profile, which equals the analysed one because
  out-of-date analyses are refused.

### Supersession note (2026-12-04)

R1, R2, R4 (provider and location), R3 (demand, position types), R6 (filtering — now structural checks only, see FR-009),
R7 (60 s deadline, capacity 4, NeuralDeep call rules) and R15 are historical where they differ from R16–R19.
