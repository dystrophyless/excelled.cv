import { useEffect, useRef, useState } from "react";
import { StudentLayout } from "@/app/layouts";
import { PageBody, TwoColumn } from "@/components/layout";
import { SkillSuggestion } from "@/components/domain";
import { Icon } from "@/components/icons";
import { BackLink, Button, Card, Container, EmptyState, PageHeader, Skeleton, Tag, Tray } from "@/components/ui";
import { CvFileRow } from "@/features/cv/views/CvBlock";
import { CV_LIMITS, cvHint, formatFileSize, formatLabel } from "@/features/cv/model";
import { formatDate } from "@/features/profiles/model";
import { NOT_AVAILABLE_COPY, formatWhen, plural } from "../model";
import { Dialogs, FindButton, FindNotice, OutcomeAlert, SaveBar, ScrollArea, SkillChips, SkillField, TopAlerts, needsNewCv, useCompact, useDerived } from "./parts";
import type { SkillsViewProps } from "./types";
import { DocumentHero } from "./waiting";
import styles from "./skills.module.css";

export type { SkillsConfirm, SkillsViewProps } from "./types";

/**
 * S2 — /app/profile/skills. Archetype: Detail (own profile) structure, as the approved profile page: TwoColumn sticky, aside 420,
 * main Card + aside Tray, PageHeader with a back link; no new component.
 *
 *   Main  = "Your skills": the field, and every skill as a chip. Saved chips are plain; anything not saved yet (typed, or taken
 *           from the CV) has an accent dot and "Not saved yet". This list is where skills end up.
 *   Aside = "From your CV": the file, the waiting panel, the outcome, the suggestions as "+ Docker" chips, and at the foot the
 *           notice with "Find skills". While suggestions wait the foot shows only "Search again"; it reveals the notice and the
 *           button together, so the notice is always beside the button that can send the file.
 *   Save changes (sticky bar, the only primary) exists only while something is unsaved.
 * Below 1024 the panel goes first only while it has something to show (running, or suggestions); otherwise the list does.
 */
export function SkillsView(p: SkillsViewProps) {
  const d = useDerived(p);
  const { cv, analysis } = p;
  const ready = p.state === "ready";
  const running = analysis.running;
  const allIn = d.visible.length > 0 && d.unpicked.length === 0;

  const compact = useCompact();
  const btn = compact ? "md" : "sm";

  // "Search again": with suggestions waiting, Find skills and its notice stay folded until asked for.
  // Opening moves focus to Find skills; Cancel returns it to Search again.
  const [searchOpen, setSearchOpen] = useState(p.defaultSearchOpen ?? false);
  const waiting = d.visible.length > 0;
  const showFind = !waiting || searchOpen;
  const panelRef = useRef<HTMLElement>(null);
  const focusFind = useRef(false);
  const focusAgain = useRef(false);
  useEffect(() => { if (running) setSearchOpen(false); }, [running]);
  useEffect(() => {
    if (searchOpen && focusFind.current) { focusFind.current = false; panelRef.current?.querySelector<HTMLElement>("[data-find]")?.focus(); }
    if (!searchOpen && focusAgain.current) { focusAgain.current = false; panelRef.current?.querySelector<HTMLElement>("[data-search-again]")?.focus(); }
  }, [searchOpen]);

  // After "Dismiss all" the opener is gone: focus goes to Find skills (or the panel heading when there is no Find)
  const afterDismiss = useRef(false);
  useEffect(() => {
    if (p.confirm === null && waiting) afterDismiss.current = false;
    if (!waiting && afterDismiss.current) {
      afterDismiss.current = false;
      (panelRef.current?.querySelector<HTMLElement>("[data-find]") ?? panelRef.current?.querySelector<HTMLElement>("h2"))?.focus();
    }
  }, [waiting, p.confirm]);

  // When a bulk add fills the list, focus goes to the count that says so
  const countRef = useRef<HTMLSpanElement>(null);
  const focusCount = useRef(false);
  useEffect(() => {
    if (focusCount.current && d.full) { focusCount.current = false; countRef.current?.focus(); }
  }, [d.full, p.picked.length]);

  // Focus: a tapped "+ chip" leaves the panel, so focus goes to the one that took its place (or to the "all in" line)
  const chips = useRef<HTMLFieldSetElement>(null);
  const allInLine = useRef<HTMLParagraphElement>(null);
  const tapped = useRef<number | null>(null);
  const left = d.unpicked.length;
  useEffect(() => {
    const at = tapped.current;
    if (at === null) return;
    tapped.current = null;
    const buttons = chips.current?.querySelectorAll<HTMLElement>("button") ?? [];
    (buttons[Math.min(at, buttons.length - 1)] ?? allInLine.current)?.focus();
  }, [left]);
  const pickOne = (name: string, i: number) => { tapped.current = i; p.onPick([...p.picked, name].slice(0, d.room)); };

  // Announcements for screen readers (the visible feedback on a phone is the save bar, which is always in view)
  const [said, setSaid] = useState("");
  const listKey = d.items.map((i) => i.name).join("\n");
  // Only a change the student (or a finished search) makes is announced, never the first load: until the data is ready the baseline
  // is "unknown", and the first ready render only records it.
  const prev = useRef<{ names: string[]; running: boolean; dirty: boolean; saving: boolean; discarding: boolean } | null>(null);
  const saving = p.busy === "saving";
  useEffect(() => {
    if (!ready) { prev.current = null; setSaid(""); return; }
    const before = prev.current;
    const names = d.items.map((i) => i.name);
    prev.current = { names, running: Boolean(running), dirty: d.dirty, saving, discarding: p.confirm === "discard" };
    if (!before) return;
    const gained = names.filter((n) => !before.names.includes(n));
    const lost = before.names.filter((n) => !names.includes(n));
    if (before.dirty && !d.dirty && before.saving && !p.notice && !p.error) setSaid("Skills saved.");
    else if (before.dirty && !d.dirty && before.discarding) setSaid("Changes discarded.");
    else if (gained.length > 0) setSaid(gained.length === 1 ? `${gained[0]} added to your list, not saved yet.` : `${gained.length} skills added to your list, not saved yet.`);
    else if (lost.length > 0) setSaid(lost.length === 1 ? `${lost[0]} removed from your list.` : `${lost.length} skills removed from your list.`);
    else if (before.running && !running && d.visible.length > 0) setSaid(`${plural(d.visible.length, "skill", "skills")} found in your CV. Nothing is saved yet.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, listKey, Boolean(running), d.dirty, saving]);

  // Phone: the list comes first, so when a search starts and when its result arrives the panel is brought into view, once
  const seenRunning = useRef(Boolean(running));
  useEffect(() => {
    const was = seenRunning.current;
    seenRunning.current = Boolean(running);
    const changed = (running && !was) || (!running && was && d.visible.length > 0);
    if (!changed || !window.matchMedia("(max-width: 1023.98px)").matches) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    panelRef.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(running)]);

  const searched = analysis.last?.outcome === "nothing_found";
  const emptyText = cv && !searched ? "No skills yet. Type one above, or find them in your CV." : "No skills yet. Type one above.";

  const outcome = <OutcomeAlert p={p} />;
  const showsAlert = Boolean(cv) && !running && (!analysis.available || d.outOfSearches || (analysis.last && analysis.last.outcome !== "found"));
  const countNote = d.full ? " · list full" : d.visible.length > d.room ? ` · room for ${d.room - p.picked.length} more` : "";
  const places = Math.max(0, d.room - p.picked.length);
  const onlySome = d.unpicked.length > places;
  const bulk = onlySome ? places : d.unpicked.length;

  const panelBody = !cv ? (
    <div className={styles.emptyPanel}>
      <EmptyState icon={<Icon name="cv" size={20} />} title="No CV uploaded yet" description={`${cvHint(CV_LIMITS)}.`} data-testid="skills-no-cv" />
    </div>
  ) : (
    <>
      <div data-testid="skills-file">
        <CvFileRow name={cv.fileName} meta={`${formatLabel("pdf")} · ${formatFileSize(cv.sizeBytes)} · Uploaded ${formatDate(cv.uploadedAt)}`}>
          {!running && analysis.available && analysis.remaining > 0 && analysis.remaining <= 2 && (
            <span className={styles.meta} data-testid="skills-remaining">{plural(analysis.remaining, "search", "searches")} left today</span>
          )}
        </CvFileRow>
      </div>

      <div className={styles.panelBody} data-alert={showsAlert || undefined} data-hero={(running || (!waiting && !showsAlert)) || undefined}>
        {(running || (!waiting && !showsAlert)) && <DocumentHero running={running} serverNow={p.serverNow} />}
        {!running && showsAlert && outcome}

        {!running && waiting && (
          <div className={`${styles.suggest} ${styles.arrive}`} data-testid="skills-suggestions">
            <div className={styles.suggestHead}>
              <span className={styles.suggestTitle}><h3 className={styles.sugHeading}>Found in your CV</h3><Tag>Not saved</Tag></span>
              {!allIn && bulk > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={d.busy}
                  onClick={() => {
                    tapped.current = 0;
                    if (onlySome) focusCount.current = true;
                    p.onPick([...p.picked, ...d.unpicked].slice(0, d.room));
                  }}
                >
                  {onlySome ? `Add ${bulk}` : "Select all"}
                </Button>
              )}
            </div>
            <p className={styles.hintStrong}>Select to add. Skills you leave out are discarded on save.</p>
            <ScrollArea label="Skills found in your CV, scrollable">
              {allIn ? (
                <p className={styles.hint} ref={allInLine} tabIndex={-1} data-testid="skills-all-in">
                  All {d.visible.length} are in your list, not saved yet. Remove one with ✕ to put it back here.
                </p>
              ) : (
                <fieldset ref={chips} className={styles.addChips} disabled={d.full || d.busy} data-testid="skills-picker">
                  <legend className="sr-only">Skills found in your CV</legend>
                  {d.unpicked.map((s, i) => <SkillSuggestion key={s} name={s} onAdd={() => pickOne(s, i)} />)}
                </fieldset>
              )}
            </ScrollArea>
            <div className={styles.asideRow}>
              <span ref={countRef} tabIndex={-1} className={styles.countStrong} data-testid="skills-picked-count">
                {p.picked.length} of {d.visible.length} in your list{countNote}
              </span>
              <Button variant="ghost" size="sm" disabled={d.busy} onClick={() => { afterDismiss.current = true; p.onAskDismiss(); }}>Dismiss all</Button>
            </div>
          </div>
        )}
      </div>
    </>
  );

  // One footer space for every state. Each state has ONE next step: Find skills (with its notice), Replace CV, the reset time,
  // Search again, Upload a CV, or just the quiet line while it runs.
  const replace = needsNewCv(p);
  const footer = !cv ? (
    <div className={styles.footRow} data-end>
      <Button variant="secondary" size={btn} icon={<Icon name="upload" />} onClick={() => p.onGoTo(p.routes.cv)}>Upload a CV</Button>
    </div>
  ) : running ? (
    <p className={styles.footText} data-testid="skills-leave-hint">You can leave this page, or keep adding skills. The suggestions wait here.</p>
  ) : replace ? (
    <div className={styles.footRow} data-end>
      <Button variant="secondary" size={btn} icon={<Icon name="upload" />} onClick={() => p.onGoTo(p.routes.cv)}>Replace CV</Button>
    </div>
  ) : d.outOfSearches ? (
    <p className={styles.footText} data-testid="skills-reset">
      {analysis.resetsAt ? `You can find skills again after ${formatWhen(analysis.resetsAt)}.` : "You can find skills again tomorrow."}
    </p>
  ) : !analysis.available ? (
    <p className={styles.footText} data-testid="skills-unavailable-hint">{NOT_AVAILABLE_COPY.body}</p>
  ) : showFind ? (
    <div className={styles.findBox} id="find-box">
      <FindNotice />
      <span className={styles.findActions}>
        {waiting && (
          <Button variant="ghost" size={btn} onClick={() => { focusAgain.current = true; setSearchOpen(false); }}>Cancel</Button>
        )}
        <FindButton p={p} size={btn} />
      </span>
    </div>
  ) : (
    <div className={styles.footRow}>
      <span className={styles.footText}>Searching again replaces these suggestions.</span>
      <Button variant="ghost" size={btn} icon={<Icon name="search" />} aria-expanded={false} data-search-again="" onClick={() => { focusFind.current = true; setSearchOpen(true); }}>
        Search again
      </Button>
    </div>
  );

  const panel = (
    <Tray
      ref={panelRef}
      className={styles.panel}
      data-testid="skills-find"
      aria-busy={running ? true : undefined}
      header={<h2 className={styles.trayLabel} tabIndex={-1}><Icon name="cv" size={14} />From your CV</h2>}
      footer={footer}
    >
      {panelBody}
    </Tray>
  );

  const main = (
    <Card padding="lg" className={styles.listCard} data-testid="skills-card">
      <div className={styles.cardStack}>
        <h2 className={styles.listTitle}>Your skills</h2>
        <TopAlerts p={p} />
        <fieldset className={styles.reset} disabled={d.busy}>
          <legend className="sr-only">Your skills</legend>
          <SkillField p={p} />
          <SkillChips p={p} emptyText={emptyText} />
        </fieldset>
      </div>
    </Card>
  );

  return (
    <StudentLayout>
      <Container width="page">
        <PageHeader
          eyebrow={<BackLink to={p.routes.profile} onClick={(e) => { if (d.dirty) { e.preventDefault(); p.onAskLeave(); } }}>My profile</BackLink>}
          title="Skills"
        />
        <PageBody className={styles.body}>
          <p className="sr-only" role="status" data-testid="skills-said">{said}</p>
          {p.state === "loading" && (
            <TwoColumn sticky asideWidth={420}
              aside={<Tray className={styles.panel} aria-busy="true" header={<h2 className={styles.trayLabel}><Icon name="cv" size={14} />From your CV</h2>}><Skeleton height={72} radius="var(--radius-control)" /></Tray>}
              main={
                <Card padding="lg" className={styles.listCard} aria-busy="true">
                  <div className={styles.cardStack} aria-hidden="true">
                    <Skeleton width={120} height={20} />
                    <Skeleton height={40} radius="var(--radius-control)" />
                    <div className={styles.chips}>
                      {[72, 96, 64, 84, 76, 56].map((w, i) => <Skeleton key={i} width={w} height={30} radius="var(--radius-control-sm)" />)}
                    </div>
                  </div>
                </Card>
              }
            />
          )}
          {p.state === "error" && (
            <Card>
              <EmptyState
                tone="error"
                title="Couldn't load your skills"
                description="Check your connection and try again."
                actions={<Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={p.onRetryLoad}>Try again</Button>}
                data-testid="skills-load-error"
              />
            </Card>
          )}
          {p.state === "session-ended" && (
            <Card>
              <EmptyState
                title="Your session ended"
                description="Sign in again to continue. Your saved skills are unchanged."
                icon={<Icon name="lock" size={20} />}
                actions={<Button size="sm" onClick={() => p.onGoTo(p.routes.signIn)}>Sign in</Button>}
                data-testid="skills-session-ended"
              />
            </Card>
          )}
          {ready && (
            <>
              <TwoColumn sticky asideWidth={420} main={main} aside={panel} />
              {/* The room of the save bar is always reserved, so showing it never lengthens the page */}
              <div className={styles.barSlot}><SaveBar p={p} /></div>
            </>
          )}
        </PageBody>
      </Container>
      <Dialogs p={p} />
    </StudentLayout>
  );
}
