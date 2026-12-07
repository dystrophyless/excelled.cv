import { Section } from "@/components/layout";
import { useNavigate } from "react-router";
import { Button, Card, TextLink } from "@/components/ui";
import type { Option } from "@/features/profiles/model";
import type { CandidateItem } from "../model";
import styles from "./candidates.module.css";
import { PERCENT_HELP, RowsSkeleton, rowsOf } from "./parts";

export type CandidatesEntryProps = {
  state: "loading" | "ready" | "no-candidates" | "not-enough-data" | "error";
  /** The first page of candidates; the best three are shown */
  items?: CandidateItem[];
  total?: number;
  onRetry?: () => void;
  catalog: { degrees: Option[]; cities: Option[] };
  routes: { list: string; edit: string; candidate: (profileId: string) => string };
};

/**
 * S3 — the entry on the vacancy page (/company/vacancies/:id), only for an open vacancy: a "Candidates" section above the
 * applicants, with the best three rows and "See all N". Not shown for draft, paused or closed (the page already says so).
 * Rendered into the vacancy page's `candidates` slot; its own failure never blocks the page.
 */
export function CandidatesEntry(p: CandidatesEntryProps) {
  const navigate = useNavigate();
  const top = (p.items ?? []).slice(0, 3);
  const note = (text: string, action?: { label: string; onClick: () => void }, testId?: string) => (
    <p className={styles.entryNote} data-testid={testId}>
      <span>{text}</span>
      {action && <Button variant="secondary" size="sm" onClick={action.onClick}>{action.label}</Button>}
    </p>
  );
  return (
    <Section
      title="Candidates"
      data-testid="candidates-entry"
      actions={p.state === "ready" && p.total !== undefined ? <TextLink to={p.routes.list}>See all {p.total}</TextLink> : undefined}
    >
      <span id={PERCENT_HELP} className="sr-only">Candidate match percent, from the skills the student saved and the fields they look for</span>
      <Card padding="sm" aria-busy={p.state === "loading" || undefined}>
        {p.state === "loading" ? (
          <>
            <span className="sr-only">Loading candidates</span>
            <RowsSkeleton rows={3} />
          </>
        ) : p.state === "ready" && top.length > 0 ? (
          rowsOf(top, p.routes.candidate, p.catalog)
        ) : p.state === "not-enough-data" ? (
          note("Add skills to this vacancy to see candidates.", { label: "Edit vacancy", onClick: () => navigate(p.routes.edit) }, "entry-not-enough-data")
        ) : p.state === "error" ? (
          note("Couldn't load candidates.", p.onRetry && { label: "Try again", onClick: p.onRetry }, "entry-error")
        ) : (
          note("No candidates yet. Students appear when their skills match the ones listed here.", undefined, "entry-none")
        )}
      </Card>
    </Section>
  );
}
