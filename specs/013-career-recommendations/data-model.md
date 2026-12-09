# Data model: Career Recommendations (013)

This feature adds three new tables, created by `create_tables` (`Base.metadata.create_all`, with the models imported in
`src/models.py`). Existing tables do not change.

## career_answers — the one question (FR-021)

| Column | Type | Rules |
|---|---|---|
| profile_id | int PK, FK student_profiles.id ON DELETE CASCADE | one row per student |
| kinds | text[] NOT NULL | catalogue kind ids, stored sorted, no duplicates. The application refuses unknown or repeated ids (`malformed`) |
| not_sure | bool NOT NULL | |
| saved_at | timestamptz NOT NULL | |
| revision | int NOT NULL DEFAULT 1 | incremented by every PUT. POST must send the revision it saw (`answers_changed`) |

- CHECK `(not_sure AND cardinality(kinds) = 0) OR (NOT not_sure AND cardinality(kinds) BETWEEN 1 AND 3)`.

## career_results — one saved result per student

| Column | Type | Rules |
|---|---|---|
| profile_id | int PK, FK student_profiles.id ON DELETE CASCADE | one per student; deleted with the profile or account (FR-019) |
| made_at | timestamptz NOT NULL | when the run finished |
| catalogue_version | smallint NOT NULL | the catalogue version the result was made with |
| profile_fp | char(64) NOT NULL | sha256 of the unmasked FR-007 field values sent, plus the catalogue version (research R3) |
| not_sure | bool NOT NULL | the `not_sure` of the answers this run used; picks the empty-state title, so saving new answers never retitles an old result |
| answers_fp | char(64) NOT NULL | sha256 of the answers sent |
| directions | jsonb NOT NULL | 0–3 items, CHECK `jsonb_array_length(directions) <= 3`; the application validates the items |

A `directions[]` item:

```json
{
  "id": "ui-ux-designer",
  "evidence": [
    {"id": "e1", "source": "answers", "kind_id": "design", "quote": "Design screens and visuals", "kind": "picked"},
    {"id": "e2", "source": "project", "record_hash": "9f2c…", "label": "Campus events app", "field": "description",
     "quote": "designed the screens in Figma", "kind": "done"},
    {"id": "e3", "source": "skill", "record_hash": "4b1e…", "label": "Skill", "field": "name", "quote": "Figma",
     "kind": "related"}
  ],
  "why_clauses": [
    {"text": "You picked designing screens", "claim": "picked", "support": ["e1"]},
    {"text": "and you designed the screens of your campus events app in Figma.", "claim": "did", "support": ["e2"]}
  ]
}
```

- `source` is one of project, studies, skill, about or answers.
- `record_hash` is present for project, studies, skill and about. It is the sha256 of the unmasked content of the
  quoted record (a project's title and description; the studies fields; the skill name; the About text). Project ids
  are not stable, because a profile save recreates the project rows, so evidence is anchored to content.
- `kind_id` is present only for `answers`. `label` is the project title, or a fixed label for the other sources.
- `quote` is NOT NULL and non-empty.
- `field` is title or description (project), major or university (studies), about (about), or name (skill).
- `kind` is picked, done or related. `done` is allowed only from project or about.
- `claim` is did, picked, studies or role. `support` holds evidence ids, and is empty only for `role`.
- An empty `directions` array is a valid result ("Your profile doesn't point anywhere yet").
- Raw AI answers are never stored (FR-019).

## career_runs — run records (the limit, one run at a time)

| Column | Type | Rules |
|---|---|---|
| id | uuid PK | |
| profile_id | int NOT NULL, FK student_profiles.id ON DELETE CASCADE, indexed | |
| started_at | timestamptz NOT NULL | |
| deadline_at | timestamptz NOT NULL | started_at + 120 s (FR-006) |
| sent_at | timestamptz null | set when the request is claimed for sending |
| finished_at | timestamptz null | |
| outcome | enum `career_run_outcome` null: done · unavailable · failed | CHECK `(finished_at IS NULL) = (outcome IS NULL)` |

- The partial unique index `ux_career_runs_running (profile_id) WHERE finished_at IS NULL` allows at most one run in
  progress (FR-004).
- The limit (FR-005) counts runs where `(outcome = 'done' OR (finished_at IS NULL AND deadline_at > now)) AND
  started_at > now - 24h`. At 5 or more, the server refuses with `resets_at` = the oldest counted `started_at + 24h`.
  Rows older than 24 h are deleted on the next start.
- A run past its deadline is projected as failed on reads (the GET never writes). It is retired physically
  (`outcome = 'failed'`, `finished_at = deadline_at`) under the profile lock by the next PUT or POST. A worker that
  finishes after the deadline, or after its run was retired, stores nothing.
- `unavailable` means the provider refused (401–404).

## State transitions (run)

```
start ──► running (sent_at null) ──claim──► running (sent_at set) ──finish──► done | failed | unavailable
   └── deadline passed without finish ──(next read or start)──► failed
```

## Derived on every read (not stored)

- `stale` is a subset of {answers, profile}: `answers` when the current answers fingerprint ≠ `answers_fp`, and
  `profile` when the current profile fingerprint (including the catalogue version) ≠ `profile_fp`. `stale` is
  non-empty exactly when the result is out of date (FR-016).
- On every read, current or not, the evidence shown is:
  - the stored items whose `record_hash` matches a current record of the same source, and whose quote and label are
    still found in that record masked with the **current** private values (a newly saved phone can mask part of an old
    quote);
  - picked items whose kind is still saved.

  Only clauses whose support is all shown are kept, and directions no longer in the catalogue are not shown (FR-017).
- `worth_exploring` is true when no shown item is done.
- The openings of each direction are worked out from current opportunities (research R7).
- `prefill` is the looking-for fields mapped to kinds (research R13).

## Catalogue (a code asset, not a table)

`src/career/assets/catalogue.json` holds:
- `version`;
- `generic_skills[]`;
- `directions[]`: `id`, `name`, `family`, `summary`, `field`, `markers[]`, `group`, `is_group`, `catch_all`,
  `junior_skills[]`;
- `kinds[]`: `id`, `label`, `description`, `icon`, `directions[]`;
- `looking_for_map`.

The content is in [catalogue.md](./catalogue.md).
