# Round 2, stage A (fixed holdout, 2026-12-05)

Round-2 prompt and schema; deepinfra/fp8, reasoning effort high; one attempt per case; 18 paid calls, $0.0245 total.
All HTTP 200 / stop, within 330 s / 120 s. Raw: scratchpad `eval-round2-A/` (manifest.json has the hashes; prompt
SHA256 `cbda9b84…1eb0`). Verdict: **acceptance failed; stage B not run.**

| Config | Analysis / wording | Strengths; shows | Claims | Cards; Start here | Questions; with options | W1–W3; FR-023; ranges | B1/B2/B3/B4 | Analysis s median/max | $ analysis / wording |
|---|---|---|---|---|---|---|---|---|---|
| Round 1 prompt, high | 9/9; 9/9 | 29/30; 8/9 | 60/70 | 11/18; 5/9 | 2/4; NM | 9/9; 8/9; 4/4 | 0/6/0/0 | 44.1 / 107.9 | 0.0023 / 0.00017 |
| Round 2, stage A | 9/9; 9/9 | 24/28; 8/10 | 65/83 | 17/25 (68%); 4/9 | 3/10; 0/1 | 9/9; 9/9; 4/4 | 0/7/1/1 | 46.3 / 60.3 | 0.0024 / 0.00022 |

Other gates: 5/5 shown skills new and supported; OpenRefine surfaced, Excel not suggested; 71/82 analysis evidence
entries exact (11 pointer-only), wording 16/16; full wording matrix passes (ranges, neutral, role correction, partial,
not-measured, no-send).

Start here: strong P, empty-target F (assumes the student built it), skill-delta F (About ranked above the missing
OpenRefine), team-role P, project-pair P, humanities P, mixed-language F (title rename ranked above a better About
edit), period-conflict F (one About button cannot fix a two-field conflict), period-change F (asks to reconcile
compatible totals from different months).

Blockers:
- B2 empty-target: "what you built yourself and which of your listed tools you used" — only the title is known.
- B2 ×4 period-conflict: April's counting rule extended to March; chart provenance promoted to count provenance;
  assumes a specific April record can settle the count.
- B3 period-conflict: correction may be in Projects, card bound to About.
- B4 period-conflict: "18 visits / 24 visits / Something else or not yet checked" mixes value and verification status.
- B2 ×2 period-change: assumes the chart shows the monthly total and a further finding.
