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

- A formatting defect that does not block: one raw answer repeated a JSON key (`source_id`, `kind_id`) with the same value.

## SC-001 timing (2026-12-09)

**7/8** produced valid results within 60 s in the pre-fix `json_object` run. Successful runs took **2.2–30.9 s**:

| Case | Time (s) |
|---|---:|
| gate-07 | 2.2 |
| gate-04 | 7.8 |
| gate-08 | 16.5 |
| gate-03 | 21.6 |
| gate-06 | 22.3 |
| gate-02 | 24.5 |
| gate-05 | 30.9 |

The one miss, gate-01, returned broken JSON after 14.4 s despite `finish_reason: stop`. That failure prompted the
0.13.1 change to strict `json_schema`; these timings do not measure strict mode.

## SC-001 timing after strict schema (2026-12-10)

**8/8** gate profiles finished within 60 s and matched their pre-written expected directions, evidence and openings.
Two runs took **44–48 s**, close to the limit.

| Case | Time (s) |
|---|---:|
| gate-01 | 2.5 |
| gate-02 | 8.1 |
| gate-03 | 8.4 |
| gate-04 | 11.5 |
| gate-05 | 16.4 |
| gate-06 | 23.3 |
| gate-07 | 44.3 |
| gate-08 | 47.9 |
