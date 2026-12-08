import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { toast } from "@/components/ui";
import type { Stage } from "@/features/applications/model";
import { ALL, BASE, COUNTS, NOT_APPLIED, TODAY, applicantOf, countsOf, inStage, vacancyItem, LONG_NOTE } from "@/features/applicants/mocks";
import { FIRST_PAGE, NEXT_PAGE, STAGE_LABEL, EMAILS, type Applicant, type ApplicantItem, type InterviewInput } from "@/features/applicants/model";
import { ApplicantView, type ApplicantViewProps } from "@/features/applicants/views/ApplicantView";
import { ApplicantsSection } from "@/features/applicants/views/ApplicantsSection";
import { PAGE_SIZE as CANDIDATES_PAGE_SIZE, STUDENT_LONG, STUDENT_MINIMAL, VACANCY_DA, rankedCandidates, routes as candidateRoutes } from "@/features/candidates/mocks";
import { CandidatesEntry } from "@/features/candidates/views/CandidatesEntry";
import { CATALOG as VACANCY_CATALOG, VACANCIES, byId, countsOf as vacancyCountsOf, filterItems, routesFor } from "@/features/company-vacancies/mocks";
import {
  DIALOG_ACTIONS, TOASTS, deletedTitle, type StatusFilter, type VacancyAction, type VacancyItem, type VacancyNotice,
} from "@/features/company-vacancies/model";
import type { VacancyDialogState } from "@/features/company-vacancies/views/parts";
import { VacancyListView } from "@/features/company-vacancies/views/VacancyListView";
import { VacancyPageView } from "@/features/company-vacancies/views/VacancyPageView";
import { CATALOG as PROFILE_CATALOG } from "@/features/profiles/mocks";

/*
 * Prototype wiring for 012-applications, employer side: the vacancy page with the Applicants section above Candidates, the
 * applicant page with the stage actions and the interview dialog, and the vacancies list with Delete. ?state= picks the state.
 * Student screens are in ./012-applications.tsx and share this prototype id.
 */

const CATALOG = { degrees: PROFILE_CATALOG.degrees, cities: PROFILE_CATALOG.cities };
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const LIST = `${BASE}/vacancies`;
const VACANCY = `${BASE}/vacancy`;
const APPLICANT = `${BASE}/applicant`;

/* ── Vacancy page ──────────────────────────────────────── */

export const VACANCY_STATES = [
  "default", "show-more-loading", "show-more-error", "stage-interview", "stage-hired", "stage-withdrawn", "stage-empty", "loading", "error",
  "empty", "paused", "closed", "draft", "delete-confirm", "delete-refused",
] as const;
type VacancyState = (typeof VACANCY_STATES)[number];

const STAGE_OF: Partial<Record<VacancyState, Stage>> = { "stage-interview": "interview", "stage-hired": "hired", "stage-withdrawn": "withdrawn", "stage-empty": "offer" };

export function VacancyPrototype() {
  const state = useViewState(VACANCY_STATES);
  return (
    <>
      <VacancyInner key={state} state={state} />
      <StateSwitcher states={VACANCY_STATES} />
    </>
  );
}

function VacancyInner({ state }: { state: VacancyState }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const noApplications = state === "empty" || state === "draft" || state === "delete-confirm";
  // `stage-empty` is a vacancy whose Offer column is empty
  const data = useMemo<ApplicantItem[]>(() => (noApplications ? [] : state === "stage-empty" ? ALL.filter((a) => a.stage !== "offer") : ALL), [noApplications, state]);
  const counts = useMemo(() => countsOf(data), [data]);

  const initialStage = (params.get("stage") as Stage | null) ?? STAGE_OF[state] ?? "new";
  const [stage, setStage] = useState<Stage>(initialStage);
  const [loaded, setLoaded] = useState(Number(params.get("loaded") ?? 1));
  const [loadingMore, setLoadingMore] = useState(state === "show-more-loading");
  const [moreError, setMoreError] = useState(state === "show-more-error");
  const timer = useRef<number | undefined>(undefined);

  const status = state === "paused" ? "paused" : state === "closed" ? "closed" : state === "draft" ? "draft" : "open";
  const vacancy: VacancyItem = vacancyItem(!noApplications, {
    status,
    ...(status === "closed" ? { closedOn: "2026-12-02", closedBy: "employer" as const } : {}),
    ...(status === "draft" ? { applyBy: null, applicants: 0 } : {}),
  });

  const rows = inStage(data, stage);
  const shown = rows.slice(0, FIRST_PAGE + (loaded - 1) * NEXT_PAGE);
  const showMore = () => {
    setMoreError(false);
    setLoadingMore(true);
    timer.current = window.setTimeout(() => {
      setLoadingMore(false);
      setLoaded((n) => n + 1);
    }, 700);
  };
  const changeStage = (next: Stage) => {
    setStage(next);
    setLoaded(1);
    setMoreError(false);
    const nextParams = new URLSearchParams(params);
    if (next === "new") nextParams.delete("stage");
    else nextParams.set("stage", next);
    nextParams.delete("loaded");
    setParams(nextParams, { replace: true });
  };

  // candidates: students who did not apply (FR-014)
  const candidates = useMemo(() => rankedCandidates(VACANCY_DA).filter((c) => NOT_APPLIED.includes(c.profileId)), []);
  const r = candidateRoutes(VACANCY_DA.id);

  const [dialog, setDialog] = useState<VacancyDialogState>(state === "delete-confirm" ? { kind: "delete", vacancy } : null);
  const notice: VacancyNotice | undefined =
    state === "delete-refused"
      ? { tone: "warning", title: "Delete didn't apply", text: "Students have applied to this vacancy. Close it instead.", action: { label: "Close vacancy", onClick: () => setDialog({ kind: "close", vacancy }) } }
      : undefined;
  const [shownNotice, setShownNotice] = useState(notice);

  return (
    <VacancyPageView
      state="ready"
      vacancy={vacancy}
      catalog={VACANCY_CATALOG}
      today={TODAY}
      notice={shownNotice}
      dialog={dialog}
      routes={{ ...routesFor(true), list: LIST, edit: () => r.edit, view: () => VACANCY }}
      applicants={
        <ApplicantsSection
          state={state === "loading" ? "loading" : state === "error" ? "error" : "ready"}
          vacancyStatus={status}
          counts={counts}
          stage={stage}
          onStageChange={changeStage}
          items={shown}
          hasMore={shown.length < rows.length}
          loadingMore={loadingMore}
          moreError={moreError}
          onShowMore={showMore}
          onRetry={() => navigate(VACANCY)}
          restoreId={params.get("from")}
          catalog={CATALOG}
          applicantHref={(id) => `${APPLICANT}?id=${id}${stage === "new" ? "" : `&stage=${stage}`}&from=${id}`}
        />
      }
      candidates={
        <CandidatesEntry
          state="ready"
          items={candidates.slice(0, CANDIDATES_PAGE_SIZE)}
          total={candidates.length}
          catalog={{ degrees: PROFILE_CATALOG.degrees, cities: PROFILE_CATALOG.cities }}
          routes={{ list: r.list(), edit: r.edit, candidate: (id) => r.candidate(id) }}
        />
      }
      onAction={(action: VacancyAction, v) => {
        setShownNotice(undefined);
        if (DIALOG_ACTIONS.includes(action)) setDialog({ kind: action as "close" | "reopen" | "delete", vacancy: v });
        else toast.success(TOASTS[action].title);
      }}
      onDialogCancel={() => setDialog(null)}
      onDialogConfirm={(kind) => {
        setDialog(null);
        if (kind === "delete") {
          toast.success(deletedTitle(vacancy));
          navigate(LIST);
        } else toast.success(TOASTS[kind].title);
      }}
    />
  );
}

/* ── Applicant ─────────────────────────────────────────── */

export const APPLICANT_STATES = [
  "default", "shortlisted", "interview", "offer", "hired", "rejected", "withdrawn", "no-note", "long-text",
  "invite-dialog", "edit-interview", "edit-refused", "reject-confirm", "moving", "stale", "loading", "not-available", "error",
] as const;
type ApplicantState = (typeof APPLICANT_STATES)[number];

const STAGE_FOR: Partial<Record<ApplicantState, Stage>> = {
  shortlisted: "shortlisted", interview: "interview", offer: "offer", hired: "hired", rejected: "rejected", withdrawn: "withdrawn", "edit-interview": "interview", "edit-refused": "interview",
  "invite-dialog": "shortlisted", "reject-confirm": "shortlisted", moving: "new",
};

export function ApplicantPrototype() {
  const state = useViewState(APPLICANT_STATES);
  return (
    <>
      <ApplicantInner key={state} state={state} />
      <StateSwitcher states={APPLICANT_STATES} />
    </>
  );
}

function ApplicantInner({ state }: { state: ApplicantState }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const fromList = params.get("stage") as Stage | null;
  const id = state === "no-note" ? STUDENT_MINIMAL.id : state === "long-text" ? STUDENT_LONG.id : params.get("id") ?? "341";
  const stage: Stage = STAGE_FOR[state] ?? fromList ?? ALL.find((a) => a.id === id)?.stage ?? "new";
  const start = useMemo(() => {
    const a = applicantOf(id, stage);
    return state === "long-text" && a && a.stage !== "withdrawn" ? { ...a, note: LONG_NOTE } : a;
  }, [id, stage, state]);
  const [applicant, setApplicant] = useState<Applicant | undefined>(start);
  const [moving, setMoving] = useState<Stage | undefined>(state === "moving" ? "shortlisted" : undefined);
  const [stale, setStale] = useState(state === "stale");
  const [downloading, setDownloading] = useState(false);
  const [busy, setBusy] = useState(false);

  const viewState: ApplicantViewProps["state"] =
    state === "loading" ? "loading" : state === "error" ? "error" : state === "not-available" || !applicant ? "not-available" : "ready";

  const emailed = (to: Stage, name: string) => (EMAILS.includes(to) ? `${name} will get an email.` : undefined);

  const move: ApplicantViewProps["onMove"] = (to) => {
    if (!applicant || applicant.stage === "withdrawn") return;
    const name = applicant.fullName;
    setMoving(to);
    void wait(700).then(() => {
      setMoving(undefined);
      setApplicant((a) => (a && a.stage !== "withdrawn" ? { ...a, stage: to, stageChangedAt: `${TODAY}T11:00:00+05:00`, interview: null, version: a.version + 1 } : a));
      toast.success(`Moved to ${STAGE_LABEL[to]}`, { description: emailed(to, name) });
    });
  };

  const saveInterview: ApplicantViewProps["onSaveInterview"] = (input: InterviewInput, mode) => {
    if (!applicant || applicant.stage === "withdrawn") return;
    const name = applicant.fullName;
    setBusy(true);
    void wait(700).then(() => {
      setBusy(false);
      setApplicant((a) =>
        a && a.stage !== "withdrawn"
          ? { ...a, stage: "interview", version: a.version + 1, interview: { at: `${input.date}T${input.time.padStart(5, "0")}:00+05:00`, location: input.location, note: input.note || null } }
          : a,
      );
      toast.success(mode === "invite" ? "Interview scheduled" : "Interview updated", { description: `${name} will get the details by email.` });
    });
  };

  return (
    <ApplicantView
      state={viewState}
      applicant={applicant}
      catalog={PROFILE_CATALOG}
      vacancy={{ id: VACANCY_DA.id, title: VACANCY_DA.title }}
      stale={stale}
      onReload={() => {
        setStale(false);
        setApplicant((a) => (a && a.stage !== "withdrawn" ? { ...a, stage: "shortlisted", version: a.version + 1 } : a));
        toast("Reloaded", { description: "Shortlisted by another recruiter." });
      }}
      moving={moving}
      downloading={downloading}
      onMove={move}
      onSaveInterview={saveInterview}
      interviewBusy={busy}
      interviewError={state === "edit-refused" ? { field: "time", message: "Choose a time in the future" } : undefined}
      today={TODAY}
      onDownloadCv={() => {
        setDownloading(true);
        void wait(700).then(() => {
          setDownloading(false);
          toast.success("CV downloaded", { description: applicant && applicant.stage !== "withdrawn" ? applicant.cv.fileName : undefined });
        });
      }}
      onRetry={() => navigate(APPLICANT)}
      routes={{ vacancy: `${VACANCY}${fromList ? `?stage=${fromList}` : ""}${params.get("from") ? `${fromList ? "&" : "?"}from=${params.get("from")}` : ""}` }}
      initialDialog={state === "invite-dialog" ? "invite" : state === "reject-confirm" ? "reject" : state === "edit-interview" || state === "edit-refused" ? "edit" : undefined}
    />
  );
}

/* ── Vacancies list with Delete ────────────────────────── */

export const VACANCIES_STATES = ["default", "delete-confirm", "delete-confirm-closed", "delete-confirm-draft", "delete-refused"] as const;
type VacanciesState = (typeof VACANCIES_STATES)[number];

/** the list as 002 shows it, with applications on some of them: v1, v4 and v6 have applicants, the rest never did */
const LIST_ITEMS: VacancyItem[] = VACANCIES.map((v) =>
  ({ v1: [48, 6], v4: [14, 0], v6: [37, 0] } as Record<string, [number, number]>)[v.id]
    ? { ...v, applicants: ({ v1: 48, v4: 14, v6: 37 } as Record<string, number>)[v.id], newApplicants: v.id === "v1" ? 6 : 0, hasApplications: true }
    : v,
);

export function VacanciesPrototype() {
  const state = useViewState(VACANCIES_STATES);
  return (
    <>
      <VacanciesInner key={state} state={state} />
      <StateSwitcher states={VACANCIES_STATES} />
    </>
  );
}

function VacanciesInner({ state }: { state: VacanciesState }) {
  const [items, setItems] = useState(LIST_ITEMS);
  const pick = (id: string) => items.find((v) => v.id === id) ?? byId(id);
  const [dialog, setDialog] = useState<VacancyDialogState>(
    state === "delete-confirm" ? { kind: "delete", vacancy: pick("v2") }
      : state === "delete-confirm-closed" ? { kind: "delete", vacancy: pick("v5") }
        : state === "delete-confirm-draft" ? { kind: "delete", vacancy: pick("v3") } : null,
  );
  const refused = pick("v1");
  const [notice, setNotice] = useState<VacancyNotice | undefined>(
    state === "delete-refused"
      ? { tone: "warning", title: "Delete didn't apply", text: "Students have applied to “Backend Intern (Python)”. Close it instead.", action: { label: "Close vacancy", onClick: () => setDialog({ kind: "close", vacancy: refused }) } }
      : undefined,
  );
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");

  return (
    <VacancyListView
      state="ready"
      items={filterItems(items, status, query)}
      counts={vacancyCountsOf(items)}
      status={status}
      query={query}
      catalog={VACANCY_CATALOG}
      today={TODAY}
      notice={notice}
      dialog={dialog}
      routes={{ ...routesFor(true), list: LIST, view: () => VACANCY }}
      onStatusChange={setStatus}
      onQueryChange={setQuery}
      onAction={(action, v) => {
        setNotice(undefined);
        if (DIALOG_ACTIONS.includes(action)) setDialog({ kind: action as "close" | "reopen" | "delete", vacancy: v });
        else toast.success(TOASTS[action].title);
      }}
      onRetry={() => undefined}
      onDialogCancel={() => setDialog(null)}
      onDialogConfirm={(kind) => {
        if (dialog && kind === "delete") {
          setItems((all) => all.filter((x) => x.id !== dialog.vacancy.id));
          toast.success(deletedTitle(dialog.vacancy));
        } else toast.success(TOASTS[kind].title);
        setDialog(null);
      }}
    />
  );
}

export { COUNTS };
