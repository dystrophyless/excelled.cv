import { Link } from "react-router";
import { MatchBars } from "@/components/domain";
import { Icon } from "@/components/icons";
import { Button, TextLink, ThinkingLoader, Tray } from "@/components/ui";
import { hasFieldLink, resetText, staleTitle, tier, type CareerData, type Direction, type Openings as OpeningsData, type Evidence, type OpeningItem, type Stale } from "../model";
import styles from "./career.module.css";

export const PERCENT_HELP = "career-percent-help";

export type DirectionRoutes = {
  /** a posting; Back returns to the same direction */
  opening: (id: string, directionId: string) => string;
  field: (value: string) => string;
};

/* ── Evidence: three markers (pattern extension of patterns §17) ───────────────────────────────── */

/** ✓ done (success check) · ○ related (muted ring) · ♡ picked (muted heart). The lead-in names the source; the quote is the student's own. */
function Marker({ kind }: { kind: Evidence["kind"] }) {
  return (
    <span className={styles.mark} aria-hidden="true">
      {kind === "done" ? <Icon name="check" size={16} /> : kind === "picked" ? <Icon name="picked" size={16} /> : <Icon name="related" size={16} />}
    </span>
  );
}

export function EvidenceList({ items }: { items: Evidence[] }) {
  return (
    <ul className={styles.evidence} data-testid="direction-evidence">
      {items.map((e, i) => {
        // a short related item (Skill "Figma") sits on one line; picked and quoted items keep the lead-in and the quote apart
        const inline = e.kind === "related" && e.label.length + e.quote.length <= 28;
        return (
          <li key={i} className={styles.ev} data-kind={e.kind} data-source={e.source} data-testid="evidence-item">
            <Marker kind={e.kind} />
            <span className={styles.evText} data-inline={inline || undefined}>
              <span className={styles.evLead}>
                {e.kind === "done" && <span className="sr-only">Done: </span>}
                {e.kind === "related" && <span className="sr-only">Related: </span>}
                {e.label}
              </span>
              <span className={styles.evQuote}>“{e.quote}”</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/* ── Openings: the tray footer, a separate section ─────────────────────────────────────────────── */

function OpeningRow({ item, href }: { item: OpeningItem; href: string }) {
  return (
    <li>
      <Link to={href} className={styles.opening} aria-describedby={item.percent === null ? undefined : PERCENT_HELP} data-testid="opening-row" data-id={item.id}>
        <span className={styles.openingMain}>
          <span className={styles.openingTitle}>{item.title}</span>
          <span className={styles.openingMeta}>{item.company} · {item.typeLabel}</span>
        </span>
        {item.percent !== null && (
          <span className={styles.score}>
            <MatchBars score={item.percent} />
            <span className={styles.percent} data-tier={tier(item.percent)} data-testid="match-percent" data-score={item.percent}>{item.percent}%</span>
          </span>
        )}
      </Link>
    </li>
  );
}

const LINK_TAIL = { "any-stack": "any stack", "any-specialty": "any specialty", "see-all": "" } as const;

export function Openings({ d, o, routes }: { d: Direction; o: OpeningsData; routes: DirectionRoutes }) {
  const link = hasFieldLink(o) ? (
    <TextLink to={routes.field(o.field.value)} tone="muted" className={styles.seeAll} data-testid="see-all">
      {d.link === "see-all" ? `See all ${o.field.label} opportunities` : `All ${o.field.label} opportunities, `}
      <span className={styles.glue}>{LINK_TAIL[d.link]}<Icon name="arrowRight" size={14} className={styles.arrow} /></span>
    </TextLink>
  ) : null;
  return (
    <section className={styles.openings} aria-labelledby={`open-${d.id}`} data-testid="direction-openings" data-state={o.state}>
      <h3 className={styles.openHead} id={`open-${d.id}`}><Icon name="vacancy" size={14} />Open on Novio</h3>
      {o.state === "listed" && <ul className={styles.openList}>{o.items.map((x) => <OpeningRow key={x.id} item={x} href={routes.opening(x.id, d.id)} />)}</ul>}
      {o.state === "none_now" && <p className={styles.none}>No open opportunities in this direction right now.</p>}
      {link}
    </section>
  );
}

/* ── One direction = one tray ──────────────────────────────────────────────────────────────────── */

export function DirectionTray({ d, routes }: { d: Direction; routes: DirectionRoutes }) {
  return (
    <Tray
      stretch
      className={styles.dirTray}
      padding="lg"
      footer={d.openings ? <Openings d={d} o={d.openings} routes={routes} /> : undefined}
      id={`direction-${d.id}`}
      aria-labelledby={`name-${d.id}`}
      data-testid="direction"
      data-id={d.id}
      data-backed={d.backed || undefined}
    >
      <article className={styles.direction}>
        <div className={styles.identity}>
          {/* no ✓ done item: the direction is worth exploring, it is not backed by work. The others keep the line's room so names align */}
          {!d.backed && <span className={styles.eyebrow} data-testid="worth-exploring">Worth exploring</span>}
          <h2 className={styles.name} id={`name-${d.id}`} tabIndex={-1}>{d.name}</h2>
          <p className={styles.summary}>{d.summary}</p>
        </div>
        {d.why && <p className={styles.why} data-testid="direction-why">{d.why}</p>}
        <EvidenceList items={d.evidence} />
      </article>
    </Tray>
  );
}

/* ── Status tray: shown only when something can be sent or is happening (008 recovery behaviour) ─ */

type StatusProps = { stale: Stale; run: CareerData["run"]; starting?: boolean; compact: boolean; onUpdate: () => void };

/** The old-context line stays in every state, so the student always knows what the directions rest on */
export function StatusTray({ stale, run, starting, compact, onUpdate }: StatusProps) {
  const size = compact ? "md" : "sm";
  // a current result has no "Based on your previous…" line: only the failure or the limit is said
  const old = stale.answers || stale.profile;
  const title = old ? <span className={styles.statusTitle}>{staleTitle(stale)}</span> : null;
  const head = old ? <p className={styles.statusLine}><Icon name="info" size={16} />{title}</p> : null;
  const base = { padding: "sm", "data-testid": "career-status" } as const;
  if (run.running) {
    return (
      <Tray {...base} data-mode="updating" aria-busy="true">
        <div className={styles.statusRow}>
          <p className={styles.statusLine}>{old && <Icon name="info" size={16} />}{title}<ThinkingLoader size="sm" phases={["Updating"]} /></p>
          <Button variant="primary" size={size} disabled data-testid="career-update">Update</Button>
        </div>
      </Tray>
    );
  }
  if (run.problem === "unavailable" || run.limitAt) {
    return (
      <Tray {...base} data-mode={run.limitAt ? "limit" : "unavailable"}>
        <div className={styles.statusBody}>
          {head}
          <p className={styles.none}>{run.limitAt ? `You can update again ${resetText(run.limitAt)}.` : "Updating isn't available right now."}</p>
        </div>
      </Tray>
    );
  }
  const failed = run.problem === "failed";
  return (
    <Tray {...base} data-mode={failed ? "failed" : "out-of-date"}>
      <div className={styles.statusRow}>
        <div className={styles.statusBody}>
          {head}
          {failed && <p className={styles.statusLine} role="alert" data-testid="career-update-failed"><Icon name="error" size={16} />Couldn't update your directions.</p>}
        </div>
        <Button variant="primary" size={size} loading={starting} onClick={onUpdate} data-testid="career-update">{failed ? "Try again" : "Update"}</Button>
      </div>
    </Tray>
  );
}
