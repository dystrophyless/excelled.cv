import { useEffect, useRef, useState, type ReactNode } from "react";
import { StudentLayout } from "@/app/layouts";
import { PageBody, Section, Stack } from "@/components/layout";
import { Icon } from "@/components/icons";
import { Alert, BackLink, Button, Card, Container, EmptyState, PageHeader, Skeleton, Tag, ThinkingLoader, Tray } from "@/components/ui";
import type { Option } from "@/features/profiles/model";
import { useCompact } from "@/features/skills/views/parts";
import {
  formatAt, lastProblem, shownSteps,
  type AnalysisData, type AnalysisLoadState, type AnalysisNotice, type AnalysisSection, type ShownStep,
} from "../model";
import {
  IncompletePanel, IntroPanel, NoFields, ReadinessReadout, RunningPanel, SendFoot, StepRow, StrengthRow, labelOf,
} from "./parts";
import styles from "./analysis.module.css";

/** Steps shown before "Show {n} more" (the Start here step counts) */
const VISIBLE_STEPS = 5;

export type ProfileAnalysisViewProps = {
  state: AnalysisLoadState;
  data?: AnalysisData;
  fields: Option[];
  /** Saved skills now (GET /student/skills): a skill step reads "added to Skills" once it is there */
  skills: string[];
  /** Sections saved from a step since this analysis (kept for the session; the real page reads `?edited=` on return) */
  edited: AnalysisSection[];
  notice?: AnalysisNotice;
  starting?: boolean;
  /** Returning from Edit profile or Skills: the step to scroll to and focus */
  focusStep?: string | null;
  routes: { profile: string; signIn: string; skills: string; chooseFields: string };
  onAnalyze: () => void;
  onEdit: (step: ShownStep) => void;
  onReview: (step: ShownStep) => void;
  /**
   * Edit profile at the projects section, returning to the analysis. `source` is the element to focus on return:
   * "req-project" (checklist row), "note-{field}" (one blank field note) or "notes" (the shared action of 2+ blank notes).
   */
  onEditProjects: (source: string) => void;
  /** 015: Edit profile at Work experience, returning to the analysis; the readiness row offers it beside "Add a project" (same `source` rule) */
  onEditExperience?: (source: string) => void;
  onHide: (step: ShownStep) => void;
  /** Opens the AI questions of a step ("Answer AI questions"); the step offers it only when it has questions */
  onRefine?: (step: ShownStep) => void;
  onShowHidden: () => void;
  onGoTo: (to: string) => void;
  onRetryLoad?: () => void;
};

/**
 * S2 — /app/profile/analysis, round 5 (only text that changes what the student does). Detail (own profile), one column at content width.
 *
 *   Status tray   "AI feedback on your profile" (the only AI marker): [one recovery message] · what the profile shows per
 *                 field · footer only when something can be sent: Analyze / Update analysis / Try again
 *   Start here    the first open step, with its real edit
 *   More to improve   the other steps: profile fixes, then skills; each can be hidden as inaccurate (no run spent)
 *   What already works   quiet
 * Below 1024 the same order; the send button takes the full width.
 */
export function ProfileAnalysisView(p: ProfileAnalysisViewProps) {
  const compact = useCompact();
  return (
    <StudentLayout>
      <Container width="content">
        <PageHeader eyebrow={<BackLink to={p.routes.profile} className={styles.backLink}>My profile</BackLink>} title="Profile analysis" />
        <PageBody>
          {p.state === "loading" && <LoadingBody />}
          {p.state === "error" && (
            <Card>
              <EmptyState
                tone="error"
                title="Couldn't load your profile analysis"
                actions={<Button variant="secondary" size={compact ? "md" : "sm"} icon={<Icon name="retry" />} onClick={p.onRetryLoad}>Try again</Button>}
                data-testid="analysis-load-error"
              />
            </Card>
          )}
          {p.state === "session-ended" && (
            <Card>
              <EmptyState
                title="Your session ended"
                icon={<Icon name="lock" size={20} />}
                actions={<Button size={compact ? "md" : "sm"} onClick={() => p.onGoTo(p.routes.signIn)}>Sign in</Button>}
                data-testid="analysis-session-ended"
              />
            </Card>
          )}
          {p.state === "ready" && p.data && <ReadyBody p={p} data={p.data} compact={compact} />}
        </PageBody>
      </Container>
    </StudentLayout>
  );
}

function ReadyBody({ p, data: d, compact }: { p: ProfileAnalysisViewProps; data: AnalysisData; compact: boolean }) {
  const a = d.complete ? d.analysis : null;
  const running = d.run.running;
  const problem = lastProblem(d);
  // research R14: no key = no action; a provider refusal (problem "unavailable") keeps Try again
  const noKey = !d.run.available;
  const limit = d.run.remaining <= 0;
  const busy = p.notice === "busy";
  const needsRun = !a || a.outOfDate;
  const fieldNames = d.fields.map((f) => labelOf(p.fields, f));
  const notes = a?.notes ?? [];
  // R5: an analysis can still show stored notes after all fields have been removed.
  const noNotes = d.fields.length === 0 && notes.length === 0;

  const headingRef = useRef<HTMLHeadingElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState("");
  const [expanded, setExpanded] = useState(false);

  // Announce progress and completion outside aria-busy; when the send button disappears, focus goes to the heading
  const prev = useRef<{ running: boolean; madeAt: string | null } | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = { running: Boolean(running), madeAt: a?.madeAt ?? null };
    if (!before) return;
    if (running && !before.running) setSaid(a ? "Updating your analysis." : "Analyzing your profile.");
    if (!running && before.running) {
      if (a && a.madeAt !== before.madeAt) {
        setSaid(before.madeAt ? "Analysis updated." : "Analysis ready.");
        headingRef.current?.focus();
      } else if (problem === "failed") setSaid(a ? "Update failed." : "Analysis failed.");
    }
  }, [running, a, problem]);

  // Back from Edit profile or Skills: the step is in view and focused
  useEffect(() => {
    if (!p.focusStep) return;
    // a step, a checklist row (`req-...`) or a field note (`note-...`); when that element is gone (the checklist is complete), the tray heading
    const el = document.getElementById(`step-${p.focusStep}`) ?? document.getElementById(p.focusStep);
    if (!el) { headingRef.current?.focus(); return; }
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  }, [p.focusStep]);

  // A hidden step leaves: focus goes to the step that took its place, or to "Show again"
  const hiddenAt = useRef<number | null>(null);
  const steps: ShownStep[] = a ? shownSteps(a, p.skills, p.edited, noNotes) : [];
  const start = steps.find((s) => s.state === "open") ?? null;
  useEffect(() => {
    const at = hiddenAt.current;
    if (at === null) return;
    hiddenAt.current = null;
    const rows = listRef.current?.querySelectorAll<HTMLElement>("[data-testid=analysis-step]") ?? [];
    (rows[Math.min(at, rows.length - 1)] ?? listRef.current?.querySelector<HTMLElement>("[data-show-hidden]"))?.focus();
  }, [steps.length]);
  const hide = (s: ShownStep) => { hiddenAt.current = steps.findIndex((x) => x.id === s.id); p.onHide(s); };

  const live = <p className="sr-only" role="status" data-testid="analysis-said">{said}</p>;
  const heading = (end?: ReactNode) => (
    <>
      <h2 className={styles.trayLabel} ref={headingRef} tabIndex={-1}><Icon name="analysis" size={14} />AI feedback on your profile</h2>
      {end && <span className={styles.headEnd}>{end}</span>}
    </>
  );

  if (!d.complete) {
    return (
      <>
        {live}
        <Tray data-testid="analysis-overview" data-mode="incomplete" header={heading()}>
          <IncompletePanel
            count={d.skillsCount}
            projectsCount={d.projectsCount}
            experiencesCount={d.experiencesCount}
            hasSaved={d.hasSaved}
            compact={compact}
            onAddSkills={() => p.onGoTo(p.routes.skills)}
            onAddProject={() => p.onEditProjects("req-project")}
            onAddExperience={p.onEditExperience && (() => p.onEditExperience!("req-project"))}
          />
        </Tray>
      </>
    );
  }

  /* One short recovery message at the top; the earlier result stays beneath it. Precedence: research R14 (the limit wins over a failure; this tab's busy refusal is the newest event). */
  let alert: ReactNode = null;
  if (!running) {
    if (noKey) alert = <Alert tone="neutral" title="Analysis isn't available right now." data-testid="analysis-unavailable" />;
    else if (limit && (needsRun || problem)) {
      alert = (
        <Alert tone="neutral" title={`You can ${a ? "update" : "analyze"} again ${d.run.resetsAt ? formatAt(d.run.resetsAt) : "within 24 hours"}.`} data-testid="analysis-limit" />
      );
    } else if (busy) alert = <Alert tone="neutral" title="Too many analyses are running. Try again in a minute." data-testid="analysis-busy" />;
    else if (problem === "failed") alert = <Alert tone="error" title={a ? "Update failed." : "Analysis failed."} data-testid="analysis-failed" />;
    else if (problem === "unavailable") alert = <Alert tone="neutral" title="Analysis isn't available right now." data-testid="analysis-unavailable" />;
  }

  /* The footer exists only when there is something to send. */
  const retry = busy || problem !== null;
  const footer = !running && !noKey && !limit && needsRun ? (
    <SendFoot
      ref={sendRef}
      button={retry ? "Try again" : a ? "Update analysis" : "Analyze profile"}
      onClick={p.onAnalyze}
      loading={p.starting}
      compact={compact}
    />
  ) : undefined;

  const headerEnd = running && a
    ? <ThinkingLoader size="sm" phases={["Updating"]} />
    : a?.outOfDate ? <Tag tone="warning" data-testid="analysis-out-of-date">Out of date</Tag> : undefined;

  let body: ReactNode;
  if (running && !a) body = <RunningPanel running={running} serverNow={d.now} />;
  else if (!a) body = <IntroPanel fieldNames={fieldNames} />;
  else if (noNotes) body = <NoFields onChoose={() => p.onGoTo(p.routes.chooseFields)} />;
  else body = <ReadinessReadout notes={notes} fields={p.fields} onEditProjects={p.onEditProjects} />;

  const overview = (
    <Tray
      data-testid="analysis-overview"
      data-mode={running ? "running" : !a ? "intro" : a.outOfDate ? "out-of-date" : "current"}
      aria-busy={running ? true : undefined}
      header={heading(headerEnd)}
      footer={footer}
    >
      <div className={styles.cardStack}>
        {alert}
        {body}
      </div>
    </Tray>
  );

  if (!a) return <>{live}{overview}</>;

  const rest = steps.filter((s) => s !== start);
  // Revision 18: five visible steps show (Start here + four); any further ones wait behind one list-level button
  const firstShown = start ? VISIBLE_STEPS - 1 : VISIBLE_STEPS;
  const extra = Math.max(0, rest.length - firstShown);
  const hiddenCount = a.hidden.length;
  // only on phones, where the Update button has scrolled away; on desktop it is in view above
  const canUpdate = compact && a.outOfDate && !running && !limit && !noKey;
  const goToUpdate = canUpdate ? (
    <Button variant="ghost" size={compact ? "md" : "sm"} icon={<Icon name="arrowRight" />} onClick={() => {
      sendRef.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      sendRef.current?.focus({ preventScroll: true });
    }}>Go to update</Button>
  ) : undefined;
  const row = (s: ShownStep) => (
    <StepRow key={s.id} step={s} onEdit={p.onEdit} onReview={p.onReview} onHide={hide}
      onRefine={p.onRefine} level={3} />
  );

  return (
    <Stack gap={32}>
      {live}
      {overview}
      <div ref={listRef} className={styles.steps} aria-busy={running ? true : undefined}>
        {start && (
          <Section title="Start here" actions={goToUpdate} data-testid="analysis-start">
            <Card padding={compact ? "md" : "lg"} className={styles.startCard}>
              <ul className={styles.rows}>{row(start)}</ul>
            </Card>
          </Section>
        )}
        {(rest.length > 0 || hiddenCount > 0) && (
          <Section title={start ? "More to improve" : "Your steps"} actions={start ? undefined : goToUpdate} data-testid="analysis-steps">
            <Card padding={compact ? "md" : "lg"}>
              <div className={styles.groups}>
                {rest.length > 0 && <ul className={styles.rows}>{(expanded ? rest : rest.slice(0, firstShown)).map(row)}</ul>}
                {extra > 0 && (
                  <div>
                    <Button
                      variant="ghost"
                      size={compact ? "md" : "sm"}
                      aria-expanded={expanded}
                      data-testid="analysis-show-more"
                      onClick={() => setExpanded((v) => !v)}
                    >{expanded ? "Show fewer" : `Show ${extra} more`}</Button>
                  </div>
                )}
                {hiddenCount > 0 && (
                  <p className={styles.hiddenLine} data-testid="analysis-hidden">
                    {hiddenCount} hidden
                    <Button variant="ghost" size={compact ? "md" : "sm"} data-show-hidden="" onClick={p.onShowHidden}>Show again</Button>
                  </p>
                )}
              </div>
            </Card>
          </Section>
        )}
      </div>
      {a.strengths.length > 0 && (
        <Section title="What already works" data-testid="analysis-strengths">
          <Card padding={compact ? "md" : "lg"}>
            <ul className={styles.rows}>{a.strengths.map((s, i) => <StrengthRow key={i} item={s} />)}</ul>
          </Card>
        </Section>
      )}
    </Stack>
  );
}


function LoadingBody() {
  return (
    <Stack gap={32} aria-busy="true" data-testid="analysis-loading">
      <Tray header={<span className={styles.trayLabel}><Icon name="analysis" size={14} />AI feedback on your profile</span>} footer={<Skeleton width={220} height={12} />}>
        <div className={styles.cardStack} aria-hidden="true">
          <Skeleton height={14} width="85%" />
          {[0, 1].map((i) => (
            <div key={i} className={styles.readRow}>
              <Skeleton width={110} height={14} />
              <span className={styles.skeletonLines}><Skeleton height={14} /><Skeleton height={14} width="60%" /></span>
            </div>
          ))}
        </div>
      </Tray>
      <Card padding="lg" aria-hidden="true">
        <div className={styles.panel}>
          <Skeleton width={40} height={40} radius="var(--radius-control)" />
          <span className={`${styles.skeletonLines} ${styles.panelText}`}><Skeleton width="60%" height={14} /><Skeleton width="90%" height={12} /><Skeleton width={120} height={32} radius="var(--radius-control-sm)" /></span>
        </div>
      </Card>
    </Stack>
  );
}
