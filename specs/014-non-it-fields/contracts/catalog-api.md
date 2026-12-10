# Contract: GET /api/catalog (014 change)

Public, cacheable. Only `fields` changes; every other list is as before.

```text
GET /api/catalog → 200
{
  "fields": [{
    "value": VacancyField,             # accepted values only (no retired `data`)
    "label": str,                      # unique across fields
    "description": str,                # one line for a student who does not know the role yet
    "group": "it" | "non_it" | "other"
  }],                                  # display order: all "it", then all "non_it", then Other (exactly one, last)
  "types": [...], "cities": [...], "formats": [...], "industries": [...], "company_sizes": [...],
  "degrees": [...], "language_levels": [...], "currencies": [...]
}
```

- 25 fields: 11 `it`, 13 `non_it`, 1 `other` (values, labels and descriptions in [data-model.md](../data-model.md) §1).
- Write endpoints that take a field accept every listed value, unchanged otherwise: vacancy create/edit
  `field`; student profile create and the Looking for section `looking_for_fields`, max 3; opportunities list
  `GET /api/student/opportunities?field=` (repeatable). Unchanged: the browser drops unknown values before the request;
  the API answers 422 to an unknown value.
- Read endpoints return the stored value as today; clients take the label from this list.
