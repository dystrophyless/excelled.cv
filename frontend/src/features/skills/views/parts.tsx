import { useEffect, useRef, useState, type ReactNode } from "react";
import { Cluster, StickyBar } from "@/components/layout";
import { Icon } from "@/components/icons";
import { Alert, Button, Chip, Combobox, Modal } from "@/components/ui";
import {
  FIND_NOTICE, NOT_AVAILABLE_COPY, SKILLS_NOTICE_TEXT, SKILL_LIMITS, hasSkill, outcomeCopy, plural, sameSkill, skillAddErrorText,
} from "../model";
import { skillChanges, type SkillsViewProps } from "./types";
import styles from "./skills.module.css";

/* Pieces of the Skills page. The page's data model: `draft` (saved skills as edited) + `picked` (selected suggestions). */

/** The one-column layout (phones and tablets, below 1024): bigger touch targets, other foot and bar arrangement. */
export function useCompact(): boolean {
  const query = "(max-width: 1023.98px)";
  const [compact, setCompact] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setCompact(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return compact;
}

export function useDerived(p: SkillsViewProps) {
  const limits = p.limits ?? SKILL_LIMITS;
  const { added, removed, dirty } = skillChanges(p.saved, p.draft, p.picked);
  const total = p.draft.length + p.picked.length;
  const full = total >= limits.maxSkills;
  const room = Math.max(0, limits.maxSkills - p.draft.length);
  /** Suggestions not typed by hand meanwhile; selected ones included */
  const visible = p.suggestions.filter((s) => !hasSkill(p.draft, s));
  const unpicked = visible.filter((s) => !hasSkill(p.picked, s));
  const items = [
    ...p.draft.map((name) => ({ name, fresh: !hasSkill(p.saved, name) })),
    ...p.picked.map((name) => ({ name, fresh: true })),
  ];
  const busy = Boolean(p.busy);
  const running = p.analysis.running;
  const outOfSearches = p.analysis.remaining <= 0;
  const canFind = Boolean(p.cv) && p.analysis.available && !running && !outOfSearches;
  return { limits, added, removed, dirty, total, full, room, visible, unpicked, items, busy, running, outOfSearches, canFind };
}

/** A chip's ✕ drops a picked suggestion back to the suggestions, or removes a skill of the list. */
function removeFromList(p: SkillsViewProps, name: string) {
  if (hasSkill(p.picked, name)) p.onPick(p.picked.filter((s) => !sameSkill(s, name)));
  else p.onRemove(name);
}

/** The notice beside "Find skills". Always rendered with the button, before starting; body text colour. */
export function FindNotice() {
  return (
    <p className={styles.notice} id="find-notice" data-testid="skills-notice">
      <Icon name="info" size={14} className={styles.noticeIcon} />
      <span>{FIND_NOTICE}</span>
    </p>
  );
}

export function FindButton({ p, size = "sm" }: { p: SkillsViewProps; size?: "sm" | "md" }) {
  const d = useDerived(p);
  return (
    <Button
      variant="secondary"
      size={size}
      className={styles.footerAction}
      icon={<Icon name="search" />}
      loading={Boolean(d.running)}
      disabled={!d.canFind}
      aria-describedby="find-notice"
      data-find=""
      onClick={p.onFind}
    >
      Find skills
    </Button>
  );
}

/** Outcomes where the next step is a new CV (the foot offers "Replace CV" instead of Find skills). */
export const needsNewCv = (p: SkillsViewProps) => {
  const o = p.analysis.last?.outcome;
  return Boolean(p.cv) && !p.analysis.running && (o === "protected" || o === "unreadable" || o === "too_long");
};

/** Limit / not available / the last outcome, each with its next step in the foot. Null while running or without a CV. */
export function OutcomeAlert({ p }: { p: SkillsViewProps }): ReactNode {
  const { analysis, cv } = p;
  const d = useDerived(p);
  if (!cv || d.running) return null;
  if (!analysis.available) {
    return <Alert tone="neutral" title={NOT_AVAILABLE_COPY.title} data-testid="skills-unavailable" />;
  }
  if (d.outOfSearches) {
    return (
      <Alert tone="neutral" title={`You've used all ${d.limits.dailyAnalyses} searches for today`} data-testid="skills-limit">
        Adding skills yourself still works.
      </Alert>
    );
  }
  if (!analysis.last || analysis.last.outcome === "found") return null;
  const o = outcomeCopy(analysis.last.outcome, d.limits);
  return (
    <Alert tone={o.tone} title={o.title} data-testid="skills-outcome" data-outcome={analysis.last.outcome}>
      {o.body}
    </Alert>
  );
}

export function TopAlerts({ p }: { p: SkillsViewProps }) {
  return (
    <>
      {p.notice && (
        <Alert tone="warning" title={SKILLS_NOTICE_TEXT[p.notice].title} onDismiss={p.onDismissNotice} data-testid="skills-notice-changed">
          {SKILLS_NOTICE_TEXT[p.notice].body}
        </Alert>
      )}
      {p.error === "save-failed" && (
        <Alert tone="error" title="Couldn't save your skills" onDismiss={p.onDismissError} data-testid="skills-save-error">
          Your profile is unchanged and your choices are still here. Try again.
        </Alert>
      )}
    </>
  );
}

/** "Add a skill": known skills or an own value; a refusal keeps the typed text; focus returns after an add. */
export function SkillField({ p }: { p: SkillsViewProps }) {
  const d = useDerived(p);
  const box = useRef<HTMLDivElement>(null);
  const seenKey = useRef(p.inputKey);
  useEffect(() => {
    if (seenKey.current === p.inputKey) return;
    seenKey.current = p.inputKey;
    const input = box.current?.querySelector<HTMLInputElement>("input");
    // the thirtieth skill disables the field: focus goes to the count that says so
    if (input?.disabled) document.querySelector<HTMLElement>('[data-testid="skills-count"]')?.focus();
    else input?.focus();
  }, [p.inputKey]);

  // Leaving the field never adds what was only half typed (the kit reports it on blur): it stays, and the hint says so
  const leaving = useRef(false);
  const [left, setLeft] = useState({ text: "", key: p.inputKey });
  const pending = left.key === p.inputKey ? left.text : "";
  const setPending = (text: string) => setLeft({ text, key: p.inputKey });
  return (
    <div
      ref={box}
      onBlurCapture={() => { leaving.current = true; }}
      onFocusCapture={() => { leaving.current = false; }}
      onKeyDown={(e) => { if (e.key === "Enter" && !e.defaultPrevented && pending) { e.preventDefault(); p.onAdd(pending); } }}
    >
      <Combobox
        key={p.inputKey ?? 0}
        label="Add a skill"
        value=""
        className={styles.skillField}
        allowCreate
        disabled={d.full || d.busy}
        options={p.options.filter((o) => !hasSkill(p.draft, o) && !hasSkill(p.picked, o))}
        placeholder="Python, SQL, Figma…"
        createLabel={(t) => <>Add <strong>“{t}”</strong> as your own skill</>}
        emptyText="No known skill matches. Keep typing to add your own."
        hint={d.full
          ? `You have ${d.limits.maxSkills} skills, the most a profile can hold. Remove one to add another.`
          : pending
            ? `“${pending.length > 24 ? `${pending.slice(0, 24)}…` : pending}” isn't added yet. Press Enter here to add it.`
            : `Pick a known skill or type your own. Up to ${d.limits.maxSkills} skills, ${d.limits.maxLength} characters each.`}
        error={p.addError ? skillAddErrorText(p.addError, d.limits) : undefined}
        onQueryChange={(q) => { setPending(""); if (p.addError) p.onClearAddError?.(); p.onQuery?.(q); }}
        loading={p.optionsLoading}
        onChange={(val) => {
          if (!val) return;
          if (leaving.current) setPending(val);
          else p.onAdd(val);
        }}
        data-testid="skills-input"
      />
    </div>
  );
}

/**
 * The list the student is building: saved chips are plain, anything not saved yet has an accent dot. The chips scroll inside
 * the card by whole rows (its height is fixed on desktop); the field above them stays. Focus: after a ✕ the chip is gone, so focus moves to
 * the ✕ that took its place (or the one before, or the field).
 */
export function SkillChips({ p, emptyText }: { p: SkillsViewProps; emptyText: string }) {
  const d = useDerived(p);
  const list = useRef<HTMLUListElement>(null);
  const pending = useRef<number | null>(null);
  const names = d.items.map((i) => i.name).join("\n");
  useEffect(() => {
    const at = pending.current;
    if (at === null) return;
    pending.current = null;
    const buttons = list.current?.querySelectorAll<HTMLElement>("button") ?? [];
    const target = buttons[Math.min(at, buttons.length - 1)];
    if (target) target.focus();
    else document.querySelector<HTMLElement>('[data-testid="skills-input"] input')?.focus();
  }, [names]);

  const anyFresh = d.items.some((i) => i.fresh);
  return (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <span><strong tabIndex={-1} data-testid="skills-count">{d.items.length}</strong> of {d.limits.maxSkills} skills</span>
        {anyFresh && <span className={styles.legend}><span className={styles.dot} aria-hidden="true" />Not saved yet</span>}
      </div>
      {d.items.length > 0 ? (
        <ScrollArea label="Your skills, scrollable" flush testId="skills-list-scroll">
          <ul ref={list} className={`${styles.chips} ${styles.chipRow}`} aria-label="Your skills" data-testid="skills-list">
            {d.items.map(({ name, fresh }, i) => (
              <li key={name} className={styles.chipItem} data-skill={name}>
                <Chip
                  onRemove={() => { pending.current = i; removeFromList(p, name); }}
                  removeLabel={`Remove ${name}`}
                  data-unsaved={fresh || undefined}
                  title={name}
                >
                  {fresh && <span className={styles.dot} aria-hidden="true" />}
                  <span className={styles.chipName}>{name}</span>
                  {fresh && <span className="sr-only"> (not saved yet)</span>}
                </Chip>
              </li>
            ))}
          </ul>
        </ScrollArea>
      ) : (
        <p className={styles.hint} data-testid="skills-empty">{emptyText}</p>
      )}
    </div>
  );
}

/**
 * Floating bar: only when something changed. The one primary of the page. Desktop: "Unsaved changes · adding 3, removing 1".
 * One-column layout: the change on a second line (no dangling separator) and 40 px buttons.
 */
export function SaveBar({ p }: { p: SkillsViewProps }) {
  const d = useDerived(p);
  const compact = useCompact();
  if (!d.dirty) return null;
  const parts = [d.added > 0 && `adding ${d.added}`, d.removed > 0 && `removing ${d.removed}`].filter(Boolean).join(", ");
  const size = compact ? "md" : "sm";
  return (
    <StickyBar>
      <span className={styles.barText} data-testid="skills-bar">
        <span>Unsaved changes</span>{" "}
        {parts && <span key={parts} className={`${styles.barMeta} ${styles.tick}`}>{parts}</span>}
      </span>
      <Cluster gap={6} nowrap>
        <Button variant="ghost" size={size} disabled={d.busy} onClick={p.onAskDiscard}>Discard</Button>
        <Button size={size} loading={p.busy === "saving"} disabled={p.busy === "dismissing"} onClick={p.onSave}>Save changes</Button>
      </Cluster>
    </StickyBar>
  );
}

export function Dialogs({ p }: { p: SkillsViewProps }) {
  const d = useDerived(p);
  const ready = p.state === "ready";
  const dismissing = p.busy === "dismissing";
  return (
    <>
      <Modal
        open={ready && (p.confirm === "leave" || p.confirm === "discard")}
        onClose={p.onCancelConfirm}
        title={p.confirm === "leave" ? "Leave without saving?" : "Discard your changes?"}
        description="Your unsaved changes will be lost. Your saved skills and the suggestions stay as they are."
        data-testid="skills-leave-dialog"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={p.onCancelConfirm} data-autofocus>Keep editing</Button>
            <Button variant="destructive" size="sm" onClick={p.onConfirm}>{p.confirm === "leave" ? "Leave page" : "Discard changes"}</Button>
          </>
        }
      />
      <Modal
        open={ready && p.confirm === "dismiss"}
        onClose={() => { if (!dismissing) p.onCancelConfirm(); }}
        dismissible={!dismissing}
        busy={dismissing}
        title="Dismiss these suggestions?"
        description={`The ${plural(d.visible.length, "skill", "skills")} found in your CV will be deleted. Your profile stays as it is, and you can find skills again later.`}
        data-testid="skills-dismiss-dialog"
        footer={
          <>
            <Button variant="secondary" size="sm" disabled={dismissing} onClick={p.onCancelConfirm} data-autofocus>Keep suggestions</Button>
            <Button variant="destructive" size="sm" loading={dismissing} onClick={p.onConfirm}>Dismiss suggestions</Button>
          </>
        }
      >
        {p.error === "dismiss-failed" && (
          <div className={styles.dialogBody}>
            <Alert tone="error" data-testid="skills-dismiss-error">Couldn't dismiss the suggestions. They are still here.</Alert>
          </div>
        )}
      </Modal>
    </>
  );
}

/**
 * A region that scrolls inside the space it is given when its content is taller. Its height is a whole number of rows and
 * scrolling snaps to rows (skills.module.css), so no row is cut at rest. The themed scrollbar has its own gutter outside the
 * chips. The region is focusable, so the keyboard scrolls it; items are buttons, so Tab reaches the last one.
 */
export function ScrollArea({ label, testId = "skills-scroll", flush, children }: {
  label: string; testId?: string; flush?: boolean; children: ReactNode;
}) {
  return (
    <div className={styles.scrollWrap} data-flush={flush || undefined}>
      <div className={styles.scroll} role="region" aria-label={label} tabIndex={0} data-testid={testId}>
        {children}
      </div>
    </div>
  );
}
