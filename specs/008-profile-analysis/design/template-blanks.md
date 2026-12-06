# Design brief: readable templates with example fill-in

**Date**: 2026-12-04 · **Status**: Draft, for owner review · **Feature**: 008 profile analysis (OpenRouter path)

## Problem

A recommendation may carry a template: an incomplete example sentence for the student to finish. Today it arrives as
one string with bracketed blanks and is shown as plain text under the label "Template:", e.g.

> Cut [admin task] effort by [X%] ([how measured]) and improved [API metric] from [baseline] to [result].

Students find this hard to read and hard to picture as a finished sentence.

## Decisions (owner, 2026-12-04)

1. Default state shows the template; blanks are drawn as chips, not brackets.
2. Hovering the template block (or focusing it, or tapping it on touch screens) fills **all** blanks at once with
   example values.
3. Example values come from the same AI response. Where the profile already holds the fact, the example uses it and is
   marked as from the profile; otherwise the AI gives a plausible illustrative value, visibly marked as an example.

Rejected: an AI-filled sentence as the default state (students would copy invented figures into their profile);
bracket string plus a parallel examples array (weaker models miscount); a second AI call on hover (latency, cost,
unstable examples).

## Contract: template as parts

`suggested_template` changes from a string to an object, or null:

```json
"suggested_template": {
  "parts": [
    { "text": "Cut " },
    { "hint": "admin task", "example": "users, requests and reports", "from_profile": true },
    { "text": " effort by " },
    { "hint": "X%", "example": "30%", "from_profile": true },
    { "text": " (" },
    { "hint": "how measured", "example": "weekly time logs", "from_profile": false },
    { "text": ")." }
  ]
}
```

- A part is either `{text}` or `{hint, example, from_profile}`; at least one blank per template.
- `hint`: 1–4 words naming what to fill in. `example`: a short value that reads naturally in the sentence.
- `from_profile: true` only when the value is stated in the supplied profile; otherwise `false`.
- Examples never flow into `suggested_rewrite`, refinement answers or any profile edit.
- The other rules for templates are unchanged: one of rewrite or template at most; a template never implies that an
  unrecorded result exists (an illustrative example is marked as such, not presented as the student's fact).

Files: `response-schema.json` and `system-prompt.txt` (advisor prompt), the Pydantic models in
`src/profile_analysis/comparison.py` (structural validation only: types, part shape, lengths, at least one blank — no
content filters), and the frontend type in `ModelComparison.tsx`. Saved history runs that hold the old string format
keep rendering as plain text.

## UI (block "Template" in the recommendation card, `views/parts.tsx`)

- **Default**: the sentence with each blank as a chip — dashed border, muted text, the `hint` inside. Label "Template:".
- **Revealed** (pointer over the block, keyboard focus inside it, or tap toggles on touch): every chip shows its
  `example`. Profile values in regular text; illustrative values in italics. The label gains an "example" marker.
  Leaving the block (or tapping again) returns to the default.
- No layout jump between states beyond natural reflow of text; reduced motion respected.
- Accessibility: the block is focusable; each blank is announced as "blank: {hint}, example: {example}".
- Tokens and kit components only (design-system/); the design step decides exact styling.

## Verification

- Unit tests for parsing and validating `parts` in `tests/profile_analysis/test_comparison.py`.
- Live run of the Gibrat and Askhat profiles on DeepSeek and GLM; raw responses before/after; check `from_profile`
  is set honestly and examples read naturally.
- Prototype states (default, revealed, mobile tapped, legacy string) approved by the owner before implementation.

## Out of scope

Removing the model picker, moving the prompt into `src/`, deleting the NeuralDeep/ScaleDown path and moving history to
Postgres — a separate production step after the owner's further edits.
