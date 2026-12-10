# Contract: GET /api/student/career (014 change)

Only the `openings` object of each direction changes (013 [career-api.md](../../013-career-recommendations/contracts/career-api.md)).

```text
"openings": {
  "state": "listed" | "none_now",      # `no_field` removed: every direction has a field (FR-008)
  "field": {"value": VacancyField, "label": str, "group": "it" | "non_it" | "other"},   # never null
  "shared": bool,                      # true when the direction's openings are filtered by its markers (it has
                                       # markers), i.e. it lists only part of its field. Not "the field has several
                                       # directions": qa-manual shares `qa` but has no markers → false.
  "all_link": bool,                    # false only for the Other field
  "items": [...]                       # unchanged: 0–3, by percent desc, ties newest
}
```

- A direction with markers lists open opportunities in its field with a marker among their **required** skills; a
  direction without markers lists any open opportunity in its field (013 rule, unchanged).
- Link wording in the UI: a direction with an any-stack `group` → "any stack" (as in 013); else `shared` and
  `field.group == "non_it"` → "All {Field} opportunities, any specialty"; else "See all {Field} opportunities".
- `stale` is unchanged. The catalogue version stays 2, so results saved before 014 are not marked `profile` stale by
  this release (FR-011).
- PUT answers and POST run requests are unchanged; the `State` they return carries the same new `openings`. The AI request is byte-identical for the same profile and answers.
