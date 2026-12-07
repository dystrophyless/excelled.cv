import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { EmployerLayout } from "@/app/layouts";
import { PageBody } from "@/components/layout";
import { Icon } from "@/components/icons";
import { BackLink, Button, Card, Container, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import type { Option } from "@/features/profiles/model";
import type { CandidateItem, CandidatesState, CandidatesVacancy } from "../model";
import styles from "./candidates.module.css";
import { PERCENT_HELP, RowsSkeleton, rowsOf } from "./parts";

export type CandidatesViewProps = {
  state: CandidatesState;
  vacancy: CandidatesVacancy;
  /** The candidates loaded so far (20 per page), best first */
  items?: CandidateItem[];
  /** All candidates for this vacancy */
  total?: number;
  /** "Show more" is offered */
  hasMore?: boolean;
  /** The next page is loading */
  loadingMore?: boolean;
  /** The next page failed; the loaded ones stay */
  moreError?: boolean;
  onShowMore: () => void;
  onRetry: () => void;
  /** "Try again" is running */
  retrying?: boolean;
  /** The row the employer came back from: focused and scrolled into view */
  restoreId?: string | null;
  catalog: { degrees: Option[]; cities: Option[] };
  routes: { vacancy: string; edit: string; candidate: (profileId: string) => string };
};

/**
 * S1 — /company/vacancies/:id/candidates. Archetype: Browse, results-only variant (no filters, search or sort: the list is
 * ranked by the system). Container `content` → PageHeader (BackLink to the vacancy) → one Card of rows in 010's Matches
 * language → "Show more". Every other state is one Card + EmptyState.
 */
export function CandidatesView(p: CandidatesViewProps) {
  const navigate = useNavigate();
  // The Show more / Try again button is replaced by the other (or removed on the last page). Keyboard focus follows only if the
  // button still had it when the swap happened: an employer who moved on (Shift+Tab to a row) is never pulled back.
  const moreRef = useRef<HTMLDivElement>(null);
  const holdsFocus = useRef(false);
  const rowsBefore = useRef(0);
  useEffect(() => {
    if (!holdsFocus.current || p.loadingMore) return;
    holdsFocus.current = false;
    const next = moreRef.current?.querySelector<HTMLElement>("button");
    if (next) {
      next.focus();
      return;
    }
    // the last page took the button away: the first row that was added gets focus
    const rows = document.querySelectorAll<HTMLElement>('[data-testid="candidate-row"]');
    (rows[rowsBefore.current] ?? rows[rows.length - 1])?.focus();
  }, [p.moreError, p.hasMore, p.loadingMore]);
  const showMore = () => {
    rowsBefore.current = p.items?.length ?? 0;
    p.onShowMore();
  };
  const ready = p.state === "ready" && Boolean(p.items?.length);
  const state: CandidatesState = p.state === "ready" && !ready ? "no-candidates" : p.state;
  const v = p.vacancy;

  const message = (() => {
    if (state === "no-candidates")
      return (
        <EmptyState
          icon={<Icon name="candidates" size={20} />}
          title="No candidates yet"
          description="Students appear here when their skills match the ones you list for this vacancy."
          actions={<Button onClick={() => navigate(p.routes.edit)}>Edit vacancy</Button>}
          data-testid="candidates-none"
        />
      );
    if (state === "not-enough-data")
      return (
        <EmptyState
          icon={<Icon name="skill" size={20} />}
          title="Not enough data to match"
          description="Add Required and Nice to have skills to this vacancy to see candidates."
          actions={<Button onClick={() => navigate(p.routes.edit)}>Edit vacancy</Button>}
          data-testid="candidates-not-enough-data"
        />
      );
    if (state === "not-open") {
      const copy =
        v.status === "draft" ? { title: "Candidates appear once the vacancy is open", text: "Publish it to see the students who match." }
          : v.status === "paused" ? { title: "This vacancy is paused", text: "Resume it to see the students who match." }
            : { title: v.closedBy === "deadline" ? "This vacancy closed on its deadline" : "This vacancy is closed", text: "Candidates are shown only for open vacancies. Reopen it with a new deadline to see them." };
      return (
        <EmptyState
          icon={<Icon name="vacancy" size={20} />}
          title={copy.title}
          description={copy.text}
          actions={<Button onClick={() => navigate(p.routes.vacancy)}>Go to vacancy</Button>}
          data-testid="candidates-not-open"
          data-status={v.status}
        />
      );
    }
    return (
      <EmptyState
        tone="error"
        title="Couldn't load candidates"
        description="Check your connection and try again."
        actions={<Button variant="secondary" icon={<Icon name="retry" />} loading={p.retrying} onClick={() => !p.retrying && p.onRetry()}>Try again</Button>}
        data-testid="candidates-error"
      />
    );
  })();

  return (
    <EmployerLayout>
      <Container width="content">
        <PageHeader
          eyebrow={<BackLink to={p.routes.vacancy}>{v.title}</BackLink>}
          title="Candidates"
          description={state === "loading" ? <Skeleton width={96} height={14} /> : ready && p.total !== undefined ? <span data-testid="candidates-total">{p.total} {p.total === 1 ? "candidate" : "candidates"}</span> : undefined}
        />
        <span id={PERCENT_HELP} className="sr-only">Candidate match percent, from the skills the student saved and the fields they look for</span>
        <PageBody>
          {state === "loading" ? (
            <Card padding="sm" aria-busy="true" data-testid="candidates-loading">
              <span className="sr-only">Loading candidates</span>
              <RowsSkeleton />
            </Card>
          ) : ready ? (
            <>
              <Card padding="sm">{rowsOf(p.items!, p.routes.candidate, p.catalog, p.restoreId)}</Card>
              {(p.hasMore || p.moreError) && (
                <div className={styles.more} ref={moreRef} onFocus={() => { holdsFocus.current = true; }} onBlur={() => { holdsFocus.current = false; }}>
                  {p.moreError ? (
                    <span className={styles.moreError} role="alert" data-testid="candidates-more-error">
                      Couldn't load more candidates
                      <Button variant="secondary" size="sm" icon={<Icon name="retry" />} loading={p.loadingMore} onClick={showMore}>Try again</Button>
                    </span>
                  ) : (
                    <Button variant="secondary" loading={p.loadingMore} onClick={() => !p.loadingMore && showMore()} data-testid="candidates-show-more">Show more</Button>
                  )}
                </div>
              )}
            </>
          ) : (
            <Card padding="lg">{message}</Card>
          )}
        </PageBody>
      </Container>
    </EmployerLayout>
  );
}
