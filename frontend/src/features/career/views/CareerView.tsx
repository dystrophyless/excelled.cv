import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router";
import { StudentLayout } from "@/app/layouts";
import { Icon } from "@/components/icons";
import { Stack, StickyBar } from "@/components/layout";
import {
  Alert, BackLink, Button, Card, ChoiceCard, ChoiceCardGroup, Container, EmptyState, PageHeader, Skeleton, TextLink, ThinkingLoader, Tray,
} from "@/components/ui";
import { useCompact } from "@/features/skills/views/parts";
import { MAX_PICKS, NOT_SURE, isStale, needsNudge, resetText, type Answers, type CareerData, type LoadState } from "../model";
import { DirectionTray, PERCENT_HELP, StatusTray, type DirectionRoutes } from "./parts";
import styles from "./career.module.css";

/** What the page shows: the answer (S2), the question (S1, first visit) or the question with the saved answers (S3, `?answers=edit`) */
export type CareerScreen = "result" | "ask" | "change";

export type CareerViewProps = {
  load: LoadState;
  data?: CareerData;
  screen: CareerScreen;
  /** The tiles as the student has them now (S1 / S3) */
  draft: Answers;
  onDraft: (next: Answers) => void;
  /** Get / Update pressed with nothing picked */
  error: boolean;
  /** A request (run or save) is on its way */
  starting?: boolean;
  /** "run" = Get my directions / Update my directions; "save" = Save answers (the limit is reached) */
  onSubmit: (mode: "run" | "save") => void;
  /** Update / Try again in the status tray */
  onUpdate: () => void;
  onRetryLoad?: () => void;
  routes: DirectionRoutes & { result: string; change: string; createProfile: string; projects: string; skills: string };
};

/**
 * /app/career, version 2 (proposal-ux.md). Two screens and one edit of the first:
 *   ask     "What kind of work would you enjoy?" — Wizard step recipe, one step, no Stepper.
 *   result  at most 3 directions as equal trays: why, evidence (picked / done / related), openings — Detail (own profile) AI result.
 *   change  the question again, prefilled with the saved answers.
 * No dialog, toggle, saved list, search or mode switch.
 */
export function CareerView(p: CareerViewProps) {
  const d = p.data;
  const heading = useRef<HTMLHeadingElement>(null);

  // announcements outside aria-busy. Every terminal outcome of a run is handled once per run id: a run that ends well says so and moves focus
  // to "Your directions"; one that fails or is unavailable says so on the screen that shows it (S1 for a first run, S2 for an update).
  // While the edit (S3) is open the outcome waits. Derived during render, so no state is set from an effect.
  const [said, setSaid] = useState({ text: "", focus: 0 });
  const [seen, setSeen] = useState<{ running: boolean; id: string | null } | null>(null);
  const [owed, setOwed] = useState<string | null>(null);
  const [handled, setHandled] = useState<string | null>(null);
  const running = Boolean(d?.run.running);
  const runId = d?.run.id ?? null;
  const hasResult = Boolean(d?.result);
  const problem = d?.run.problem ?? null;
  if (d && (!seen || seen.running !== running || seen.id !== runId)) {
    setSeen({ running, id: runId });
    if (seen && running && !seen.running) setSaid((x) => ({ ...x, text: hasResult ? "Updating your directions." : "Getting your directions." }));
    if (seen && !running && seen.running && handled !== seen.id) setOwed(seen.id);
  }
  if (owed && !running && p.screen !== "change" && handled !== owed) {
    setHandled(owed);
    setOwed(null);
    if (problem === "failed") setSaid((x) => ({ ...x, text: hasResult ? "Update failed." : "Couldn't get your directions." }));
    else if (problem === "unavailable") setSaid((x) => ({ ...x, text: hasResult ? "Updating isn't available right now." : "Career directions aren't available right now." }));
    else setSaid((x) => ({ text: "Directions ready.", focus: x.focus + 1 }));
  }
  useEffect(() => {
    if (said.focus === 0) return;
    const frame = requestAnimationFrame(() => heading.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [said.focus]);

  return (
    <StudentLayout>
      <p className="sr-only" role="status" data-testid="career-said">{said.text}</p>
      <span id={PERCENT_HELP} className="sr-only">Match percent from the skills on your profile</span>
      {p.load === "loading" && <Loading />}
      {p.load === "error" && <LoadError onRetry={p.onRetryLoad} />}
      {p.load === "ready" && d && !d.hasProfile && <NoProfile href={p.routes.createProfile} />}
      {p.load === "ready" && d && d.hasProfile && p.screen === "result" && <Result p={p} d={d} heading={heading} />}
      {p.load === "ready" && d && d.hasProfile && p.screen !== "result" && <Ask p={p} d={d} change={p.screen === "change"} />}
    </StudentLayout>
  );
}

/* ── S2 Result ───────────────────────────────────────────────────────────────────────────────────── */

function Result({ p, d, heading }: { p: CareerViewProps; d: CareerData; heading: RefObject<HTMLHeadingElement | null> }) {
  const navigate = useNavigate();
  const compact = useCompact();
  const r = d.result;
  const size = compact ? "md" : "sm";
  const dirs = r?.directions ?? [];
  const empty = dirs.length === 0;
  const busy = d.run.running || Boolean(p.starting);
  const change = () => navigate(p.routes.change);
  // the status tray exists when something is old, a run is going, or the last update failed or is unavailable (whether or not the result is old)
  const status = r && (isStale(r) || busy || d.run.problem) ? <StatusTray stale={r.stale} run={d.run} starting={p.starting} compact={compact} onUpdate={p.onUpdate} /> : null;
  // one primary per screen: when the tray offers Update / Try again, Change answers steps down (it stays primary with no tray or no action in it)
  const trayAction = status !== null && (d.run.running || !(d.run.problem === "unavailable" || d.run.limitAt));
  const notSure = Boolean(d.answers?.notSure);

  return (
    <Container>
      <PageHeader
        title="Career"
        description={compact && !empty
          ? (busy
            ? <span className={styles.disabledLink} aria-disabled="true" data-testid="change-answers">Change answers</span>
            : <TextLink to={p.routes.change} data-testid="change-answers">Change answers</TextLink>)
          : undefined}
        actions={!compact && !empty ? <Button variant="secondary" size="sm" disabled={busy} onClick={change} data-testid="change-answers">Change answers</Button> : undefined}
      />
      <Stack gap={16}>
        {status}
        <h2 className="sr-only" ref={heading} tabIndex={-1}>Your directions</h2>
        {empty ? (
          <div className={styles.narrow}>
            <Card padding="lg">
              <EmptyState
                icon={<Icon name="match" size={20} />}
                title={notSure ? "Your profile doesn't point anywhere yet" : "No direction fits clearly yet"}
                description="Pick the work you'd enjoy, or add a project that shows what you did."
                actions={
                  <>
                    <Button variant={trayAction ? "secondary" : "primary"} size={size} disabled={busy} onClick={change} data-testid="empty-change">Change answers</Button>
                    <Button variant="secondary" size={size} icon={<Icon name="project" />} onClick={() => navigate(p.routes.projects)}>Add a project</Button>
                  </>
                }
                data-testid="career-empty"
              />
            </Card>
          </div>
        ) : (
          <>
            <div className={styles.row} data-count={dirs.length} aria-busy={d.run.running ? true : undefined} data-testid="career-directions">
              {dirs.map((x) => <DirectionTray key={x.id} d={x} routes={p.routes} />)}
            </div>
            {r && !busy && needsNudge(r) && (
              <Card padding="md" data-testid="career-nudge">
                <div className={styles.nudge}>
                  <p className={styles.nudgeText}>Add a project or skills to get directions backed by your work.</p>
                  <div className={styles.buttons}>
                    <Button variant="secondary" size={size} icon={<Icon name="project" />} onClick={() => navigate(p.routes.projects)}>Add a project</Button>
                    <Button variant="secondary" size={size} icon={<Icon name="skill" />} onClick={() => navigate(p.routes.skills)}>Add skills</Button>
                  </div>
                </div>
              </Card>
            )}
          </>
        )}
      </Stack>
    </Container>
  );
}

/* ── S1 Ask / S3 Change answers ──────────────────────────────────────────────────────────────────── */

const QUESTION = "What kind of work would you enjoy?";

function Ask({ p, d, change }: { p: CareerViewProps; d: CareerData; change: boolean }) {
  const compact = useCompact();
  const { draft, error } = p;
  const picked = draft.kinds.length;
  const full = picked >= MAX_PICKS;

  // an empty Continue moves focus to the first card, as for any invalid field
  useEffect(() => {
    if (error) document.querySelector<HTMLInputElement>('input[name="kinds"]')?.focus();
  }, [error]);

  if (d.run.running && !d.result) {
    return (
      <Container width="content">
        <PageHeader title="Career" />
        <Tray padding="lg" header="Your directions" aria-busy="true" data-testid="career-running">
          <div className={styles.runBody}>
            <ThinkingLoader phases={["Reading your profile", "Choosing directions"]} />
            <p className={styles.runText}>This usually takes about a minute. You can leave this page.</p>
          </div>
        </Tray>
      </Container>
    );
  }

  const limit = change ? d.run.limitAt : null;
  const mode: "run" | "save" = limit ? "save" : "run";
  const label = change ? (limit ? "Save answers" : "Update my directions") : "Get my directions";
  const failed = !change && d.run.problem === "failed";
  const unavailable = !change && d.run.problem === "unavailable";
  const submit = (
    <Button size={compact ? "md" : "sm"} loading={p.starting} disabled={d.run.running} onClick={() => p.onSubmit(mode)} data-testid="career-submit">{failed ? "Try again" : label}</Button>
  );
  const count = draft.notSure ? "Not sure yet" : `${picked} of ${MAX_PICKS} picked${full ? " · Uncheck one to swap" : ""}`;
  const errorText = "Pick at least one, or choose Not sure yet";

  // the message that must stay in sight: the footer of the tray on desktop, the sticky bar on phones (Alert treatment)
  let notice: React.ReactNode = null;
  if (failed) notice = <Alert tone="error" className={styles.footAlert} title="Couldn't get your directions." action={submit} data-testid="career-failed" />;
  else if (unavailable) notice = <Alert tone="neutral" className={styles.footAlert} title="Career directions aren't available right now." data-testid="career-unavailable" />;
  // the group's own message is the one announced (role=alert, and the fieldset is described by it); this copy is only for the eye
  else if (compact && error) notice = <div aria-hidden="true"><Alert tone="error" className={styles.footAlert} title={errorText} data-testid="career-error" /></div>;
  else if (compact && limit) notice = <Alert tone="neutral" className={styles.footAlert} title={`You can update again ${resetText(limit)}.`} data-testid="career-limit" />;

  let footer: React.ReactNode;
  if (compact) footer = undefined;
  else if (notice) footer = notice;
  else if (limit) footer = <><p className={styles.footLine} data-testid="career-limit">You can update again {resetText(limit)}.</p>{submit}</>;
  else footer = <><span data-testid="pick-count">{count}</span>{submit}</>;

  const row = !failed && !unavailable;
  const toggle = (id: string, on: boolean) => p.onDraft({ kinds: on ? [...draft.kinds, id] : draft.kinds.filter((x) => x !== id), notSure: false });
  const notSureCard = (
    <ChoiceCard
      key={NOT_SURE}
      className={styles.notSure}
      value={NOT_SURE}
      label="Not sure yet"
      description="Go by my studies and profile"
      icon="help"
      checked={draft.notSure}
      onChange={(e) => p.onDraft({ kinds: [], notSure: e.target.checked })}
      data-testid="kind-not-sure"
    />
  );
  const cards = d.kinds.map((k) => {
    const on = draft.kinds.includes(k.id);
    return (
      <ChoiceCard
        key={k.id} value={k.id} label={k.label} description={k.description} icon={k.icon} checked={on}
        disabled={full && !on} onChange={(e) => toggle(k.id, e.target.checked)} data-testid={`kind-${k.id}`}
      />
    );
  });

  return (
    <Container width="content">
      <PageHeader
        eyebrow={change ? <BackLink to={p.routes.result}>Career</BackLink> : undefined}
        title={QUESTION}
        description="Pick up to 3. Your directions come from these and your profile."
      />
      <p className="sr-only" role="status" data-testid="cap-said">{full && !draft.notSure ? "3 picked. Uncheck one to swap." : ""}</p>
      <Tray padding="sm" footer={footer} data-testid="career-ask">
        <ChoiceCardGroup
          type="checkbox"
          name="kinds"
          legend={QUESTION}
          hideLegend
          size="md"
          columns={3}
          min={180}
          error={error ? errorText : undefined}
          data-testid="kinds"
        >
          {/* on phones "Not sure yet" comes first: it is the way out for someone who stops at the first screen */}
          {compact ? [notSureCard, ...cards] : [...cards, notSureCard]}
        </ChoiceCardGroup>
      </Tray>
      {compact && (notice || row) && (
        <StickyBar mobileOnly>
          <div className={styles.stickyStack}>
            {notice}
            {row && (
              <div className={styles.stickyRow}>
                <span className={styles.stickyCount}>{draft.notSure ? "Not sure yet" : `${picked} of ${MAX_PICKS}`}</span>
                {submit}
              </div>
            )}
          </div>
        </StickyBar>
      )}
    </Container>
  );
}

/* ── P0 No profile, loading, load error ──────────────────────────────────────────────────────────── */

function NoProfile({ href }: { href: string }) {
  const navigate = useNavigate();
  const compact = useCompact();
  return (
    <Container>
      <PageHeader title="Career" />
      <div className={styles.narrow}>
        <Card padding="lg">
          <EmptyState
            icon={<Icon name="profile" size={20} />}
            title="Create your profile to get career directions"
            description="It starts with your studies. Skills and projects can wait."
            actions={<Button size={compact ? "md" : "sm"} onClick={() => navigate(href)} data-testid="create-profile">Create profile</Button>}
            data-testid="career-no-profile"
          />
        </Card>
      </div>
    </Container>
  );
}

/** Three tray skeletons in the shape of the answer (one column on phones) */
function Loading() {
  return (
    <Container>
      <PageHeader title="Career" />
      <div className={styles.row} data-count="3" aria-busy="true" data-testid="career-loading">
        <span className="sr-only">Loading your career directions</span>
        {[0, 1, 2].map((i) => (
          <Tray key={i} stretch className={styles.dirTray} padding="lg" aria-hidden="true" footer={<Stack gap={8}><Skeleton width="45%" height={14} /><Skeleton height={36} /><Skeleton height={36} /></Stack>}>
            <Stack gap={16}>
              <Stack gap={8}><Skeleton width="70%" height={22} /><Skeleton width="90%" height={14} /></Stack>
              <Stack gap={6}><Skeleton height={14} /><Skeleton height={14} /><Skeleton width="60%" height={14} /></Stack>
              <Stack gap={10}><Skeleton width="80%" height={14} /><Skeleton width="65%" height={14} /></Stack>
            </Stack>
          </Tray>
        ))}
      </div>
    </Container>
  );
}

function LoadError({ onRetry }: { onRetry?: () => void }) {
  const compact = useCompact();
  return (
    <Container>
      <PageHeader title="Career" />
      <div className={styles.narrow}>
        <Card padding="lg">
          <EmptyState
            tone="error"
            title="Couldn't load your career directions"
            description="Check your connection and try again."
            actions={<Button variant="secondary" size={compact ? "md" : "sm"} icon={<Icon name="retry" />} onClick={onRetry}>Try again</Button>}
            data-testid="career-load-error"
          />
        </Card>
      </div>
    </Container>
  );
}
