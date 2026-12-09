# AI release gate (SC-002): record

**Verdict: PASS (2026-12-09)**, from gate round 2. The `prompt-critic` agent judged it against expected outcomes written
before the run, using both the raw AI answers and the shown results.

| Round | Calls | Result |
|---|---|---|
| tune 1 | 7 | 6/7. An extra pick-only direction came from a tile that was already covered |
| tune 2 | 8 | 8/8 on directions. 3 whys stated details outside their quote |
| tune 3 (01, 02, 04) | 3 | all whys within their quotes |
| gate 1 | 8 | FAIL. gate-03 hit a transport error. Two whys were unsupported: an About interest used as a `studies` clause, and a degree taken from a neighbouring field |
| gate 2 | 8 | **PASS**, 8/8 raw and 8/8 shown. 14 why clauses, 0 unsupported. 0 of 5 `did` clauses lack a `done` item. Evidence is distinct in the raw answers |

Gate 2 used 21,393 input and 21,957 output tokens (20,791 of them reasoning), for $0.006861.

## Prompt changes made between rounds

All changes are at the source (prompt, request shape, rubric), not server filters:
- the attribution-first procedure;
- the catalogue projection with explicit groups and markers;
- the exact full major or skill quote at any length;
- the pick-only fallback only for an uncovered tile, preferring `catch_all`;
- the quote and the why chosen together;
- the why: a claim type and evidence first, then only the details proved by the quoted span.

The server also dedupes identical evidence within a direction.

## Open

- SC-001 timing was not measured: the owner stopped further AI checks after the gate passed. `career_round --timing` exists for a later run.
- A formatting defect that does not block: one raw answer repeated a JSON key (`source_id`, `kind_id`) with the same value.
