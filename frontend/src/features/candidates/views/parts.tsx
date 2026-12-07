import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { MatchBars } from "@/components/domain";
import { Icon } from "@/components/icons";
import { Skeleton } from "@/components/ui";
import { optionLabel, type Option } from "@/features/profiles/model";
import { skillsSummary, studyLine, tier, type CandidateItem } from "../model";
import styles from "./candidates.module.css";

/** Rows are named by their visible text; this says what the percent is (screen readers only). */
export const PERCENT_HELP = "candidates-percent-help";

export type RowLabels = { degrees: Option[]; cities: Option[] };

/**
 * One candidate: bars + percent (graded by score, as in 010's Matches), name over studies, "x of y required skills".
 * The whole row is the link. `focusOnMount` = the row the employer came back from.
 */
export function CandidateRow({ item, href, labels, focusOnMount }: { item: CandidateItem; href: string; labels: RowLabels; focusOnMount?: boolean }) {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!focusOnMount) return;
    const frame = requestAnimationFrame(() => {
      ref.current?.focus({ preventScroll: true });
      ref.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusOnMount]);

  const city = optionLabel(labels.cities, item.city);
  const studies = [studyLine(item, labels.degrees), city, item.university].filter(Boolean).join(" · ");
  const p = item.match.percent;
  return (
    <li>
      <Link ref={ref} to={href} className={styles.row} aria-describedby={PERCENT_HELP} data-testid="candidate-row" data-id={item.profileId}>
        <span className={styles.score}>
          <MatchBars score={p} />
          <span className={styles.percent} data-tier={tier(p)} data-testid="candidate-percent" data-score={p}>{p}%</span>
        </span>
        <span className={styles.main}>
          <span className={styles.name}>{item.fullName}</span>
          <span className={styles.studies}>{studies}</span>
        </span>
        <span className={styles.summary} data-testid="candidate-skills">{skillsSummary(item.match)}</span>
        <Icon name="chevronRight" size={16} className={styles.chevron} />
      </Link>
    </li>
  );
}

/** Skeleton rows in the same shape as the real ones */
export function RowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <ul className={styles.rows} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i}>
          <div className={styles.row} data-skeleton="">
            <span className={styles.score}><Skeleton width={12} height={12} /><span className={styles.percent}><Skeleton width={32} height={16} /></span></span>
            <span className={styles.main}><Skeleton width={`${[42, 55, 36, 48][i % 4]}%`} height={14} /><Skeleton width={`${[70, 62, 78, 66][i % 4]}%`} height={13} /></span>
            <span className={styles.summary}><Skeleton width={128} height={14} /></span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function rowsOf(items: CandidateItem[], href: (id: string) => string, labels: RowLabels, focusId?: string | null) {
  return (
    <ul className={styles.rows} aria-label="Candidates, best match first" data-testid="candidate-list">
      {items.map((x) => <CandidateRow key={x.profileId} item={x} href={href(x.profileId)} labels={labels} focusOnMount={focusId === x.profileId} />)}
    </ul>
  );
}
