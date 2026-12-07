# Research: CV Skills

## R1. AI service
- **Decision**: `POST https://api.scaledown.ai/v1/chat/completions`, shared with profile analysis, with `x-api-key`,
  model `extract`, the PDF as base64 in `document`, `document_mime_type: application/pdf`, a constant user message with
  extraction instructions (R12), and a flat `response_format` JSON schema with four string fields: `technology`, `tool`,
  `method`, `soft_skill`, each with a plain-English description. The student never sees the four types.
- **Transport**: `httpx.AsyncClient(verify=True, follow_redirects=False, trust_env=False)`: TLS verified, no redirects, no proxy
  from the environment. Tests inject `httpx.MockTransport`; the destination never changes in tests.
- **Rationale**: owner's choice. Four fields found 39 of 40 skills where one found 36.
- **Observed on 2026-11-25** (10 invented PDFs): 200 with `choices[0].message.content` = a JSON string
  `{"entities": [{"text", "type", "confidence", "start", "end", "context"}], "structured_result", "ocr_text", "input_tokens"}`;
  one entity per name, in reading order; `start` = `end` = 0, `context` is the placeholder, `ocr_text` empty; a blank page gave
  `entities: []`; a scan was read; a wrong password gave 422 `{"detail": "could not open PDF: ... Incorrect password ..."}`.
  A sanitized copy of these shapes is the test fixture (`tests/student_skills/fixtures/`).
- **2026-12-02 host update**: ScaleDown’s documentation names the `.ai` host as the default. A check with an invented CV
  returned the same extraction result in 8.7 s on the current host versus 90.2 s on the previous host, beyond the app’s
  then-60 s deadline (raised to 180 s on 2026-12-04: ScaleDown latency). Both clients now use the shared constant in `src/scaledown_http.py`; the API key and request shape did not change.
- **Alternatives**: OpenRouter (paid balance for files); own dictionary; cleaned text (owner chose the file).

## R2. Key and availability
- **Decision**: optional `SCALEDOWN_API_KEY` (secret setting); the endpoint is not configurable. Without the key the state says
  `available: false`, POST gives 503, everything else works. Tests force it empty and inject the transport, so no test reaches
  the network. `httpx` becomes a runtime dependency.
- The key appears only in the request header: never in the browser, the repository, logs or error texts. The engine is created
  with `hide_parameters=True` so SQL errors never print bound values (file bytes, names).

## R3. Check before sending
- **Decision**: a child process opens the PDF with `pypdfium2` and returns the page count or why it cannot be opened. Limits: 10 s
  wall clock, then killed; at most two at a time (a process-wide semaphore); no rendering; a minimal environment (`PATH`,
  `SYSTEMROOT`, `TEMP` only; no database URL, keys or secrets); on Linux also `RLIMIT_AS` 512 MB and `RLIMIT_CPU` 10 s through
  `preexec_fn` (on Windows development only the wall clock applies). Results: pages 1..10 → send; over 10 → `too_long`;
  password → `protected`; cannot be opened → `unreadable`. A PDF without a text layer (a scan) is not refused.
- **Rationale**: FR-006, FR-008: such files are not sent, cost nothing and do not count. `subprocess.run` in a thread because
  the Windows selector event loop has no asyncio subprocesses.
- **Alternatives**: byte search for `/Encrypt` (unreliable); parsing in the API process; no check.

## R4. Running an analysis
- **Decision**: `POST` validates, inserts a `cv_analyses` row with `deadline_at = started_at + 180 s` (raised from 60 s on 2026-12-04: ScaleDown latency), commits, and only then
  schedules an in-process task; it returns 202. The task owns its own database session. Phases:
  1. **Check** (R3) on the CV bytes read for the analysed `cv_id`, outside any transaction.
  2. **Dispatch claim** — one short transaction with the common locks (R5): the job is still unfinished, `deadline_at` has not
     passed, the profile exists and `cv_id` is the current CV → set `sent_at = now`, commit. Otherwise finish without sending
     (`cv_changed`, or `failed` when the deadline passed). After the claim the request may be in flight and cannot be recalled.
  3. **Call** with a timeout of `deadline_at − now − 3 s`.
  4. **Finish** — one transaction with the common locks: `UPDATE cv_analyses SET finished_at, outcome WHERE id = :job AND
     finished_at IS NULL AND deadline_at > now`; zero rows → the result is discarded. If the CV is no longer `cv_id` → outcome
     `cv_changed` and nothing else changes. On `found`, suggestions are recomputed against the current skills (R8) and replace
     the old ones; on `nothing_found` old suggestions are deleted; on any error they stay.
- **Deadline** (FR-009): one limit of 180 s (raised from 60 s on 2026-12-04: ScaleDown latency) from `started_at` covers queueing, check, call and finish. A row unfinished after
  `deadline_at` is terminal `failed`: `GET` reports it so, and the next `POST` (or the next state read that writes) retires it
  under the locks. Nothing else needs a sweeper; a server crash is recovered the same way.
- **Admission**: at most 4 analyses run in the process at once; a fifth `POST` gets 503 `analysis_busy` (not counted, nothing
  stored). The PDF bytes are loaded only inside an admitted task.
- **Shutdown**: tasks are kept in a set on `app.state`; the lifespan cancels and awaits them before the engine is disposed. A
  cancelled task changes nothing; its row is retired by the deadline rule.
- The page polls the state every 1.5 s while an analysis runs.
- **Alternatives**: one long request (cancelled with the page); a worker queue (new infrastructure).

## R5. Concurrency
- **Lock order, everywhere**: (1) the `student_profiles` row `FOR UPDATE`, (2) the `student_skill_states` row `FOR UPDATE`
  (inserted first with `ON CONFLICT DO NOTHING`), (3) then any child rows (`student_cvs`, `student_skills`, suggestions,
  `cv_analyses`). Writers that follow it: save, dismiss, analysis start, dispatch claim and finish, deadline retirement, CV
  upload, replace and remove. Profile deletion locks the profile row first by deleting it, so it cannot deadlock with them.
- **Two versions** on the state row: `skills_version` (bumped by save) and `suggestions_version` (bumped by a finished
  analysis that changes suggestions, by dismiss, and by CV replace or remove). Editing while an analysis runs therefore never
  conflicts with the analysis.
  - `PUT` sends both. A stale `skills_version` → 409 `skills_changed` with the current state. A stale `suggestions_version`
    alone is not an error: the skills are saved, the newer suggestions stay (minus names now saved). Otherwise the
    suggestions are cleared.
  - `DELETE …/suggestions` sends `suggestions_version`; stale → 409 `suggestions_changed` with the current state.
- **Snapshot**: `GET` and every 409 body read the state in one `REPEATABLE READ, READ ONLY` transaction, so skills,
  suggestions, versions and the analysis rows always belong together.
- A partial unique index allows one unfinished analysis per profile; a second start → 409 `analysis_running`.

## R6. Limit
- **Decision**: an analysis counts when its `sent_at` is set and not cleared. `sent_at` is set by the dispatch claim and cleared
  only when the request definitely did not leave (`httpx.ConnectError`, `ConnectTimeout` before any byte was written). Any
  other failure after the claim counts: delivery is unknown.
- At most 5 counted analyses with `sent_at` within the last 24 hours. `resets_at` = the oldest counted `sent_at` in the window
  + 24 h, given only when the limit is reached; `GET` recomputes it every time.
- Finished rows whose `started_at` is older than 24 hours are deleted on the next start (counted ones are then outside the
  window as well, because `sent_at ≥ started_at`).
- No second cap on starts: checks are bounded by R3 and admission by R4.

## R7. Service answers
| Service | Outcome |
|---|---|
| 200 with entities | `found` (after R8 filtering; nothing left → `nothing_found`) |
| 200 with `entities: []` | `nothing_found` |
| 422 whose `detail` starts with `could not open PDF` | `unreadable` (`protected` when it names a password) |
| other 422, 400 | `failed` (integration error, not the student's file) |
| 401, 402, 403, 404, missing key | `unavailable` |
| 429, 5xx, timeout, connection error, answer over 1 MB, wrong shape | `failed` |

The answer is streamed and refused once 1 MB of raw or decoded bytes is reached, before parsing. Only the outcome is stored.
Logs hold the analysis id, outcome, status code and duration; never the key, the file, names or the service's body; exceptions
are logged by type only. No automatic retry: a retry is the student's decision.

## R8. One rule for names (suggestions and the student's own)
- `normalize(name)`: characters of categories Cc, Cf, Cs removed; then NFC; whitespace collapsed; trimmed. Length is counted in Unicode
  code points after that (the browser counts `[...name].length`, not UTF-16 units). Valid: 1 to 40.
- `skill_key(name)` (existing, lower-cased) decides duplicates, for both the list and suggestions.
- Suggestions additionally: spoken languages are dropped (English, Russian, Kazakh, German, French, Chinese, Turkish,
  Spanish, Arabic, Korean, Japanese, Italian, and their Russian and Kazakh forms: «английский», «русский», «казахский»,
  «ағылшын», «орыс», «қазақ», with or without «язык» / «тілі»); names already saved are dropped; a name whose key exists in the
  shared `skills` table takes that spelling; the first 50 in the order received. Candidates are deduplicated by key and capped at 200 before any
  database lookup.
- The server does not compare suggestions to the CV text or apply additional semantic filters (R12). Suggestions start
  unselected. No confidence threshold: correct answers came with 0.23. Nothing in the answer is executed or followed.

## R9. Profile skills are not shared skills
- `student_skills` stores name and key and does not reference `skills`; matching compares keys later. Nothing from students,
  typed or extracted, is inserted into `skills` (FR-019: `GET /skills` shows that table to every account).

## R10. PDF only and the DOCX deletion
- Uploads accept `.pdf` with PDF content. The ORM model carries `Check(format = 'pdf')` (fresh installs get it from
  `create_all`). The enum keeps its `docx` label: PostgreSQL cannot drop it.
- `create_tables` on an existing database: one transaction takes `LOCK TABLE student_cvs IN EXCLUSIVE MODE`, deletes the rows
  with `format = 'docx'`, adds `ck_student_cvs_pdf` if missing; on any error everything rolls back. The number deleted is
  printed only after the commit. A second run deletes 0.
- **Order**: stop the old server; back up and check the backup opens; run `create_tables`; start the new server. The deletion
  cannot be undone.

## R11. Client data
- Query keys are scoped to the account (`["me", userId, "skills"]`, same for CV). CV upload, replace and remove invalidate the
  skills query; save, dismiss and start update it from the response. The student profile and CV keys are account-scoped the same way. State
  carries `account_id`; a state for another account is dropped and the account refetched; writes send the expected
  `account_id` and the server refuses a mismatch (`account_changed`). Responses to an older request are ignored. Sign-in,
  sign-out and any change of the signed-in account clear all private queries.
- A start that fails without a server answer (network error, 5xx) refetches the state instead of showing an outcome. When
  the daily limit is reached, the state is refetched once at `resets_at`.
- 401 on load, poll or a mutation shows the approved "Your session ended" state on S2 without leaving the page, without cached
  data, and without the leave prompt; S1 follows the existing 401 rule.
- Draft rule: once the student edits, the draft keeps its own `skills_version`; polling still updates the CV panel (running,
  outcome, new suggestions) but never the saved list or the draft's version. On 409 `skills_changed` the page shows the current
  state and the "changed in another tab" notice; the draft and picks are dropped (as approved). On an ordinary save failure the
  draft stays for a retry.
- Panel priority: running → suggestions → the last outcome for the current CV → ready. Foot priority: not available → limit
  reached (reset time) → Replace CV after `protected`, `unreadable`, `too_long` → notice + Find skills. A failed analysis while
  older suggestions wait keeps them and shows the toast "Couldn't find skills. Your earlier suggestions are still here."

## R12. Steer CV skill extraction at the provider (2026-12-01)
- **Report**: The owner saw contact/profile platforms, an unlisted library, and CV results presented as skills. Some of those
  suggestions did not appear in the PDF text. The owner's CV was not used for development or testing.
- **Decision**: Keep `extract` and the PDF upload, including provider OCR for scans. Ask for named skills the candidate lists
  or uses. Put the rules in each of the four existing schema descriptions and in the existing user message: copy the name
  as written, do not infer related skills or paraphrase results, and distinguish a profile link from use of a tool (for
  example, a GitHub link versus GitHub Actions as a named tool). The server keeps R8 unchanged; it does not add a platform
  blocklist, a phrase heuristic, or local text matching.
- **Evidence and limit**: R1 verifies the request shape with a user message and schema descriptions. The public ScaleDown
  documentation index points to prompt compression, and its linked OpenAPI file returned 404; it did not document another
  `extract` instruction field or establish whether user-message text affects entity extraction. The mock test verifies the
  outbound request, not the model's behavior. A live comparison on the same invented PDF is needed to establish the effect.
- **Alternative if extraction still over-suggests**: Read a bounded text layer in the existing PDFium worker and send it as
  data to `toolcall`, with explicit system instructions and a forced skill-submission tool as in profile analysis. Route
  image-only or unusable text layers to PDF `extract` for OCR, without sending both requests for a single run. This provides
  an explicit instruction channel for text PDFs but changes the transmitted representation (CV text instead of the PDF), adds
  a second provider contract, and depends on PDFium's text coverage and reading order; partial or badly ordered text can
  hide real skills. It also needs worker output and request size limits and the same no-logging/no-storage guarantees.
  Keep it as a follow-up only if a live comparison shows the simpler change is insufficient.

## R13. Redact the CV before upload (2026-12-07)
- **Report**: "Find skills" sent the whole PDF, with the name, email, phone and contact links, to ScaleDown (US), which also
  returned contact platforms as skills despite the R12 prompt rule.
- **Decision**: Fix at the input. In the isolated PDF worker (new `redact` mode, same process isolation as the page check; 1 GiB
  address space, 30 s CPU, 40 s wall) every page is read with PDFium and masked as one box per match: contact patterns from
  `profile_analysis/inputs.py` (emails, URLs, bare domains, phones, @handles; a bare `*.js` token is a technology), the
  profile's stored email, phone, handles and link URLs as literals, and the student's full name and capitalized name parts.
  Name matching also runs on a whitespace-free copy of the page text (letter-spaced names) and lets parts of five or more
  letters take up to three letters after the stem (plural, case endings). Link annotations to contact or profile URLs
  (host table plus profile path shape; repository, project, app and store links excluded) are blacked out; platform labels
  are masked only on a line that holds a contact. Pages are rendered at about 200 dpi without annotation appearances or
  forms and rebuilt as an image-only PDF (no text, links or metadata), which is uploaded instead of the original (same
  request shape). Output above 25 MB fails. Worker protocol: stdin is a 4-byte length, a JSON header (patterns, literals,
  page limit) and the PDF; stdout is `R`+PDF or `F`.
- **No text layer** (scan, photo): nothing can be masked, so the content is sent as is, but still as the re-rendered
  image-only copy, so metadata and links do not leave.
- **Fail closed**: any worker failure, limit or timeout ends the run as `failed` and nothing is sent. The attempt counts
  against the 24 h allowance (it held a worker slot), so a file that keeps failing cannot be retried without limit.
- **Limit**: text drawn inside an image (a scan, or a contact inside a picture) cannot be found and is not masked.
- **Grayscale (2026-12-07, 0.9.3)**: pages are rendered as 8-bit grayscale. Ten full-page photos in colour peaked at
  305 MB and produced 25.7 MB (over the cap, so the run failed); in grayscale 147 MB and 8.7 MB. Colour is not needed
  for skill extraction; ScaleDown recall on real CVs was unchanged.
- **Skill types (2026-12-07, 0.9.4)**: ScaleDown caps each entity type at 30 results (`top_n` and `threshold` do not lift it). On a strong CV the single broad `technology` type hit exactly 30 on every call and randomly dropped a whole skills line (Databases or DevOps). The schema now has five types: `technology` (languages, frameworks, libraries) and `infrastructure` (databases, cloud, DevOps platforms), plus `tool`, `method`, `soft_skill`. No type reaches the cap and results are stable run to run.
