import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { StatusTag } from "@/components/domain";
import { studentStatus } from "@/features/applications/model";
import { todayKz } from "@/features/company-vacancies/hooks";
import { LIST_PATH, toOpportunityCatalog } from "@/features/opportunities/OpportunitiesPage";
import { EMPTY_CATALOG } from "@/features/opportunities/model";
import { useProfileCatalog } from "@/features/profiles/hooks";
import { useMatches } from "./hooks";
import { toMatchItem, type MatchesState } from "./model";
import { MatchesView } from "./views/MatchesView";

/*
 * S1 — the student's best matches. The selected row lives in the address (`?selected=`), so Back from the details restores it
 * (FR-011d). Rows and order come from one frozen snapshot (hooks.ts); the first row is selected and focused when the address
 * names one that is no longer in the set.
 */

export const MATCHES_PATH = "/app/matches";
const SKILLS_PATH = "/app/profile/skills";

export function MatchesPage() {
  const [params, setParams] = useSearchParams();
  const catalogQuery = useProfileCatalog();
  const matches = useMatches();
  const catalog = useMemo(() => (catalogQuery.data ? toOpportunityCatalog(catalogQuery.data) : EMPTY_CATALOG), [catalogQuery.data]);
  const today = useMemo(() => todayKz(), []);
  // focus the selected row when arriving with a selection (Back from the details) and after Try again
  const [arrivedWithSelection] = useState(() => params.has("selected"));
  const [retried, setRetried] = useState(false);

  const { snapshot } = matches;
  const catalogReady = Boolean(catalogQuery.data);
  const catalogFailed = catalogQuery.isError && !catalogReady && !catalogQuery.isFetching;
  const rows = useMemo(
    () => (snapshot && catalogReady ? snapshot.items.map((item) => toMatchItem(item, catalog, today)) : undefined),
    [snapshot, catalogReady, catalog, today],
  );

  // no-skills and no-matches need no catalog; a list does (labels of types, cities, formats)
  const state: MatchesState =
    snapshot?.state === "no_skills" ? "no-skills"
    : snapshot?.state === "no_matches" ? "no-matches"
    : rows ? "ready"
    : matches.failed || catalogFailed ? "error"
    : "loading";

  const retry = () => {
    setRetried(true);
    if (!catalogReady) void catalogQuery.refetch();
    if (!snapshot) matches.retry();
  };

  const select = (id: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("selected", id);
      return next;
    }, { replace: true });

  return (
    <MatchesView
      state={state}
      items={rows}
      selectedId={params.get("selected")}
      onSelect={select}
      restoreFocus={arrivedWithSelection || retried}
      onRetry={retry}
      retrying={state === "error" && (matches.retrying || catalogQuery.isFetching)}
      detailHref={(id) => `${LIST_PATH}/${id}?from=matches`}
      browseHref={LIST_PATH}
      skillsHref={SKILLS_PATH}
      applied={(id) => {
        const stage = rows?.find((r) => r.opportunity.id === id)?.opportunity.application?.stage;
        return stage ? <StatusTag status={studentStatus(stage)} /> : undefined;
      }}
    />
  );
}
