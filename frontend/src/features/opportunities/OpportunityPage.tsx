import { useMemo } from "react";
import { useLocation, useParams, useSearchParams } from "react-router";
import { StatusTag } from "@/components/domain";
import { toast } from "@/components/ui";
import { useApplyFlow } from "@/features/applications/ApplyFlow";
import { VACANCY_STATE_TEXT, dayOf, studentStatus } from "@/features/applications/model";
import { MATCHES_PATH } from "@/features/matches/MatchesPage";
import { todayKz } from "@/features/company-vacancies/hooks";
import { useProfileCatalog } from "@/features/profiles/hooks";
import { ApiError } from "@/lib/api";
import { LIST_PATH, toOpportunityCatalog } from "./OpportunitiesPage";
import { useOpportunity } from "./hooks";
import { EMPTY_CATALOG } from "./model";
import { OpportunityDetailsView, type OpportunityDetailsState } from "./views/OpportunityDetailsView";

/*
 * S2 — one opportunity. A non-numeric id is "unavailable" without a request (R9); a 404 is an answer, not an error.
 * Back returns to the list as the student left it: the card link carries the list's query in router state, else the plain list.
 * Opened from a Career direction (`?from=career&direction=<id>`) it goes back to "← Career" with that direction and this posting.
 * Opened from Matches (`?from=matches`) it goes back to "← Matches" with the row selected (`/app/matches?selected=<id>`).
 */

/** The list address the card link passed (query string without "?"); anything else means the plain list. */
function backPath(state: unknown): string {
  const list = (state as { list?: unknown } | null)?.list;
  return typeof list === "string" && list && !/[#\s]/.test(list) ? `${LIST_PATH}?${list}` : LIST_PATH;
}

const SKILLS_PATH = "/app/profile/skills";

export function OpportunityPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const [params] = useSearchParams();
  const fromMatches = params.get("from") === "matches";
  // opened from a Career direction (`?from=career&direction=<id>`): Back returns to that direction with this posting's row focused (013)
  const direction = params.get("direction");
  const fromCareer = params.get("from") === "career" && direction !== null && /^[a-z0-9-]{1,80}$/.test(direction);
  const focusHeading = Boolean((location.state as { focusHeading?: boolean } | null)?.focusHeading);
  const validId = /^\d{1,18}$/.test(id);
  const catalogQuery = useProfileCatalog();
  const catalog = useMemo(() => (catalogQuery.data ? toOpportunityCatalog(catalogQuery.data) : EMPTY_CATALOG), [catalogQuery.data]);
  const opportunity = useOpportunity(id, { enabled: validId });
  const today = useMemo(() => todayKz(), []);

  const unavailable = !validId || (opportunity.error instanceof ApiError && opportunity.error.status === 404);
  const data = opportunity.data;
  const failed = !data && ((opportunity.isError && !opportunity.isFetching) || (catalogQuery.isError && !catalogQuery.data && !catalogQuery.isFetching));
  const state: OpportunityDetailsState = unavailable ? "unavailable" : failed ? "error" : data && catalogQuery.data ? "ready" : "loading";

  const applyFlow = useApplyFlow(data && { id, title: data.title, company: data.company.name });
  // 012: the tray's footer from `state` (what the vacancy accepts) and `application` (the caller's live one)
  const vacancy = data?.state ?? "accepting";
  const application = data?.application;
  const apply = data && {
    applied: Boolean(application),
    onApply: applyFlow.start,
    appliedLabel: application ? `Applied on ${dayOf(application.appliedAt)}` : undefined,
    status: application ? <StatusTag status={studentStatus(application.stage)} /> : undefined,
    unavailable: vacancy === "accepting" ? undefined : VACANCY_STATE_TEXT[vacancy],
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link", { description: "Copy it from the address bar instead." });
    }
  };

  // a failed catalog never blocks a loaded opportunity forever: retry refetches whatever is missing
  const retry = () => {
    if (!catalogQuery.data) void catalogQuery.refetch();
    if (validId && !opportunity.data) void opportunity.refetch();
  };

  return (
    <>
    <OpportunityDetailsView
      state={state}
      opportunity={data}
      catalog={catalog}
      today={today}
      backTo={fromMatches ? `${MATCHES_PATH}?selected=${id}` : fromCareer ? `/app/career?direction=${direction}&posting=${id}` : backPath(location.state)}
      skillsHref={SKILLS_PATH}
      backLabel={fromMatches ? "Matches" : fromCareer ? "Career" : undefined}
      focusHeading={focusHeading}
      onCopyLink={copyLink}
      onRetry={retry}
      apply={state === "ready" ? apply : undefined}
    />
    {applyFlow.dialog}
    </>
  );
}
