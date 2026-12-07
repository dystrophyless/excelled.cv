# Research: Opportunity Matching

## R1. Score is computed, not stored

- **Decision**: `score.py` computes the score on every request from the student's saved skill keys, their
  `looking_for_fields` and the opportunity's Required / Nice to have skill keys and field (FR-004). Nothing is stored.
- **Rationale**: inputs are small (≤ 30 student skills, a handful per vacancy) and already loaded for the list; computing
  keeps the score current after any edit and identical on every screen (FR-006) without invalidation.
- **Alternatives**: a stored score table refreshed on edits (stale windows, invalidation on four kinds of change); SQL
  scoring (harder to test and to reuse in 011).

## R2. Formula details

- Required part = 70 × (shared Required / all Required); Nice part = 20 × (shared Nice / all Nice); field part = 10 if the
  vacancy's field is in the student's `looking_for_fields`.
- Only Required present → it gets 90; only Nice present → it gets 90; neither → no score (`not_enough_data`, FR-007).
- Rounded half up to an integer; the response also lists `have` and `lack` skill names per kind for the details (FR-008).
- Keys: `src/skills/normalize.skill_key`, already used by both vacancy and student skills (FR-005).

## R3. Matches query

- **Decision**: load all active opportunities that share at least one skill key with the student (one SQL query with an
  `EXISTS` on `vacancy_skills` joined to the student's keys), score them in Python, drop those < 25 and those with no
  skills, order by percent desc, `published_at desc`, `id desc`, keep the first 10 (FR-009). No paging, no filters.
- **Rationale**: an opportunity with no shared skill can reach at most 10 (field only) < 25, so the pre-filter loses
  nothing; the active set is small. The AI never changes the order or the membership (owner's decision).
- **Alternatives**: scoring every active vacancy (needless work); a materialized view (complex, no gain at this scale).

## R4. AI client

- **Decision**: POST chat completions using the single route file: `deepseek/deepseek-v4.1-flash-1017`, provider order and only `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`; no fallbacks, require parameters, ZDR, deny data collection, max price $0.10 prompt / $0.40 completion per million tokens, and reasoning effort `low`. The price ceiling drops a provider, not the request. The 120 s call cap and `OPENROUTER_API_KEY` remain; an empty key disables AI.
- **Format and rationale**: established in 008, live-verified 2026-12-05. Use `json_object` and append the full schema to the system prompt; validate locally. Strict `json_schema` failed provider compilation for schema constructs or produced garbage; without reasoning the output had invalid structure and invented facts. Sail Research is overloaded / down and removed. No content filters beyond the existing structural and grounding checks.
- **Latency decision**: On 2026-12-05 the owner chose low reasoning for 010 to keep SC-006 at 60 s. The 008 finding that reasoning off broke structure is why it is low, not off. T025/T026 measure latency; if low breaks structure or grounding the owner decides again.
- **Wire-format checkpoint**: one live call with invented data; the `json_object` answer must parse and validate against the schema. Record the answering provider, tokens and cost; stop and ask the owner if it fails.

## R5. One call writes the sentences for a batch

- **Decision (2026-12-06)**: one call covers up to 10 current matches for one student. Send only scrubbed About,
  project and education records and each opportunity's full scrubbed description (up to 5 000 characters before scrubbing).
  Records have a `kind` and a stable, request-local `source_id`; neither preferences, standalone skill or language
  records, `overlap`, opportunity titles nor scores are needed to find a task bridge. Project titles are part of the student's
  evidence; the opportunity's display title is not sent.
  The answer has exactly one `{id, bridge}` item per supplied id. `bridge` is `null` when there is no real task
  connection; this is expected for many pairs. Otherwise choose `{evidence: {student, opportunity}, reason}` with two
  supports first, then one sentence (≤ 200 chars) stating only what those supports establish. A structured support
  is `{source_id, field}`; a free-text support adds a verbatim `quote` from that field.
- **Rationale**: batching avoids up to 10 separate calls per student; a run only includes pairs needing work (R7).
  Scores and R9 already surface skill overlap, and repeating a preference does not explain a connection to the work.
  Sending less data also narrows exposure. Skill names used by the scrubber stay local (R10).
- **Alternatives**: one call per pair (cost); sending skill and preference records or overlap as context (redundant,
  invites repetition); restricting explanations to the top few pairs (misses supported connections further down).

## R6. Grounding check (FR-013)

- **Decision**: a mechanical check (`grounding.py`) gates every non-null bridge. The reason must be one non-empty
  sentence of at most 200 characters without line breaks; a stop is `.`, `!` or `?` at the end or followed by whitespace
  and a capital (internal dots in `Node.js` or `e.g.` do not by themselves split a sentence). The supports must cite
  allowed fields in About, project or education ↔ that exact opportunity's description. Free-text quotes must be
  non-empty spans, compared case-insensitively after collapsing whitespace; structured values take only an address.
  Name the About and opportunity description values `about` and `description` throughout rather than using an
  ambiguous `text` key. The prompt requires the exact cited key.
- **Outcomes per requested id**: grounded bridge → `ready`; explicit `bridge: null` → `none` (successful terminal
  result, no failure attempt, retry or pending for current markers); rejected bridge → `unavailable` (no retry for
  current markers); missing → `failed` (counts an attempt). The prompt requires one item per id; for malformed id
  coverage, the first item for a known id is judged and unknown ids are ignored, so good pairs can still be stored.
- **Limit**: resolving the two citations does not prove the sentence is semantically faithful or that the model did
  not miss a connection. SC-007 requires hand review of the live set. Fix bad patterns at the source (prompt and
  schema), not with server word filters. The gate checks evidence addresses, not the words in the reason.

## R7. Lazy runs and the worker

- **Decision**: only reading Matches admits runs (details and catalogue never do; nothing runs after a profile save —
  owner). The read computes the current matches (≤ 10) and the pairs needing a sentence (data-model). If any and the
  admission rules allow, it **claims** them in one transaction, following 007's `AnalysisService` guard / claim / finish
  pattern: a `match_runs` row (unique partial index on unfinished per profile, `deadline_at = now + 150 s`, the claimed
  `pairs` with their three markers) and, per pair, an upserted `match_reasons` row with `status = running`, `run_id`, the
  markers and `reason = null`; a claim whose markers differ from the row's previous markers resets `attempts` to 0.
- **Building the payload**: the task reads the student facts and the claimed opportunities in one repeatable-read
  transaction and compares their current markers with the claimed ones; a pair whose markers changed or whose
  opportunity is no longer visible is not sent and is released (`failed`, attempts unchanged, `retry_at = now`). In the
  same transaction it guards the send (as 007's `AnalysisService` does): its run is still unfinished, it still holds
  the claims it will send, and at least 10 s remain before `deadline_at`; otherwise it sends nothing and stops (the sweep
  finishes the run). With no pair left it finishes the run as `written` with no call. The AI call's timeout is
  min(120 s, time left before `deadline_at` − 5 s). Then it releases the connection, calls the AI and **finishes** in one transaction: only if its run is still unfinished and
  before `deadline_at`, it writes each pair whose row still has its `run_id` and its markers, releases claimed pairs whose
  markers changed meanwhile (same release), sets the run's outcome and clears `run_id`. A late task whose run was swept
  writes nothing.
- **Retries**: a failed or timed-out run (including the sweep of runs past `deadline_at`, e.g. after a restart) sets its
  still-claimed pairs to `failed`, `attempts + 1`, `retry_at = now + 2^attempts minutes`, clears `run_id` — in the same
  transaction that finishes the run, so attempts are counted once. After 3 attempts a pair is `unavailable` until a
  marker changes (FR-017). A pair becomes eligible again on the first Matches read after `retry_at`; a retry outside the
  client's 3-minute re-read window happens on a later visit.
- **Bounds (FR-018)**: one run per student at a time; at most 10 pairs per run; at most 12 runs per student per 24 h;
  capacity 4 per process (a read that finds no slot admits nothing; the next re-read tries again).
- **Rows**: `match_runs` rows are never deleted on their own; they go only with the profile (ON DELETE CASCADE), together
  with its `match_reasons`.
- **Rationale**: only students who open Matches cost AI calls; no change hooks in profile, skills or vacancy code; runs
  and late answers cannot overwrite newer results, and changed data is never sent.
- **Alternatives**: hooks on every save (touches 003/007/002 code, writes for students who never look); a cron
  rewriting everyone (cost).

## R8. Sentences arriving in the client (FR-011b)

- **Decision**: per the contract's client rule: on entry wait for a fresh network answer (`refetchOnMount: "always"`,
  the snapshot taken only from a response fetched after mount, not the warm cache, which otherwise lives 30 s); freeze its
  rows and order; while `sentences_pending`, re-read every 10 s for at most 3 minutes and swap in an AI sentence only for a
  row with the same id and `rev` that still shows a skill sentence. Snapshot keyed by the account; dropped on sign-out or
  account switch. If the selected id from the address is no longer in the set, select and focus the first row. No "New
  matches ready" button (owner, after the spec review).
- **Rationale**: no websockets and no per-item pending states (nothing about AI in the interface); rows never move under
  the reader; a sentence never explains data the row does not show.
- **Alternatives**: a held newer set behind a button (owner found it unclear); polling that replaces the list (things move
  while reading).

## R9. Skill sentence

- **Decision**: built on the server from the split (`skill_sentence.py`), used whenever `match.reason` is null, including a
  successful `none` result. Preferences and skill-only overlaps do not get AI sentences. Have
  lists Required then Nice skills on the profile; lack lists missing Required, or missing Nice for a Nice-only role.
  When all Required skills are present, show "All required skills are on your profile: <required.have>." and ignore Nice;
  for a Nice-only role with all Nice present, show "All nice-to-have skills are on your profile: <nice.have>." Otherwise,
  with both have and lack, show "<have> is|are on your profile; <lack> is|are not." With no have, show "None of this
  role's skills are on your profile yet." Format names as "A", "A and B", or "A, B and C"; for more than three show
  the first three followed by "and N more". Apply the cap separately to each list, use "is" for exactly one name and
  "are" otherwise, and preserve displayed names.
- **Rationale**: every client shows the same text.

## R10. Privacy

- Only student education (degree, university, major, study year, graduated), About and project title/description,
  plus opportunity descriptions, are sent. Skill names are used only locally to help the scrubber preserve dotted
  technology names when scanning prose. Phones, messengers, URLs, email and the CV are never read by `facts.py`;
  `full_name` is read only to build the mask below and is never serialized.
- Every student and opportunity text value (including labels) passes `scrub.py` before
  any truncation: emails, phone numbers (7+ digits with separators), URLs and bare domains, @handles and every token
  of the student's `full_name` (case- and diacritic-insensitive) become `[removed]`.
  A test puts an invented name, phone, email, Telegram handle and GitHub link into several student fields (About, a
  project, the university, a skill name) and the student's name and phone into an opportunity description, and asserts
  none reach the request body; a unique marker string placed only in the student's stored CV must not appear
  either.
- Logs record run id, counts, status and duration, never the request or answer text.
