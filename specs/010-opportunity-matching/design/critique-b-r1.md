# Design critique of direction B, round 1 (design-critic, Sol high, 2026-12-05)

**FAIL — keep direction B; revise it before approval.** At 1440 the index reads as the main content and the selected
opportunity reads as a catalogue card enlarged sideways: ten bold percentages pull the eye left; on the right company and
action sit on separate grey bands, title and score have equal weight, and the reason to open the role is one small
paragraph. At 390 the rows look like a static ranking, then a tap opens a second, heavily framed card. Make the
"change what you read without leaving the shortlist" interaction obvious and give the selected role — not its score or
frame — the most space.

**Do first:** replace the pane's tray with one reading `Card`; make the left rail quieter, narrower and explicitly
interactive; make shortlist → full opportunity → shortlist a continuous flow. Don't fill the desktop void with copy or
decoration.

## Findings

1. **Major — pane dressed like a catalogue card; page left-heavy.** Index 400 px ends y≈785; pane 696 px ends y≈578.
   Grey cap + white inset + grey footer = three bands; company, title, deadline on different left edges. The 004 Detail
   uses plain white `Card`s for reading and the tray only for the small aside; B applied the aside treatment to the main
   content.
   - 320–340 px index at 1440, `--space-24` gutter, remaining width one `Card padding="lg"`; adapt the rail toward 1024.
     One left edge for company, role, facts, prose, link. Role title `--text-display`; page H1 kit size. 4–8 px inside
     groups, 20–24 px between; prose 55–65 chars/line. No equal-height cards, viewport-height panel or nested scroller;
     the page may end early.
   - Pane order: role + company → format/location, pay, deadline → useful work preview if any → one concrete match reason
     → condensed skill evidence → full opportunity link. "Apply by" with the practical facts; pay, deadline, missing
     required skills in `--color-text`. Keep concrete work facts (20 h/week, code reviews); cut generic employer pitch.
     Reason = strongest body line (`--text-h2` desktop, `--text-h3` mobile), no AI badge. If the reason already names the
     skills, cut duplicate coverage; keep a clearly worded required gap when it changes the decision. Full breakdown and
     score explanation stay in Details; no disclaimer on Matches.
2. **Major — index ranks numbers better than it helps find a role.** 20 px semibold score beats 14 px title; four 43 %
   rows; 52 px left-aligned score box; selected fill ≈ hover; at 390 titles truncate the distinguishing words; nothing
   says a row opens a preview.
   - Keep percent-first. Shared end-aligned tabular score column sized for `100%`, body/title size, `--color-text`;
     titles stronger (`--text-title`, ink); company the only second line. Rows 52–56 px; long titles wrap. Phone: whole
     row tappable, title wraps to two lines, one quiet trailing chevron. No avatars, tags, reasons or buttons per row.
   - Desktop selection: token fill **plus** slim leading marker; lighter hover; independent focus outline. Accessible
     names "90 percent match, Python Developer (part-time), Jusan Bank". Delete the giant duplicate pane percent on
     desktop; in the mobile dialog keep one compact "90% match" near identity. Ten is a ceiling; support one/few.
3. **Blocker for approval — "Open opportunity" breaks the loop.** Details Back goes to the old Opportunities list;
   browser Back resets desktop selection to item 1; mobile returns with focus on body. After "new matches" Kaspi preview
   said 83 % / Docker on profile while details said 73 % / Docker not on profile (fixture mismatch).
   - One kit `TextLink` "View opportunity" with a small forward icon, in the white reading area after the evidence; ≥ 40 px
     hit area on mobile. No faux button, no graphite action on a grey shelf. Contextual `BackLink` "Back to matches" from
     Details plus browser Back restoring snapshot, selected item, scroll and row focus; on mobile back to the list, not a
     reopened overlay. Details from the catalogue keep catalogue Back. Coherent fixture data.
4. **Major — desktop keyboard model; lighter phone preview.** ArrowDown does nothing; the action is behind ten tab stops.
   - Desktop rail = vertical tablist with roving focus and a named tabpanel: Up/Down, Home/End select; Tab exits to the
     pane; selection never navigates; focus stays on the row. Don't intercept arrows elsewhere; don't announce the whole
     pane on each move; respect reduced motion.
   - Mobile: native row buttons (`aria-haspopup="dialog"`), kit `Modal` titled with the role; keep Escape focus return,
     trap and backdrop dismissal. No footer shelf; same reading order and in-body link. Check 320×600 and text zoom; if
     Close scrolls away, ask for a shared kit scroll-layout variant. Fix: 390 → 1024 → 390 reopens the old dialog.
5. **Major — alternate states.**
   - Pending: current silence is right; same layout, skill-based reason, no spinners, no silent reorder.
   - New-ready: one quiet header ghost "Show new matches"; apply only on activation, keep selected id if still present
     else first row, move focus to that row, announce once; at 320 let it wrap.
   - Loading: skeleton widths currently resolve to 0 px; reuse the real row grid; skeleton title, facts, reason, evidence
     on desktop, rows on mobile; one busy region; skeletons out of the a11y tree; no faux shelf.
   - No matches: one compact `EmptyState` leading with "Browse all opportunities"; "Review your skills" as a quiet
     secondary; no "unqualified" implication. `ready` with zero items currently falls into error: treat as empty.
   - No skills: "Add skills" primary, "Browse all opportunities" quiet; no empty columns.
   - Error: "Try again" is a no-op; demo error → busy → success / repeat failure; ignore double activation; quiet Browse
     escape; a failed background refresh never replaces a usable shortlist with an error.
6. **Minor — keep the two-destination desktop nav** (route links, `aria-current="page"`), no second switch in the page.
   At 390 add one quiet "Browse all opportunities" link after the last row. Show the same shell on Matches, catalogue
   and detail in the prototype.

**Delete:** pane grey cap and footer, duplicate desktop hero percent, redundant skill prose, generic employer intros, any
helper/AI/keyboard caption. **Keep:** shortlist + single preview, percent-first comparison, opt-in newer set, separation
from catalogue search/filters, native mobile dialog. **Spec gate:** document B as the split-view archetype before
implementation (the current Focus reference describes A; the ui-spec describes the old picks block).
