import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { StudentLayout } from "@/app/layouts";
import { Stack } from "@/components/layout";
import { MatchBars, SkillChip } from "@/components/domain";
import { Icon } from "@/components/icons";
import { Avatar, Button, Card, Container, EmptyState, Modal, PageHeader, Skeleton, Tray } from "@/components/ui";
import type { MatchItem, MatchesState } from "../model";
import styles from "./matches.module.css";

/*
 * Matches page (010) — direction B as approved in round 3: a ranked index on the left (the percent is the first column,
 * titles only) and a reading pane on the right with everything needed to decide whether to open it. Below 1024 the index
 * is the page and a row opens the pane in a Modal. The order never changes while the page is open; a newer set is applied
 * only through "New matches ready". Presentational: selection and data come from the page.
 */

export type MatchesViewProps = {
  state: MatchesState;
  items?: MatchItem[];
  /** Selected opportunity id (kept in the address, so Back from the details restores it) */
  selectedId?: string | null;
  onSelect: (id: string) => void;
  /** Focus the selected row on mount (returning from the details, after Try again) */
  restoreFocus?: boolean;
  /** Opens the mobile pane on first render (prototype state) */
  initialOpen?: boolean;
  onRetry: () => void;
  retrying?: boolean;
  detailHref: (id: string) => string;
  browseHref: string;
  skillsHref: string;
  /** 012: the status tag of an opportunity the student applied to (shown in the pane footer beside "Open opportunity"), else nothing */
  applied?: (opportunityId: string) => ReactNode;
};

/** Rows are named by their visible text; this says what the number is (screen readers only). */
const PERCENT_HELP = "matches-percent-help";

export function MatchesView(p: MatchesViewProps) {
  const ready = p.state === "ready" && Boolean(p.items?.length);
  // `ready` with nothing in it is the same as no matches, never an error
  const message: MatchesState = p.state === "ready" ? "no-matches" : p.state;
  return (
    <StudentLayout>
      <Container>
        <PageHeader title="Your matches" />
        <span id={PERCENT_HELP} className="sr-only">Match percent from the skills on your profile</span>
        {p.state === "loading" ? <SplitSkeleton /> : ready ? <Split p={p} /> : <div className={styles.narrowColumn}><Message p={p} kind={message} /></div>}
      </Container>
    </StudentLayout>
  );
}

/* ── Ready ─────────────────────────────────────────────── */

function Split({ p }: { p: MatchesViewProps }) {
  const items = p.items!;
  const navigate = useNavigate();
  const item = items.find((x) => x.opportunity.id === p.selectedId) ?? items[0];
  const selectedRef = useRef(item.opportunity.id);
  useEffect(() => {
    selectedRef.current = item.opportunity.id;
  });
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const focusRow = (id: string) => rows.current.get(id)?.focus();

  const [open, setOpen] = useState(Boolean(p.initialOpen));
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  // a resize past 1024 closes the dialog (coming back below 1024 never reopens an old one) and puts focus on its row
  const narrow = useNarrow(() => {
    if (!openRef.current) return;
    setOpen(false);
    requestAnimationFrame(() => rows.current.get(selectedRef.current)?.focus());
  });

  // returning from the details or after Try again: focus on the selected row (once, after paint)
  const wantFocus = Boolean(p.restoreFocus);
  useEffect(() => {
    if (!wantFocus) return;
    const frame = requestAnimationFrame(() => rows.current.get(selectedRef.current)?.focus());
    return () => cancelAnimationFrame(frame);
  }, [wantFocus]);

  const onKey = (e: KeyboardEvent) => {
    if (narrow) return;
    // count from the focused row, not the last render's selection (fast repeated keys)
    const focusedId = (e.target as HTMLElement).closest("[data-id]")?.getAttribute("data-id");
    const i = Math.max(0, items.findIndex((x) => x.opportunity.id === (focusedId ?? item.opportunity.id)));
    const next = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const target = items[Math.max(0, Math.min(items.length - 1, next))];
    p.onSelect(target.opportunity.id);
    focusRow(target.opportunity.id);
  };

  const openDetails = () => navigate(p.detailHref(item.opportunity.id), { state: { focusHeading: true } });

  return (
    <div className={styles.split}>
      <Card padding="sm" className={styles.index}>
        <div
          role={narrow ? "list" : "tablist"}
          aria-orientation={narrow ? undefined : "vertical"}
          aria-label="Your matches, best first"
          className={styles.indexList}
          onKeyDown={onKey}
        >
          {items.map((x) => {
            const selected = x.opportunity.id === item.opportunity.id;
            const row = (
              <button
                key={x.opportunity.id}
                type="button"
                ref={(el) => { if (el) rows.current.set(x.opportunity.id, el); }}
                className={styles.indexRow}
                aria-describedby={PERCENT_HELP}
                {...(narrow
                  ? { "aria-haspopup": "dialog" as const }
                  : { role: "tab", id: `match-tab-${x.opportunity.id}`, "aria-selected": selected, "aria-controls": "match-panel", tabIndex: selected ? 0 : -1 })}
                onClick={() => { p.onSelect(x.opportunity.id); if (narrow) setOpen(true); }}
                data-selected={!narrow && selected ? "" : undefined}
                data-testid="match-row"
                data-id={x.opportunity.id}
              >
                <span className={styles.indexScore}>
                  <MatchBars score={x.match.percent ?? 0} />
                  <span className={styles.indexPercent} data-tier={tier(x.match.percent)} data-testid="match-percent" data-score={x.match.percent}>{x.match.percent}%</span>
                </span>
                <span className={styles.indexMain}>
                  <span className={styles.indexTitle}>{x.opportunity.title}</span>
                  <span className={styles.indexMeta}>{x.opportunity.company.name}</span>
                </span>
              </button>
            );
            return narrow ? <div role="listitem" key={x.opportunity.id}>{row}</div> : row;
          })}
        </div>
      </Card>

      {!narrow && (
        <div className={styles.pane}>
          <Tray size="lg" padding="lg" data-testid="match-pane" role="tabpanel" tabIndex={0} id="match-panel"
            aria-labelledby={`match-tab-${item.opportunity.id}`} className={styles.panel}
            header={<PaneHeader item={item} />}
            footer={
              <div className={styles.footerStack}>
                <WhyBlock item={item} className={styles.whyStrip} />
                <div className={styles.footerRow}><Deadline item={item} /><span className={styles.footerActions}>{p.applied?.(item.opportunity.id)}<Button size="sm" onClick={openDetails} data-testid="open-match">Open opportunity</Button></span></div>
              </div>
            }
          >
            <PaneBody item={item} />
          </Tray>
        </div>
      )}

      {narrow && (
        <Modal open={open} onClose={() => setOpen(false)} title={item.opportunity.title} size="lg"
          footer={<>{p.applied?.(item.opportunity.id)}<Button onClick={openDetails} data-testid="open-match">Open opportunity</Button></>}
        >
          <Stack gap={16}>
            <PaneHeader item={item} />
            <PaneBody item={item} hideTitle />
            <WhyBlock item={item} className={styles.whyBox} />
            <Deadline item={item} />
          </Stack>
        </Modal>
      )}
    </div>
  );
}

/** Index percent grading: strong matches carry ink, the tail recedes. */
const tier = (percent: number | null) => ((percent ?? 0) >= 75 ? "high" : (percent ?? 0) >= 50 ? "mid" : "low");

function PaneHeader({ item }: { item: MatchItem }) {
  return (
    <span className={styles.paneHead}>
      <Avatar name={item.opportunity.company.name} shape="square" size="sm" />
      <span className={styles.paneCompany}>{item.opportunity.company.name}</span>
    </span>
  );
}

/** The white card: the vacancy (title, facts, percent) and the skill lines. The reason sits outside it (WhyBlock). */
function PaneBody({ item, hideTitle }: { item: MatchItem; hideTitle?: boolean }) {
  return (
    <article className={styles.paneBody} data-id={item.opportunity.id}>
      <div className={styles.focusTop}>
        <Stack gap={6}>
          {!hideTitle && <h2 className={styles.paneTitle}>{item.opportunity.title}</h2>}
          <p className={styles.facts}>
            {[item.typeLabel, item.place].filter(Boolean).map((t) => <span key={t}>{t}</span>)}
            {item.salary && <span>{item.salary}</span>}
          </p>
        </Stack>
        <span className={styles.bigPercent} data-testid="pane-percent" data-score={item.match.percent}>
          <span className={styles.bigNumber}>{item.match.percent}%</span>
          <span className={styles.bigLabel}>match</span>
        </span>
      </div>
      <SkillLines item={item} />
    </article>
  );
}

/** The reason as its own strip on the grey tray (Modal: a tray-grey block), led by the match icon. */
function WhyBlock({ item, className }: { item: MatchItem; className?: string }) {
  return (
    <section className={[styles.why, className].filter(Boolean).join(" ")} aria-labelledby={`why-${item.opportunity.id}`} data-testid="match-why">
      <h3 className={styles.whyLabel} id={`why-${item.opportunity.id}`}><Icon name="match" size={14} />Why it matches</h3>
      <p className={styles.paneReason} data-testid="match-reason" data-source={item.aiReason ? "ai" : "skills"}>{item.reason}</p>
    </section>
  );
}

/** Required + nice-to-have skills in two labelled lines; nice-to-have chips are the lighter ones. */
function SkillLines({ item }: { item: MatchItem }) {
  const r = item.match.required ?? { have: [], lack: [] };
  const n = item.match.nice ?? { have: [], lack: [] };
  const have = [...r.have.map((s) => ({ s, nice: false })), ...n.have.map((s) => ({ s, nice: true }))];
  const lack = [...r.lack.map((s) => ({ s, nice: false })), ...n.lack.map((s) => ({ s, nice: true }))];
  return (
    <dl className={styles.skillLines} data-testid="skill-lines">
      {have.length > 0 && (
        <div className={styles.skillLine}>
          <dt>On your profile</dt>
          <dd className={styles.chips}>{have.map(({ s, nice }) => <SkillChip key={s} name={s} state="matched" nice={nice} />)}</dd>
        </div>
      )}
      {lack.length > 0 && (
        <div className={styles.skillLine}>
          <dt>Not on your profile</dt>
          <dd className={styles.chips}>{lack.map(({ s, nice }) => <SkillChip key={s} name={s} state="missing" nice={nice} />)}</dd>
        </div>
      )}
    </dl>
  );
}

function Deadline({ item }: { item: MatchItem }) {
  return (
    <span className={styles.deadline} data-soon={item.deadline.soon || undefined}>
      <Icon name={item.deadline.soon ? "interview" : "deadline"} size={14} />
      {item.deadline.label}
    </span>
  );
}

/* ── Other states ──────────────────────────────────────── */

function Message({ p, kind }: { p: MatchesViewProps; kind: MatchesState }) {
  const navigate = useNavigate();
  const browse = (variant: "primary" | "ghost") => (
    <Button variant={variant} onClick={() => navigate(p.browseHref)}>Browse all opportunities</Button>
  );
  const body =
    kind === "no-skills" ? (
      <EmptyState icon={<Icon name="skill" size={20} />} title="Add your skills to see your matches"
        actions={<>{browse("ghost")}<Button onClick={() => navigate(p.skillsHref)}>Add skills</Button></>} data-testid="matches-no-skills" />
    ) : kind === "no-matches" ? (
      <EmptyState icon={<Icon name="match" size={20} />} title="No matches from your skills right now"
        actions={<><Button variant="ghost" onClick={() => navigate(p.skillsHref)}>Review your skills</Button>{browse("primary")}</>} data-testid="matches-none" />
    ) : (
      <EmptyState tone="error" title="Couldn't load your matches"
        actions={<Button variant="secondary" icon={<Icon name="retry" />} loading={p.retrying} onClick={() => !p.retrying && p.onRetry()}>Try again</Button>}
        data-testid="matches-error" />
    );
  return <Card padding="lg">{body}</Card>;
}

function SplitSkeleton() {
  return (
    <div className={styles.split} aria-busy="true" data-testid="matches-loading">
      <span className="sr-only">Loading your matches</span>
      <Card padding="sm" className={styles.index} aria-hidden="true">
        <div className={styles.indexList}>
          {[70, 56, 64, 48, 60, 52].map((w, i) => (
            <div key={i} className={styles.indexRow} data-skeleton="">
              <span className={styles.indexScore}><Skeleton width={12} height={12} /><span className={styles.indexPercent}><Skeleton width={32} height={16} /></span></span>
              <span className={styles.indexMain}><Skeleton width={`${w}%`} height={14} /><Skeleton width="40%" height={13} /></span>
            </div>
          ))}
        </div>
      </Card>
      <div className={styles.pane} aria-hidden="true">
        <Tray size="lg" padding="lg" header={<Skeleton width={160} height={20} />}
          footer={
            <div className={styles.footerStack}>
              <div className={`${styles.why} ${styles.whyStrip}`}><Skeleton width={110} height={14} /><Skeleton width="85%" height={18} /></div>
              <div className={styles.footerRow}><Skeleton width={110} height={14} /><Skeleton width={140} height={32} radius={10} /></div>
            </div>
          }
        >
          <Stack gap={16}><Skeleton width="60%" height={28} /><Skeleton width="50%" height={14} /><Skeleton width="55%" height={26} /><Skeleton width="40%" height={26} /></Stack>
        </Tray>
      </div>
    </div>
  );
}

/** True below the lg breakpoint (1024). `onChange` runs when it flips. */
function useNarrow(onChange?: () => void): boolean {
  const query = "(max-width: 1023.98px)";
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  });
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => { setNarrow(mq.matches); cb.current?.(); };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}
