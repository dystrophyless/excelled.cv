# UX rationale: S3, the AI questions flow (revision 16, redesigned from scratch)

Author: design-architect, at the owner's request ("have Opus create this design from scratch"). The S3 section of
[ui-spec.md](../ui-spec.md) is the specification. This note explains the shape.

## What the student is doing

A step on the analysis page says "Add a result to your air quality dashboard", quotes their sentence and shows a generic
example with gaps ("…from [number] city sensors…"). The questions get the real facts. The student leaves with one thing:
**their own sentence, ready to paste.** The flow is that example, filled in with their facts. It is not a survey.

## Container: a dialog (owner's decision)

An inline version, opening inside the step card, was tried and rejected by the owner: "they must be in a pop-up window".
The flow is a kit `Modal` (`size="lg"`, 560). The design inside it keeps the direction that inline version introduced.

## Why the earlier dialogs felt wrong, and what changes

| Rejected before | Now |
|---|---|
| A narrow 440 box with the question in a heavy title | 560 wide; a quiet "Question 1 of 3" line, then the question as the one big text |
| Five equal outlined tiles in a 2-column grid (3 answers + 2 fallbacks) | The model's short answers as one row, a scale ("Fewer than 10 · 10–30 · More than 30"); longer answers and all answers on phones as a list with the radio on the right |
| "I didn't measure this" and "Write your own" as two more tiles | A plain radio and a quiet text button under the answers: ways out, visibly quieter than the answers |
| A grey footer shelf carrying one small "Skip" | No tray footer: Back (quiet) and the one forward button sit on the white card, pinned to its bottom while the answers scroll |
| Result as plain text + "Compare with original" disclosure + diff marks | The wording in the same grey inset as the step's "Try writing:" example, one line on what changed, the original once as a quiet quote with "Replaces:" |
| Progress bar | Nothing but the "Question n of N" label |

## The quoted sentence: only on the result

The step's title stays out (owner). On the question screens the student's sentence was left out too: the question names
its subject ("How many city sensors does the dashboard read?"), the student has just read the step, and one more line on
every question would be decoration. On the result the original does earn its place. It tells the student which text the
new wording replaces, so they know what to overwrite. So it appears once, under the wording, as the analysis page's
quiet quote with the lead "Replaces:". On "Keep your wording" the lead is "Your wording:".

## What did not change (owner decisions and verified behaviour)

- **Asking:** one question at a time. The model writes the answers: neutral, mutually exclusive, and a range stays a range. Question length stays as the model writes it.
- **Auto-advance:** a pointer tap advances after 250 ms, except on the last question and from the keyboard. Any input, Back or closing cancels it.
- **Result:** Copy wording is the primary action. The secondary action is the step's own edit label ("Edit projects").
- **Dialog behaviour:** no step title in the dialog; × and Esc are off while generating; closing keeps the answers; focus returns to "Answer AI questions".
- **Reused unchanged from `refinementFlow.ts`:**
  - Back and Clear choice
  - the local end when no fact was given
  - Get wording on a blank last step when earlier answers exist
  - identical answers reuse the result
  - a failure returns to the last question; 404 shows "Questions unavailable"
  - a selectable field when copying fails
  - one live region
- **Small screens:** at 320 px the header (question, ×) and the forward button stay in view and only the answers scroll. This uses the kit Modal's capped height and its scrolling body.

## Deliberately left out

- **Live preview of the sentence while answering:** the model writes the sentence only after the batch, so a preview would be invented text.
- **Diff marks and "Compare with original":** the "Replaces:" quote shows the original.
- **Also out:** facts-so-far chips, a progress bar, a caveat or source label, and a tray footer.
