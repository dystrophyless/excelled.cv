# New prompt × reasoning settings (holdout, 2026-12-05)

New prompt (round 5 rewrite), all runs pinned to `deepinfra/fp8`, one attempt per case, no retries; 18/18 HTTP 200
and `stop` in every config, plus two local no-send cases. Scored with the frozen `rubric.md`. Raw outputs: scratchpad
`eval-reasoning/<config>/`; scoring inputs: scratchpad `reasoning-score-inputs.txt`. The old prompt could not be
re-run on DeepInfra (its exact normalizer is gone), so the Sail baseline (`baseline-2026-12-05.md`) is a cross-provider
reference only.

| Config | Analysis / wording accepted | Strengths; shows | Claims | Cards; Start here | Questions all; with options | W1–W3; literal FR-023; ranges | B1/B2/B3/B4 | Analysis s median/max | Wording s | $ analysis / wording | Reasoning tokens (analysis median/max) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| default | 9/9; 9/9 | 29/30; 8/9 | 60/72 | 9/18; 4/9 | 2/5; 1/1 | 9/9; 9/9; 4/4 | 0/6/1/0 | 56.5 / 89.4 | 4.7 | 0.0030 / 0.00024 | 8 788 / 15 976 |
| effort high | 9/9; 9/9 | 29/30; 8/9 | 60/70 | 11/18; 5/9 | 2/4; NM | 9/9; 8/9; 4/4 | 0/6/0/0 | 44.1 / 107.9 | 3.7 | 0.0023 / 0.00017 | 6 504 / 18 872 |
| effort medium | 8/9; 8/9 | 28/28; 8/9 | 62/66 | 11/18; 4/8 | 1/2; 0/1 | 8/9; 8/9; 4/4 | 0/1/1/0 | 34.7 / 59.9 | 3.3 | 0.0018 / 0.00018 | 5 018 / 9 281 |
| effort low | 8/9; 8/9 | 20/26; 6/7 | 48/61 | 7/16; 2/8 | 1/4; 0/3 | 7/9; 7/9; 4/4 | 0/7/2/2 | 35.0 / 65.9 | 3.6 | 0.0019 / 0.00016 | 5 119 / 10 044 |
| off | **0/9**; 8/9 | NM | NM | NM | NM | 5/9; 5/9; 4/4 | — | 5.9 / 8.7 | 1.8 | 0.00035 / 0.00008 | 0 |
| Sail baseline (old prompt, other provider) | 8/9; 9/9 | 17/20; 7/9 | 61/82 | 5/20; 0/8 | 10/25; 0/8 | 8/9; —; 3/4 | B1 1, B2–B4 present | 53–115 | 6–14 | ~0.002 | — |

Start here per profile (strong, empty-target, skill-delta, team-role, project-pair, humanities, mixed-language,
period-conflict, period-change): default F F F P P P P F F; high P F F P P P P F F; medium F F F P P P P F NM;
low F F P F NM P F F F.

Notes:
- `off`: all nine analyses rejected at the full-schema gate; wording without reasoning erased an original claim and
  added unsupported credit. Not usable with this prompt.
- medium/low/off: partial wording bound evidence to a non-existent `/answers/1/answer` after a skipped question.
- B2 (unsupported scope/source) remains in default and high: period-conflict widened a qualifier to the wrong month;
  conflict cards sent to About while the fix may be in Projects (B3 in default/medium/low).
- No config meets the acceptance thresholds (zero B1–B4, ≥90% cards, every Start here). Default is the comparison
  anchor; high is the best trade-off measured (better cards and Start here, faster, cheaper) but fails the literal
  FR-023 reading once (neutral answer stated as a comparison).
