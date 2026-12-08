import { Link } from "react-router";
import { Section } from "@/components/layout";
import { MatchBars } from "@/components/domain";
import { Icon } from "@/components/icons";
import { Button, Card, EmptyState, SegmentedControl, Skeleton } from "@/components/ui";
import { dayOf, whenOf, type Stage } from "@/features/applications/model";
import { studyLine, tier } from "@/features/candidates/model";
import type { VacancyStatus } from "@/features/company-vacancies/model";
import { optionLabel, type Option } from "@/features/profiles/model";
import { EMPTY_BY_STAGE, FIRST_PAGE, EMPTY_BY_VACANCY, STAGES, STAGE_LABEL, totalOf, type ApplicantItem, type StageCounts } from "../model";
import styles from "./applicants.module.css";

/*
 * S5 — the "Applicants" section of /company/vacancies/:id, above Candidates, in every vacancy status.
 * Archetype: Tracker (list) inside the vacancy page: SegmentedControl underline (New · Shortlisted · Interview · Offer · Hired ·
 * Not selected · Withdrawn, with counts) → one Card padding=sm of rows: percent bars · name over studies · applied date (or the
 * interview date) · chevron; "Show more" 5 first, then 20 at a time. Applicants keep their stage whatever the vacancy status (FR-009).
 * Presentational: the stage lives in `?stage=` on the real page. Rendered into VacancyPageView's `applicants` slot; its own
 * failure never blocks the page.
 */

export type ApplicantsSectionProps = {
  state: "loading" | "ready" | "error";
  vacancyStatus: VacancyStatus;
  counts: StageCounts;
  stage: Stage;
  onStageChange: (stage: Stage) => void;
  /** the applicants of `stage` loaded so far, newest first */
  items: ApplicantItem[];
  hasMore: boolean;
  loadingMore?: boolean;
  moreError?: boolean;
  onShowMore: () => void;
  onRetry?: () => void;
  /** the row the employer came back from (focused and scrolled into view) */
  restoreId?: string | null;
  catalog: { degrees: Option[]; cities: Option[] };
  applicantHref: (id: string) => string;
};

/** Rows are named by their visible text; this says what the percent is (screen readers only). */
const PERCENT_HELP = "applicants-percent-help";

export function ApplicantsSection(p: ApplicantsSectionProps) {
  const total = totalOf(p.counts);
  return (
    <Section title="Applicants" data-testid="applicants-section">
      <span id={PERCENT_HELP} className="sr-only">Candidate match percent, from the skills the student saved and the fields they look for</span>
      {p.state === "loading" ? (
        <Card padding="sm" aria-busy="true" data-testid="applicants-loading">
          <span className="sr-only">Loading applicants</span>
          <RowsSkeleton rows={4} />
        </Card>
      ) : p.state === "error" ? (
        <Card>
          <EmptyState
            tone="error"
            title="Couldn't load applicants"
            description="Check your connection and try again."
            actions={p.onRetry && <Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
            data-testid="applicants-error"
          />
        </Card>
      ) : total === 0 ? (
        <Card>
          <EmptyState icon={<Icon name="candidates" size={20} />} title={EMPTY_BY_VACANCY[p.vacancyStatus].title} description={EMPTY_BY_VACANCY[p.vacancyStatus].description} data-testid="applicants-empty" />
        </Card>
      ) : (
        <>
          <div className={styles.tabs}>
            <SegmentedControl
              aria-label="Applicant stage"
              variant="underline"
              value={p.stage}
              onChange={(v) => p.onStageChange(v as Stage)}
              options={STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s], count: p.counts[s] }))}
            />
          </div>
          <Card padding="sm" data-testid="applicants-list" data-stage={p.stage}>
            {p.items.length === 0 ? (
              <EmptyState
                className={styles.stageEmpty}
                icon={<Icon name="candidates" size={20} />}
                title={EMPTY_BY_STAGE[p.stage].title}
                description={EMPTY_BY_STAGE[p.stage].description}
                data-testid="stage-empty"
              />
            ) : (
              <>
                <ul className={styles.rows}>
                  {p.items.map((a) => (
                    <ApplicantRow key={a.id} item={a} href={p.applicantHref(a.id)} catalog={p.catalog} focusOnMount={p.restoreId === a.id} />
                  ))}
                </ul>
                {(p.hasMore || p.moreError) && (
                  <div className={styles.more}>
                    {p.moreError ? (
                      <span className={styles.moreError} data-testid="more-error">
                        Couldn't load more.
                        <Button variant="secondary" size="sm" onClick={p.onShowMore}>Try again</Button>
                      </span>
                    ) : (
                      <Button variant="secondary" size="sm" loading={p.loadingMore} onClick={p.onShowMore} data-testid="show-more">Show more</Button>
                    )}
                  </div>
                )}
              </>
            )}
          </Card>
          {p.items.length > 0 && (p.hasMore || p.items.length > FIRST_PAGE) && (
            <p className={styles.shown} aria-live="polite" data-testid="applicants-shown">Showing {p.items.length} of {p.counts[p.stage]}</p>
          )}
        </>
      )}
    </Section>
  );
}

/* ── One applicant ─────────────────────────────────────── */

function ApplicantRow({ item, href, catalog, focusOnMount }: { item: ApplicantItem; href: string; catalog: ApplicantsSectionProps["catalog"]; focusOnMount?: boolean }) {
  const m = item.match;
  const city = optionLabel(catalog.cities, item.city);
  // a withdrawn row carries no studies (the server sends the name and dates only); a row without a match still does
  const studies = item.stage !== "withdrawn"
    ? [studyLine(item, catalog.degrees), city, item.university].filter(Boolean).join(" · ")
    : `Applied ${dayOf(item.appliedAt)}${item.withdrawnAt ? ` · withdrew ${dayOf(item.withdrawnAt)}` : ""}`;
  const next = item.stage === "interview" && item.interview;
  return (
    <li>
      <Link
        to={href}
        className={styles.row}
        aria-describedby={m ? PERCENT_HELP : undefined}
        data-testid="applicant-row"
        data-id={item.id}
        data-stage={item.stage}
        ref={(el) => {
          if (el && focusOnMount) {
            requestAnimationFrame(() => {
              el.focus({ preventScroll: true });
              el.scrollIntoView({ block: "center" });
            });
          }
        }}
      >
        {m ? (
          <span className={styles.score}>
            <MatchBars score={m.percent} />
            <span className={styles.percent} data-tier={tier(m.percent)} data-testid="applicant-percent" data-score={m.percent}>{m.percent}%</span>
          </span>
        ) : (
          <span className={styles.scoreNone} aria-hidden="true" />
        )}
        <span className={styles.main}>
          <span className={styles.name}>{item.fullName}</span>
          <span className={styles.studies}>{studies}</span>
        </span>
        <span className={styles.when} data-testid="applicant-when">
          {next ? (
            <span className={styles.whenNext}><Icon name="interview" size={14} />{whenOf(next.at)}</span>
          ) : item.stage === "withdrawn" ? null : (
            <span>Applied {dayOf(item.appliedAt)}</span>
          )}
        </span>
        <Icon name="chevronRight" size={16} className={styles.chevron} />
      </Link>
    </li>
  );
}

function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <ul className={styles.rows} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i}>
          <div className={styles.row} data-skeleton="">
            <span className={styles.score}><Skeleton width={12} height={12} /><span className={styles.percent}><Skeleton width={32} height={16} /></span></span>
            <span className={styles.main}><Skeleton width={`${[42, 55, 36, 48][i % 4]}%`} height={14} /><Skeleton width={`${[70, 62, 78, 66][i % 4]}%`} height={13} /></span>
            <span className={styles.when}><Skeleton width={72} height={14} /></span>
          </div>
        </li>
      ))}
    </ul>
  );
}
