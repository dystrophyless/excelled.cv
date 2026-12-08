import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { StatusTag } from "@/components/domain";
import { toast } from "@/components/ui";
import {
  APPLICATIONS, APPLICATIONS_PATH, BASE, DETAILS_PATH, LONG_TITLE_APPLICATION, MY_CV, PROFILE_PATH, TODAY,
} from "@/features/applications/mocks";
import { VACANCY_STATE_TEXT, dayOf, studentStatus, type Group, type StudentApplication, type VacancyState } from "@/features/applications/model";
import { ApplicationsView, type ApplicationsViewState } from "@/features/applications/views/ApplicationsView";
import { ApplyModal, type ApplyProblem } from "@/features/applications/views/ApplyModal";
import { MatchesView } from "@/features/matches/views/MatchesView";
import { MATCHES_PATH, SKILLS_HREF, buildMatches } from "@/features/matches/mocks";
import { matchDetail, withMatch } from "@/features/opportunities/matchMocks";
import { CATALOG, OPPORTUNITIES, detailOf, searchOpportunities } from "@/features/opportunities/mocks";
import { DEFAULT_QUERY, parseQuery, toSearchParams, type OpportunityQuery } from "@/features/opportunities/model";
import { OpportunitiesListView } from "@/features/opportunities/views/OpportunitiesListView";
import { OpportunityDetailsView } from "@/features/opportunities/views/OpportunityDetailsView";

/*
 * Prototype wiring for 012-applications, student side: the catalogue and Matches with the status, the details with Apply and the
 * Apply dialog, and Applications (Tracker). Everything lives in component state; ?state= picks the state. Employer screens are in
 * ./012-applicants.tsx and share this prototype id.
 */

const ACTIVE = OPPORTUNITIES.filter((o) => o.applyBy >= TODAY);

/** the opportunity ids of the mock applications → real titles and companies of the 004 mocks, so every link agrees */
const withRealNames = (a: StudentApplication): StudentApplication => {
  const d = detailOf(a.opportunity.id);
  return d ? { ...a, opportunity: { ...a.opportunity, title: d.title, company: d.company.name } } : a;
};
const SEED = APPLICATIONS.map(withRealNames);
const live = (apps: StudentApplication[], id: string) => apps.find((a) => a.opportunity.id === id && a.stage !== "withdrawn");
const tagOf = (apps: StudentApplication[]) => (id: string) => {
  const a = live(apps, id);
  return a ? <StatusTag status={studentStatus(a.stage)} /> : undefined;
};

/* ── Catalogue ─────────────────────────────────────────── */

export const CATALOGUE_STATES = ["default"] as const;

export function CataloguePrototype() {
  return (
    <>
      <CatalogueInner />
      <StateSwitcher states={CATALOGUE_STATES} />
    </>
  );
}

function CatalogueInner() {
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => parseQuery(params, CATALOG), [params]);
  const setQuery = (next: OpportunityQuery) => setParams(toSearchParams(next), { replace: true });
  const data = useMemo(() => searchOpportunities(withMatch(ACTIVE), query), [query]);
  return (
    <OpportunitiesListView
      state="ready"
      catalog={CATALOG}
      query={query}
      onQueryChange={(patch) => setQuery({ ...query, ...patch })}
      onClear={() => setQuery({ ...DEFAULT_QUERY, sort: query.sort })}
      data={data}
      today={TODAY}
      detailHref={(id) => `${DETAILS_PATH}?id=${id}`}
      onRetry={() => undefined}
      applied={tagOf(SEED)}
    />
  );
}

/* ── Matches ───────────────────────────────────────────── */

export const MATCHES_STATES = ["default"] as const;

export function MatchesPrototype() {
  const [params, setParams] = useSearchParams();
  const items = useMemo(() => buildMatches(), []);
  return (
    <>
      <MatchesView
        state="ready"
        items={items}
        selectedId={params.get("selected")}
        onSelect={(id) => setParams({ selected: id }, { replace: true })}
        onRetry={() => undefined}
        detailHref={(id) => `${DETAILS_PATH}?id=${id}`}
        browseHref={MATCHES_PATH}
        skillsHref={SKILLS_HREF}
        applied={tagOf(SEED)}
      />
      <StateSwitcher states={MATCHES_STATES} />
    </>
  );
}

/* ── Details with Apply ────────────────────────────────── */

export const DETAILS_STATES = [
  "default", "apply-dialog", "apply-no-cv", "apply-sending", "apply-error", "apply-paused", "apply-closed", "apply-already", "apply-cv-changed",
  "applied", "applied-interview", "applied-paused", "applied-closed", "withdrawn", "rejected", "not-accepting", "closed", "unavailable",
] as const;
type DetailsState = (typeof DETAILS_STATES)[number];

type Preset = { id: string; app?: string; vacancy?: VacancyState; dialog?: ApplyProblem | "ready" | "no-cv" | "sending" };
/** what each state starts from: the opportunity, which mock application it already has, the vacancy's state, the dialog */
const PRESET: Record<DetailsState, Preset> = {
  default: { id: "o1" },
  "apply-dialog": { id: "o1", dialog: "ready" },
  "apply-no-cv": { id: "o1", dialog: "no-cv" },
  "apply-sending": { id: "o1", dialog: "sending" },
  "apply-error": { id: "o1", dialog: "network" },
  "apply-paused": { id: "o1", dialog: "paused", vacancy: "paused" },
  "apply-closed": { id: "o1", dialog: "closed", vacancy: "closed" },
  "apply-already": { id: "o1", dialog: "already" },
  "apply-cv-changed": { id: "o1", dialog: "cv-changed" },
  applied: { id: "o5", app: "a4" },
  "applied-interview": { id: "o10", app: "a1" },
  "applied-paused": { id: "o8", app: "a3", vacancy: "paused" },
  "applied-closed": { id: "o3", app: "a5", vacancy: "closed" },
  withdrawn: { id: "o12", app: "a9" },
  rejected: { id: "o2", app: "a8" },
  "not-accepting": { id: "o1", vacancy: "paused" },
  closed: { id: "o1", vacancy: "closed" },
  unavailable: { id: "o1" },
};

/** the CV that replaced MY_CV in another tab (cv-changed) */
const NEW_CV = { fileName: "Maya_Akhmetova_CV_2026.pdf", sizeBytes: 512000, uploadedOn: "8 Dec" };

const DRAFT_NOTE = "I can start in January and finish my diploma part-time.";

export function DetailsPrototype() {
  const state = useViewState(DETAILS_STATES);
  return (
    <>
      <DetailsInner key={state} state={state} />
      <StateSwitcher states={DETAILS_STATES} />
    </>
  );
}

function DetailsInner({ state }: { state: DetailsState }) {
  const navigate = useNavigate();
  const preset = PRESET[state];
  const [params] = useSearchParams();
  const id = params.get("id") ?? preset.id;
  const opportunity = state === "unavailable" ? undefined : matchDetail(id);
  const [apps, setApps] = useState(SEED);
  const app = live(apps, id);
  const [dialog, setDialog] = useState(preset.dialog !== undefined);
  const [sending, setSending] = useState(preset.dialog === "sending");
  const [problem, setProblem] = useState<ApplyProblem | undefined>(
    preset.dialog && !["ready", "no-cv", "sending"].includes(preset.dialog) ? (preset.dialog as ApplyProblem) : undefined,
  );
  const [attempt, setAttempt] = useState(0);
  const fails = useRef(state === "apply-error" ? 1 : 0);
  const vacancy = preset.vacancy ?? "accepting";

  const send = (note: string) => {
    setSending(true);
    setProblem(undefined);
    window.setTimeout(() => {
      setSending(false);
      if (fails.current > 0) {
        fails.current -= 1;
        setProblem("network");
        setAttempt((n) => n + 1);
        return;
      }
      const created: StudentApplication = {
        id: `a${Date.now()}`, version: 1, stage: "new", appliedAt: `${TODAY}T10:30:00+05:00`, stageChangedAt: `${TODAY}T10:30:00+05:00`,
        withdrawnAt: null, note: note.trim() || null, cv: { fileName: MY_CV.fileName, sizeBytes: MY_CV.sizeBytes }, interview: null,
        opportunity: { id, title: opportunity?.title ?? "", company: opportunity?.company.name ?? "", state: "accepting" },
      };
      setApps((all) => [created, ...all.filter((a) => a.opportunity.id !== id)]);
      setDialog(false);
      toast.success("Application sent", {
        description: `${opportunity?.company.name} will see it in their applicants.`,
        action: { label: "View applications", onClick: () => navigate(APPLICATIONS_PATH) },
      });
    }, 1200);
  };

  const unavailable = vacancy === "accepting" ? undefined : VACANCY_STATE_TEXT[vacancy];
  return (
    <>
      <OpportunityDetailsView
        state={state === "unavailable" ? "unavailable" : "ready"}
        opportunity={opportunity}
        catalog={CATALOG}
        today={TODAY}
        backTo={`${BASE}/catalogue`}
        onCopyLink={() => toast.success("Link copied")}
        onRetry={() => undefined}
        apply={{
          applied: Boolean(app),
          onApply: () => { setProblem(undefined); setDialog(true); },
          appliedLabel: app && `Applied on ${dayOf(app.appliedAt)}`,
          status: app && <StatusTag status={studentStatus(app.stage)} />,
          unavailable,
        }}
      />
      {opportunity && (
        <ApplyModal
          key={`${dialog ? "open" : "closed"}-${attempt}-${state}`}
          open={dialog}
          onClose={() => { setDialog(false); setProblem(undefined); }}
          title={opportunity.title}
          company={opportunity.company.name}
          cv={preset.dialog === "no-cv" ? null : problem === "cv-changed" ? NEW_CV : { ...MY_CV }}
          sending={sending}
          problem={problem}
          defaultNote={problem || sending ? DRAFT_NOTE : undefined}
          onSend={send}
          onViewCv={() => toast("Opens your CV in a new tab", { description: "Not part of this prototype." })}
          profileHref={PROFILE_PATH}
          applicationsHref={APPLICATIONS_PATH}
          onGo={(href) => navigate(href)}
        />
      )}
    </>
  );
}

/* ── Applications ──────────────────────────────────────── */

export const APPLICATIONS_STATES = [
  "default", "interviews", "offers", "closed", "tab-empty", "empty", "loading", "error", "view-application", "withdraw-confirm", "long-text",
] as const;
type ApplicationsState = (typeof APPLICATIONS_STATES)[number];

const GROUP_OF: Partial<Record<ApplicationsState, Group>> = { interviews: "interview", offers: "offer", closed: "closed", "tab-empty": "offer" };

export function ApplicationsPrototype() {
  const state = useViewState(APPLICATIONS_STATES);
  return (
    <>
      <ApplicationsInner key={state} state={state} />
      <StateSwitcher states={APPLICATIONS_STATES} />
    </>
  );
}

function ApplicationsInner({ state }: { state: ApplicationsState }) {
  const seed =
    state === "empty" ? []
      : state === "long-text" ? [LONG_TITLE_APPLICATION, ...SEED]
        : state === "tab-empty" ? SEED.filter((a) => a.stage !== "offer" && a.stage !== "hired")
          : SEED;
  const [rows, setRows] = useState(seed);
  const [group, setGroup] = useState<Group>(GROUP_OF[state] ?? "active");
  const view: ApplicationsViewState = state === "loading" ? "loading" : state === "error" ? "error" : "ready";
  const sorted = [...rows].sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));

  const withdraw = (row: StudentApplication) => {
    const before = rows;
    setRows((all) => all.map((a) => (a.id === row.id ? { ...a, stage: "withdrawn", interview: null, withdrawnAt: `${TODAY}T11:00:00+05:00`, version: a.version + 1 } : a)));
    toast("Application withdrawn", {
      description: `${row.opportunity.company} will no longer see it.`,
      duration: 10000,
      action: { label: "Undo", onClick: () => setRows(before) },
    });
  };

  return (
    <ApplicationsView
      state={view}
      rows={sorted}
      group={group}
      onGroupChange={setGroup}
      opportunityHref={(id) => `${DETAILS_PATH}?id=${id}`}
      browseHref={`${BASE}/catalogue`}
      onWithdraw={withdraw}
      onRetry={() => undefined}
      initialDialog={state === "view-application" ? { kind: "details", id: "a1" } : state === "withdraw-confirm" ? { kind: "withdraw", id: "a1" } : undefined}
    />
  );
}
