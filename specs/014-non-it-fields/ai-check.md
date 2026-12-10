# AI check: profile analysis on a non-IT target (FR-014, T025)

**Date**: 2026-12-10 · **Owner consent**: 1 call, given in chat · **Route**: 008 route unchanged
(`deepseek/deepseek-v4.1-flash-1017`, reasoning high, ZDR) · **Prompt/schema**: unchanged

## Run

- Invented profile `accounting-014`: Accounting and Audit, 3rd year; skills 1C, IFRS, Excel, Tax Accounting; projects
  "Debate club budget" (Excel ledger, per-tournament reports) and "IFRS case study" (coursework statements); About
  "Third-year accounting student… want an internship in audit or accounting."; Looking for `finance`.
- Request: `target_fields = ["Finance and Accounting"]`; the label maps back to `VacancyField.finance` (FIELD_LABELS).
- Result: `done` in 48.3 s; 8 308 prompt + 5 954 completion tokens; cost $0.0026.
- Raw artifact (not committed): session scratchpad `ai014/analysis-accounting-014.json`.

## Verdict: PASS

- The field note for Finance and Accounting describes the student's own accounting work (club ledger, IFRS statements).
- Strengths and improvements are all about the student's own texts:
  - rebuild About around the described work, with a ready text that uses only facts from the profile;
  - add the scale of the club budget and who used the reports, as questions;
  - name the IFRS standards applied in the case study, as questions.
- It does not judge the student against an imagined job, does not invent requirements, and gives no IT-specific
  advice.
- Minor: the Finance note says 1C is "named as a tool you use"; 1C appears only in Skills. This is acceptable, because
  it is listed as a skill.

No prompt change needed.
