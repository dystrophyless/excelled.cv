import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { toast } from "@/components/ui";
import { CATALOGUE_PATH, MATCHES_BASE, MATCHES_PATH, SKILLS_HREF, buildMatches, type MatchesState } from "@/features/matches/mocks";
import { MatchesView } from "@/features/matches/views/MatchesView";
import { matchDetail, withMatch, type DetailsSetup } from "@/features/opportunities/matchMocks";
import { CATALOG, MOCK_TODAY, OPPORTUNITIES, searchOpportunities } from "@/features/opportunities/mocks";
import { DEFAULT_QUERY, parseQuery, toSearchParams, type OpportunityQuery } from "@/features/opportunities/model";
import { OpportunitiesListView, type OpportunitiesListState } from "@/features/opportunities/views/OpportunitiesListView";
import { OpportunityDetailsView, type OpportunityDetailsState } from "@/features/opportunities/views/OpportunityDetailsView";

/*
 * Prototype wiring for 010-opportunity-matching: the Matches page (Split view), the catalogue with percents and the details,
 * all in the real student shell (nav "Matches · Opportunities"). The flow is continuous:
 * Matches → View opportunity → details "← Matches" (or browser Back) → Matches with the same row selected and focused.
 * The selection and the state live in the address. ?state= picks the state.
 */

const DETAILS_PATH = `${MATCHES_BASE}/details`;
/** The same details screen opened from Matches: its own path keeps "Matches" current in the nav (real app: /app/matches/:id or a nav rule) */
const MATCH_DETAILS_PATH = `${MATCHES_BASE}/match-details`;

/* ── Matches ───────────────────────────────────────────── */

export const MATCHES_STATES = ["default", "pending", "sentences-arrive", "preview-open", "loading", "no-skills", "no-matches", "error"] as const;

export function MatchesPrototype() {
  const state = useViewState(MATCHES_STATES);
  return (
    <>
      <MatchesInner key={state} state={state} />
      <StateSwitcher states={MATCHES_STATES} />
    </>
  );
}

function MatchesInner({ state }: { state: (typeof MATCHES_STATES)[number] }) {
  const [params, setParams] = useSearchParams();
  // a successful "Try again" is kept in the address, so leaving and coming back keeps the list
  const recovered = state === "error" && params.get("ok") === "1";
  const [retrying, setRetrying] = useState(false);
  const [justRecovered, setJustRecovered] = useState(false);
  const [restoreFocus] = useState(() => params.has("selected"));

  // "sentences-arrive": starts like `pending` (skill sentences), after ~2 s the AI sentences replace them in place; rows and order never change
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (state !== "sentences-arrive") return;
    const t = window.setTimeout(() => setArrived(true), 2000);
    return () => window.clearTimeout(t);
  }, [state]);
  const pending = state === "pending" || (state === "sentences-arrive" && !arrived);
  const items = useMemo(() => buildMatches({ pending }), [pending]);
  const view: MatchesState =
    recovered ? "ready" : state === "loading" ? "loading" : state === "no-skills" ? "no-skills" : state === "no-matches" ? "no-matches" : state === "error" ? "error" : "ready";

  const patch = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => next.set(k, v));
    setParams(next, { replace: true });
  };

  const detailHref = (id: string) => {
    const back = new URLSearchParams(params);
    back.set("selected", id);
    const item = items.find((x) => x.opportunity.id === id);
    const q = new URLSearchParams({ id, from: "matches", back: back.toString() });
    if (item && !item.aiReason) q.set("state", "no-ai-reason");
    return `${MATCH_DETAILS_PATH}?${q}`;
  };

  return (
    <MatchesView
      state={view}
      items={view === "ready" ? items : undefined}
      selectedId={params.get("selected")}
      onSelect={(id) => patch({ selected: id })}
      restoreFocus={restoreFocus || justRecovered}
      initialOpen={state === "preview-open"}
      onRetry={() => {
        setRetrying(true);
        window.setTimeout(() => { setRetrying(false); setJustRecovered(true); patch({ ok: "1" }); }, 900);
      }}
      retrying={retrying}
      detailHref={detailHref}
      browseHref={CATALOGUE_PATH}
      skillsHref={SKILLS_HREF}
    />
  );
}

/* ── Catalogue (004 with percents, same shell) ─────────── */

export const CATALOGUE_STATES = ["default"] as const;

export function CataloguePrototype() {
  // as in 004: the query lives in the address and the details carry it back (`from`)
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => parseQuery(params, CATALOG), [params]);
  const setQuery = (next: OpportunityQuery) => setParams(toSearchParams(next), { replace: true });
  const data = useMemo(() => searchOpportunities(withMatch(OPPORTUNITIES), query), [query]);
  const state: OpportunitiesListState = "ready";
  const here = toSearchParams(query).toString();
  return (
    <>
      <OpportunitiesListView
        state={state}
        catalog={CATALOG}
        query={query}
        onQueryChange={(patch) => setQuery({ ...query, ...patch })}
        onClear={() => setQuery({ ...DEFAULT_QUERY, sort: query.sort })}
        data={data}
        today={MOCK_TODAY}
        detailHref={(id) => `${DETAILS_PATH}?id=${id}${here ? `&from=${encodeURIComponent(here)}` : ""}`}
        onRetry={() => undefined}
      />
    </>
  );
}

/* ── Details ───────────────────────────────────────────── */

export const DETAILS_STATES = ["default", "no-ai-reason", "zero-match", "optional-only", "no-skills", "not-enough-data", "loading", "error"] as const;

const SETUP: Record<string, DetailsSetup> = {
  default: "default", "no-ai-reason": "skills-only", "zero-match": "zero", "optional-only": "optional-only", "no-skills": "no-skills", "not-enough-data": "not-enough-data",
};

export function DetailsPrototype() {
  const state = useViewState(DETAILS_STATES);
  return (
    <>
      <DetailsInner key={state} state={state} />
      <StateSwitcher states={DETAILS_STATES} />
    </>
  );
}

function DetailsInner({ state }: { state: (typeof DETAILS_STATES)[number] }) {
  const [params] = useSearchParams();
  const id = params.get("id") ?? (state === "zero-match" ? "o7" : "o1");
  const fromMatches = params.get("from") === "matches";
  const from = !fromMatches ? params.get("from") : null;
  const location = useLocation();
  const focusHeading = Boolean((location.state as { focusHeading?: boolean } | null)?.focusHeading);
  const opportunity = matchDetail(id, SETUP[state] ?? "default");
  const viewState: OpportunityDetailsState = state === "loading" ? "loading" : state === "error" ? "error" : opportunity ? "ready" : "unavailable";
  return (
    <OpportunityDetailsView
      state={viewState}
      opportunity={opportunity}
      catalog={CATALOG}
      today={MOCK_TODAY}
      backTo={fromMatches ? `${MATCHES_PATH}?${params.get("back") ?? `selected=${id}`}` : `${CATALOGUE_PATH}${from ? `?${from}` : ""}`}
      focusHeading={focusHeading}
      backLabel={fromMatches ? "Matches" : undefined}
      onCopyLink={() => toast.success("Link copied")}
      onRetry={() => undefined}
      skillsHref={SKILLS_HREF}
    />
  );
}
