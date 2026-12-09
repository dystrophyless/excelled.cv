# Research: Career Recommendations (013)

These are the decisions taken for the plan. The owner's decisions are in the [spec.md](./spec.md) Clarifications. An
independent reviewer attacked the idea twice (`archive/proposal-r1.md`, `archive/proposal-r2.md`). The approved design
is [ui-spec.md](./ui-spec.md), built from [proposal-ux.md](./proposal-ux.md); §5 of that proposal is the source for
R2–R4 and R13.

## R1 — One new backend module, reusing 008 and 010 parts

- **Decision**: New `src/career/` module: `catalogue.py` (loads and validates the asset), `inputs.py` (masked
  records + fingerprint), `grounding.py` (checks of the AI answer), `openings.py` (opportunities under a direction),
  `repository.py` (state snapshot, limit), `service.py` (admit / claim / finish), `router.py`, `schemas.py`,
  `models.py`, `answers.py` (save + prefill), `assets/` (`catalogue.json`, `system-prompt.txt`, `response-schema.json`,
  `openrouter-route.json`).
  Reused without change: masking (`profile_analysis.inputs.masker`, `row_private_values`), quote matching
  (`profile_analysis.matching.match_text`), the OpenRouter client (`matching.openrouter.OpenRouterClient` with its own
  `CompletionAssets`), the 010 score and rank key (`matching.score`), the active-opportunity query
  (`opportunities.read_model.active`, `vacancies.repository.load_skill_rows`), the student-profile guard
  (`profiles.dependencies.require_student_profile`).
- **Rationale**: 008 already solved the run lifecycle (one run at a time per profile with a partial unique index,
  rolling limit, deadline, restart safety, no DB connection held across the AI call); 010 solved the allowlisted
  record payload and the provider route. Copying the 008 service shape keeps reviewers on known ground.
- **Alternatives**: extending `profile_analysis` (rejected: different result, different limit, and 008's service is
  already large); a generic "AI run" framework (rejected: two existing users differ in details, premature).

## R2 — The catalogue is a versioned JSON asset, validated at import

- **Decision**: `src/career/assets/catalogue.json`, version 2 (content in [catalogue.md](./catalogue.md)):
  - `version`;
  - `generic_skills[]`;
  - `directions[]`: 40 directions plus 3 any-stack groups, each with `id` (stable slug), `name`, `family`, `summary`,
    `field` (a `VacancyField` or null), `markers` (a list of `{name, aliases}`), `group` (the id of the any-stack group
    a stack direction belongs to, or null), `is_group`, `catch_all` and `junior_skills`;
  - `kinds[]` (12): `{id, label, description, icon, directions[]}`;
  - `looking_for_map`: a 003 field mapped to a kind id.

  Import-time validation fails the app if any of these holds:
  - ids are not unique;
  - a field is not an accepted field;
  - a marker or alias equals a generic skill;
  - two non-group directions share a field and either has no markers, except a documented `catch_all` (QA manual);
  - a direction is covered by no kind;
  - a kind or map entry names an unknown id;
  - a stack direction's `group` is not an `is_group` direction of the same field.
- **Rationale**: the catalogue is product content reviewed by the owner, not admin data (spec Assumptions). A version
  number lets FR-016 mark old results when it changes.
- **Alternatives**: DB table with an admin screen (no admin role exists); letting the AI name directions (rejected by
  the owner).

## R3 — What is sent: records with local source ids

- **Decision**: The request holds `student.records` built like 010 `build_ai_payload`: `about`, one `project` per
  project (title, description), `studies` (degree, university, major, study_year, graduated), one `skill` record per
  skill (`field: name`). Each record has `source_id` (`s1`…). Non-empty languages (name + level) and looking-for
  values (field labels, position type labels) go in `student.context`, without source ids; they cannot be cited.
  Free-text values are masked with `masker(full_name, row_private_values(row))`. The request starts with the catalogue
  as `{id, summary, group?, markers?, catch_all?}` for all 43 directions. Only rows with `group` carry markers, flattened
  to names and aliases. The catalogue is followed by `student` and then `answers`:
  `{not_sure: bool, kinds: [{id, label, directions[]}]}`. The prompt states that answers are preferences, never
  evidence of ability. No GPA, city, contacts, links, CV, account data, opportunity data or counts (FR-007).
- **Projection**: one query in the shape of `profile_analysis.inputs.read_inputs`. It reads the FR-007 fields, plus
  the private values used only for masking (`full_name`, `city`, phone, whatsapp, telegram, link URLs, the account
  email and the CV file name). `row_private_values` needs exactly those columns. The private values are used for
  masking and never sent.
- **Fingerprints** (FR-016): two sha256 values, both computed on every read from current data (as 008 does), so
  FR-016 needs no triggers on other tables:
  - `profile_fp`: the canonical JSON of the **unmasked** FR-007 field values plus `catalogue.version`. Masking depends
    on contacts, so hashing masked text would let a phone change mark the result.
  - `answers_fp`: the canonical saved answers.

  The status line names what differs: profile, answers or both.
- **Rationale**: positional source ids keep project database ids off the wire; the server keeps the map
  `source_id → (source, record_hash, label)` for the run, so evidence is anchored to record content (R6).

## R4 — The AI answer and its checks

- **Decision**: a JSON object. Since 0.13.1, career sends `response-schema.json` as strict `json_schema`
  (`career_directions`); 008 analysis and 010 matching retain `json_object`:
  `{"directions": [{"id", "evidence": [{"id", "kind": "picked|done|related", "kind_id", "source_id", "field",
  "quote"}], "why_clauses": [{"text", "claim": "did|picked|studies|role", "support": [evidence id]}]}]}`.
  `directions` holds 0–3 items, `evidence` 1–3 and `why_clauses` 1–2.
  - **Strict schema**: every object declares all properties required and disallows additional properties. The wire
    schema omits array bounds for compatibility across strict-schema providers; the prompt still specifies them,
    and local `_validate` still enforces them with no change to `_parse_response`. The route keeps
    `require_parameters: true`: an endpoint unable to honor `json_schema` is ineligible, not silently downgraded.
  - **One item shape**: every evidence field is a required string, and unused fields are `""`. A picked item fills
    `kind_id`; a done or related item fills `source_id`, `field` and `quote`. The 010 validator
    (`matching/openrouter.py` `_validate`) supports no `oneOf` and no nullable strings, so the schema avoids both. Every
    evidence item carries its own `id` (`e1`…), and clauses cite those ids, so two quotes from one record stay apart.
  - **Failure boundary**: an envelope or schema failure is a failed run (the 010 client raises). Every check below
    drops only the item, clause or direction.

  The server (`career/grounding.py`) checks the answer item by item:
  - **Direction `id`**: it must be in the catalogue and not repeated, otherwise the direction is dropped. A stack
    direction is replaced by its `group` unless a surviving done or related quote contains one of its markers or
    aliases as a whole token (`skill_key` tokens; "Java" never matches "JavaScript") (FR-011). A group already present
    absorbs the duplicate, keeping the position of the first of the two.
  - **Done or related evidence**: `source_id` must exist. Either `field` is a free-text field of that record
    (`about.about`, `project.title`, `project.description`, `studies.major`, `studies.university`) and `match_text`
    finds the quote (≥ 3 words or ≥ 12 characters), or the quote is the exact full `studies.major`, even when short.
    A `skill` quote must equal its full name exactly. `done` is allowed only from `project` or `about`. Otherwise the
    item is dropped.
  - **Picked evidence**: `kind_id` must be in the saved answers, and that kind must cover the direction (or its group).
    The server builds `{source: "answers", label: "You picked", quote: <kind label>}`.
  - **Clauses**: `text` must be ≤ 160 characters, with no mask tokens (`[link]`, `[phone]`, `[email]`, `[redacted]`).
    Every `support` ref must point to a surviving evidence item of the claim's kind: `did` → a done item, `picked` → a
    picked item, `studies` → a related item from `studies`. A `role` clause has no support. A failing clause is dropped.
    The surviving clauses are joined into the why; if none survive, there is no why.
  - A direction with no evidence left is dropped.

  The surviving 0–3 directions keep the AI's order (FR-012); the server never re-sorts, even when a dropped item moves
  a direction to another FR-012 category, because re-sorting would rank on partial evidence. SC-002 judges the order, and the evidence is ordered picked, done, related. Zero
  directions is a valid result (FR-011, `empty: true`). `worth_exploring` is derived: no done item. The semantic check
  ("is the student the actor?") is carried by the prompt and verified by SC-002. The source-type rule (done only from
  project or About) is the only part the server can enforce.
- **Rationale**: 010 showed that structure plus quote checks stop invented facts but not inflated meaning. The
  done/related/picked split and the clause claim types put the semantic call into explicit, reviewable fields.
  SC-002 checks them on invented holdouts (prompt-critic rounds before the live check). The AI never sees opportunity
  data, so it cannot cite it.
- **Alternatives**: letting the server compute "done/related" (impossible from text); keeping `json_object`, which
  let a malformed completion through with `finish_reason: stop` in the SC-001 timing run (see R9).

## R5 — Run lifecycle: 008's service, smaller

- **Decision**: `career_runs` mirrors `profile_analysis_runs` (id, profile_id, started_at, deadline_at, sent_at,
  finished_at, outcome; partial unique index on running runs). `CareerService` copies 008's `start / _run / _claim /
  _finish`: lock the profile row, retire expired runs, refuse `answers_required` (none saved), `career_running`, `career_changed` (expected `made_at`
  differs), `career_limit`, `career_busy` (in-process capacity 8), then insert the run, commit, start the task.
  Deadline 120 s (FR-006); claim margin 10 s.
  - **Limit**: 5 per 24 h, counted on `done` runs plus a running run whose deadline has not passed (FR-005). Failed and
    unavailable runs never count, expired ones included. `resets_at` is taken from the oldest counted run.
  - **Answers**: PUT `/answers` takes the same profile-row lock and increments `revision`. POST refuses
    `answers_changed` when the body's `answers_revision` differs.
  - **Reads never write**: the GET projects an expired run as failed. The next PUT or POST retires it physically under
    the lock.
  - **Late workers**: `_finish` writes the result only if its run row is still open and before its deadline. A late
    worker or a retired run stores nothing.
  - **Shutdown**: on app shutdown, the service cancels its tasks as 008 does. The deadline covers the restart.
- **Finish**: store the result with both fingerprints of the data actually sent (not re-read at finish), so a change
  during the run shows the new result at once as based on previous data (FR-018). Starting a run never touches the
  stored result.
- **Rationale**: identical guarantees to 008 (two tabs → one run; restart → the deadline retires the run) with known
  code.

## R6 — Stored evidence and FR-017

- **Decision**: the result stores each evidence item as `{id, source: "project"|"studies"|"skill"|"about"|"answers",
  record_hash?, label, field?, quote, kind, kind_id?}`, and each clause as `{text, claim, support: [evidence id]}`.
  `record_hash` is the sha256 of the quoted record's unmasked content. Project ids cannot be used, because
  `profiles.repository` recreates project rows on every save.
  - On **every** read, current or not, an item is shown only while a current record of the same source has the same
    `record_hash`, and its quote and label still match that record masked with the current private values. So an unrelated edit elsewhere keeps it; an edit of the quoted record (including a change of who did
    the work) hides it; and a deleted record hides it.
  - A picked item is shown only while its kind is saved.
  - A clause is shown only while all its support is shown.
  - A direction whose id left the catalogue is not shown.
  - A direction whose evidence all fell away stays, with its name, description, openings and the status line.
- **Rationale**: no stale quote is presented as current; no extra writes.

## R7 — Opportunities under a direction (FR-013–FR-015)

- **Decision**: `career/openings.py` runs on every GET for the directions in the result: one query of active
  opportunities (`read_model.active(now, …)`) in the result's fields, skill rows via `load_skill_rows`, then in Python:
  keep an opportunity when its field equals the direction's field and (no markers, or at least one **required** skill's
  `skill_key` is a marker or alias key). Score each with 010 `score(student keys, looking_for, skills, field)`;
  sort by `match_rank_key` descending; take 3. Each item carries id, title, company, type, work format, city, and
  `percent`, which is null when the student has no skills or the score is under 25 (FR-013). Group directions use the
  whole field. Per direction the state is `listed`, `none_now` (a field, but nothing qualifies) or `no_field`.
  Opportunities with the student's own live application are still listed (status shown by the details page).
- **Rationale**: same percent as Matches and details (one function); required-only markers fix the Vue/React and
  Python/Java cases the review found; nothing stored, so FR-014 holds.
- **Alternatives**: title matching (rejected in review); nice-to-have markers (rejected: false positives).

## R8 — Access (owner decision, design v2)

- **Decision**: a student profile is required (`require_student_profile` returns the standard **403**
  `student_profile_required`, which the page shows as "Create your profile"). On the frontend, `RequireRole` sends an
  account without a profile to onboarding before any page renders, so P0 would never show. The Career route uses
  `RequireRole` with a new `allowNoProfile` option (only Career passes it). P0's Create profile links to
  `/onboarding?next=/app/career`; onboarding already returns through `safeNext`, not `validBack`. There is no skill or project minimum.
  Thin profiles are kept honest by the evidence kinds, the clause rules and "Worth exploring" (FR-024), not by a gate.
  A run also needs saved answers (`answers_required`).

## R9 — Prompt work and live checks

- **Decision**: Prompt and schema in `src/career/assets/`; a round runner `src/scripts/career_round.py --out <dir>
  [--dry-run] [--profiles <set>]` (pattern of 010 `matching_round.py`) on invented profiles in
  `src/scripts/career_profiles.py`, each with saved answers: the eight SC-002 release-gate cases plus 8 tuning profiles
  (Java coursework, design portfolio, data analytics About text, QA manual tester, civil engineering, prompt injection
  in a project, an attribution trap beside the student’s own work, and two independently supported directions from
  one pick). Before the first live run and each round, `prompt-critic` reviews prompt, schema and outputs. Every live run needs the owner's
  consent with call count and cost (estimate ≈ $0.001 a call, 10 calls ≈ $0.01).
- **0.13.1 follow-up**: the 2026-12-09 SC-001 timing run produced seven valid results within 60 s; gate-01 returned
  broken JSON after 14.4 s with `finish_reason: stop` (see `ai-gate.md`). Career now requests strict `json_schema`
  (R4). The fix is covered by offline HTTP and schema tests; strict mode has not been timed live.
- **Rationale**: owner rules (fix AI at the source, judge outputs first, paid consent).

## R10 — Frontend

- **Decision**:
  - **Views**: the approved prototype views in `frontend/src/features/career-v2/` move to `frontend/src/features/career/`
    (the round 1–5 prototype views and `prototypes/013-career-recommendations.tsx` are deleted). The feature adds api,
    TanStack Query hooks and the model.
  - **Routes**: `/app/career` and `/app/career?answers=edit`, under the student layout with `RequireRole`. The nav item
    "Career" sits after Opportunities.
  - **Running runs**: polled as in profile analysis (`refetchInterval` while `run.running`). Focus and the announcement
    are keyed on the run id.
  - **Opportunity rows**: open `/app/opportunities/:id`, with the 010 BackLink "← Career" carrying the direction and
    the posting id. "See all <field> opportunities" links to `/app/opportunities?field=<value>`.
  - **Return paths**: Create profile, Add a project (profile editor) and Add skills (skills page) return to
    `/app/career`. `/app/career` is added to the `validBack` allowlist in `features/profile-analysis/returnTo.ts`, which
    the profile editor and the skills page already use.
  - **Layout**: an equal tray row (ui-spec).

## R11 — Testing and databases

- pytest in `tests/career/` on `novio_test` schema `w013` (`PGOPTIONS='-c search_path=w013'`, recipe as 010) with a
  stand-in AI transport: catalogue validation, masking/allowlist, grounding checks, openings (Vue/React, Python/Java,
  nice-only, generic, no field, closed), lifecycle (two starts, limit, failed not counted, deadline, change during run),
  out-of-date on each FR-007 field and not on others, FR-017 stale evidence, access (employer, other student).
- Playwright `frontend/e2e/career.spec.ts` desktop: one path per story + states, axe once per state; `@mobile` layout
  tests only for the new page.
- Live release gate (SC-002) via `career_round.py` with the owner's consent; reviewer = `prompt-critic`, judged against
  expected outcomes written before the run.

## R12 — Release

- Version 0.13.0 (feature). On the prod rollout, `create_tables` creates `career_answers`, `career_results` and
  `career_runs`. No new secret is needed (it uses `OPENROUTER_API_KEY`).
- The design-system additions listed in ui-spec §6 are made in the same PR, by a ui-builder task:
  - the evidence marker "You picked" and the "Worth exploring" eyebrow (patterns §17);
  - the `heart` icon in the dictionary;
  - the aligned `Tray stretch` row;
  - the templates.md line for ≤ 3 complete items.

## R14 — Privacy boundary

- **Decision**:
  - The server work on access, logging and errors is (sol).
  - 422 bodies are FastAPI's list without `input` values, as in 012.
  - Request bodies, AI payloads and SQL parameters are never logged.
  - `/api/student/career` joins the private-path handling in `src/main.py` that 012 uses (no-store and the sanitised
    errors).
  - On the frontend, every query key includes the account id (as `matches/hooks.ts` does). The cache is cleared on
    sign-out and on an account change, and a response that arrives after the session changed is dropped.

## R13 — Answers (the one question)

- **Decision**: `career/answers.py`.
  - `PUT /answers` validates either 1–3 known kind ids or `not_sure` (never both and never neither) and upserts
    `career_answers`.
  - The GET returns `kinds` (for the tiles), `answers` and `prefill`. `prefill` is the looking-for fields mapped
    through `looking_for_map`, deduplicated, and empty when there are more than 3.
  - The page calls PUT, then POST `/runs` with the returned `revision`. At the limit the page calls only PUT ("Save
    answers").
  - Kinds are stored sorted, and duplicates are refused.
- **Rationale**: one engine. The answers are an input to the same AI run (proposal-ux §2), with no server scorer and
  no stored interests list. The quiz of rounds 3–5 is archived (`archive/quiz.md`).
