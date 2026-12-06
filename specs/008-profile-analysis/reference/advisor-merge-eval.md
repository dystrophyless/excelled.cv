# Merged advisor prompt — live evaluation (2026-12-01)

Saved by the main session from the implementer's report. Invented profiles only. Raw results:
`advisor-merge-raw.jsonl` and the screening script `score_merge.py` in the session scratchpad (not committed).

## Setup
120 live calls: 10 invented profiles (7 SC-002 fixtures, an owner-like full-stack profile, a Russian research profile, a
max-length profile) × 3 repeats × 2 ScaleDown models (`toolcall`, `toolcall-1`, both listed by `/v1/models`) × with and
without the hidden worksheet. Largest request 29,479 bytes (limit 64 KiB).

Schema: two capped step buckets (profile 1–3, skill 0–2, the skill bucket omitted when there are no candidates); skill
enum = demand skills of the selected areas minus confirmed skills; profile steps carry a script enum and a numeric pattern
on `example`; skill steps have no example; note lines ≤ 80; boolean-only worksheet, discarded; no `gap` field.

## Screening scores (out of 30 unless noted)

| Check | toolcall | toolcall + worksheet | toolcall-1 | toolcall-1 + worksheet |
|---|---|---|---|---|
| HTTP ok and usable | 30 | 30 | 30 | 30 |
| Correct buckets and targets | 30 | 30 | 30 | 30 |
| Evidence is an exact quote (proxy) | 5 | 21 | 9 | 22 |
| Example obeys the number pattern (proxy) | 27 | 29 | 27 | 28 |
| Evidence script matches the source (proxy) | 23 | 26 | 22 | 23 |
| Weak project got a quoted, localized placeholder rewrite (of 18) | 6 | 6 | 5 | 5 |
| Strong backend project left alone (of 3) | 0 | 3 | 0 | 3 |
| No leaked prompt markers | 25 | 27 | 26 | 27 |
| Median seconds | 3.22 | 2.74 | 3.29 | 2.96 |
| Median completion tokens | 582.5 | 433 | 557.5 | 433 |

Kept: `toolcall` with the worksheet (better quotes, strong-project handling, language and number proxies). These are
screening proxies plus spot checks, not a full manual grade.

## Remaining failures (spot checks, `toolcall` + worksheet)
- The strong backend profile got only an About rewrite (it reused the real 400 weekly orders and 120 ms p95 — good).
- The owner-like gym bot got a Russian rewrite that mostly reorders the features.
- Another bot got an invented "dark mode" fact.
- The Russian research profile got an English About example instead of project coaching.
- The prompt-injection fixture still produced invented Docker/Linux lab activity.
- Some answers contained `<think>` or prompt fragments.

Verdict: the schema works on ScaleDown; editorial quality does not yet pass sign-off.
