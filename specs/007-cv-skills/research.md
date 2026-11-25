# Research: CV Skills

## R1. AI service
- **Decision**: `POST https://api.scaledown.xyz/v1/chat/completions` with `x-api-key`, model `extract`, the PDF as base64 in
  `document`, `document_mime_type: application/pdf`, a constant placeholder user message, and a flat `response_format` JSON
  schema with four string fields: `technology`, `tool`, `method`, `soft_skill`. The student never sees the four types.
- **Rationale**: Owner's choice. Four fields found 39 of 40 skills where one found 36, and documented limits apply per field.
- **Observed**: no `ocr_text`, `start` = `end` = 0, `context` is the placeholder; 422 for a wrong password; about 2,000 tokens
  for one page, 17,000 for ten. The host is a constant; redirects are not followed.
- **Alternatives**: OpenRouter (paid balance for files); own dictionary; cleaned text (owner chose the file).

## R2. Key and availability
- **Decision**: Optional `SCALEDOWN_API_KEY` (secret setting). Without it analysis is reported unavailable and everything else
  works. Tests force it empty and replace the client, so no test reaches the network. `httpx` becomes a runtime dependency.
- **Rationale**: FR-020, edge case "not configured"; the key is never sent to the browser or logged.

## R3. Check before sending
- **Decision**: A short-lived child process opens the PDF with `pypdfium2` and returns the page count or the reason it cannot be
  opened. Limits: 10 s, then killed; at most two at a time; no rendering. Refused: password, damaged, over 10 pages.
- **Rationale**: FR-006 and FR-008: such files are not sent, so they cost nothing and do not count. A child process contains a
  crash or a hang of the parser. Same engine as the service reported (PDFium). It runs through `subprocess.run` in a
  thread because the Windows selector event loop has no asyncio subprocesses.
- **Alternatives**: byte search for `/Encrypt` (unreliable); parsing in the API process; no check (5 MB can hold thousands
  of pages).

## R4. Running an analysis
- **Decision**: `POST` validates, inserts a `cv_analyses` row and starts an in-process task; it returns 202. The page polls the
  state every 1.5 s while one runs. Overall limit 55 s. A row unfinished after 75 s counts as failed. Shutdown cancels tasks.
- **Rationale**: Survives a closed page or reload and shows in every tab, without a queue. No database connection is held
  during the check or the call.
- **Alternatives**: one long request (cancelled with the page); a worker queue (new infrastructure).

## R5. Concurrency
- **Decision**: One `student_skill_states` row per profile carries `version`. Every writer locks it first (`FOR UPDATE`): save,
  dismiss, start and finish of an analysis, CV replace and remove. Start inserts the row with `ON CONFLICT DO NOTHING`.
  Save and dismiss name the version they are based on. A partial unique index allows one unfinished analysis per profile.
- **Rationale**: FR-010, FR-011, FR-017. One lock order, so no deadlock; independent of the profile form's version (FR-018).
- Finish compares the CV id under the lock: the id changes on replacement (006 R5). Suggestions are recomputed against the
  profile's current skills. CV replace and remove delete suggestions in their own transaction.

## R6. Limits
- **Decision**: 5 analyses with `sent_at` in the last 24 hours. `sent_at` is set under the lock right before the call, so
  whatever the service answers counts; files refused in R3 do not. Rows older than 24 hours are deleted on the next start.
  Starts are also limited to 20 in 24 hours, to bound the local checks.

## R7. Service errors
| Service | Outcome |
|---|---|
| 422 | `unreadable` |
| 401, 402, 403, 404, missing key | `unavailable` |
| 429, 5xx, timeout, connection, answer over 1 MB or of the wrong shape | `failed` |

Only the outcome is stored; logs hold the analysis id, outcome and duration, never content or the service's body. No
automatic retry: a retry is the student's decision and counts again.

## R8. From entities to suggestions
- **Decision**: NFC; control and invisible characters removed; `clean_name`; empty and over 40 characters dropped; duplicates
  by `skill_key` dropped; names of spoken languages (English, Russian and Kazakh forms) dropped; skills already in the profile
  dropped; a name whose key exists in `skills` takes that form; first 50 in the order received.
- **Open (owner)**: no check against the CV's text: the service returns none (spec, open point 1). Confirmation by the student
  is the safeguard. No confidence threshold: correct answers came with 0.23.

## R9. Profile skills are not shared skills
- **Decision**: `student_skills` stores name and key and does not reference `skills`; matching compares keys later. Nothing from
  students is inserted into `skills`.
- **Rationale**: FR-019: `GET /skills` shows that table to every account.

## R10. PDF only
- **Decision**: Uploads accept `.pdf` with PDF content. `create_tables` deletes `student_cvs` rows with `format = 'docx'`, prints
  the count, then adds `ck_student_cvs_pdf`; both are idempotent. The enum type keeps its `docx` label: PostgreSQL cannot drop it.
- **Order**: stop the old server, upgrade the database, start the new one. Deletion cannot be undone: back up first.
