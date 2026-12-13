import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { toast } from "@/components/ui";
import {
  BASE, PAGE_SIZE, STUDENT_LONG, STUDENT_MINIMAL, VACANCY_CLOSED, VACANCY_CLOSED_DEADLINE, VACANCY_DA, VACANCY_DRAFT,
  VACANCY_NICHE, VACANCY_NO_SKILLS, VACANCY_OPTIONAL, VACANCY_PAGE_TEXT, VACANCY_PAUSED, profileOf, rankedCandidates, routes, studentById,
  toVacancy, vacancyDef,
} from "@/features/candidates/mocks";
import type { CandidatesState } from "@/features/candidates/model";
import { CandidatesEntry, type CandidatesEntryProps } from "@/features/candidates/views/CandidatesEntry";
import { CandidateView } from "@/features/candidates/views/CandidateView";
import { CandidatesView } from "@/features/candidates/views/CandidatesView";
import { CATALOG as VACANCY_CATALOG, routesFor } from "@/features/company-vacancies/mocks";
import type { VacancyItem } from "@/features/company-vacancies/model";
import { VacancyPageView } from "@/features/company-vacancies/views/VacancyPageView";
import { CATALOG as PROFILE_CATALOG, ROUTES as PROFILE_ROUTES, STUDENT, protoAddTo, protoSectionTo } from "@/features/profiles/mocks";
import { StudentProfileView } from "@/features/profiles/views/StudentProfileView";
import { SAVED } from "@/features/skills/mocks";
import { VisibilityNoticeView } from "@/features/profiles/views/VisibilityNoticeView";
import { StudentOnboardingInner } from "./003-profiles";
import { useCvModel } from "./006-cv";

/*
 * Prototype wiring for 011-candidate-matching. The flow is continuous:
 *   Vacancy page → "See all" → Candidates → a row → Candidate → "← Candidates" (same rows loaded, the row in view)
 * and the student side: My profile (the visibility button) and the last onboarding step (the one line).
 * The number of loaded pages lives in the address (`loaded`), as the real page keeps it for Back (FR-007).
 */

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/* ── S1 Candidates ─────────────────────────────────────── */

export const LIST_STATES = [
  "default", "loading", "more-loading", "more-error", "optional-only", "no-candidates", "not-enough-data", "draft", "paused", "closed", "closed-deadline", "error",
] as const;
type ListState = (typeof LIST_STATES)[number];

const LIST_VACANCY: Partial<Record<ListState, typeof VACANCY_DA>> = {
  "optional-only": VACANCY_OPTIONAL, "no-candidates": VACANCY_NICHE, "not-enough-data": VACANCY_NO_SKILLS, draft: VACANCY_DRAFT,
  paused: VACANCY_PAUSED, closed: VACANCY_CLOSED, "closed-deadline": VACANCY_CLOSED_DEADLINE,
};

export function CandidatesPrototype() {
  const state = useViewState(LIST_STATES);
  return (
    <>
      <CandidatesInner key={state} state={state} />
      <StateSwitcher states={LIST_STATES} />
    </>
  );
}

function CandidatesInner({ state }: { state: ListState }) {
  const [params, setParams] = useSearchParams();
  const def = params.has("v") ? vacancyDef(params.get("v")) : LIST_VACANCY[state] ?? VACANCY_DA;
  const r = routes(def.id);
  const all = useMemo(() => rankedCandidates(def), [def]);
  const loaded = Math.max(1, Number(params.get("loaded") ?? (state === "more-loading" || state === "more-error" ? 1 : 1)));
  const [loadingMore, setLoadingMore] = useState(state === "more-loading");
  const [retrying, setRetrying] = useState(false);
  const [restoreId] = useState(() => params.get("from"));
  const recovered = state === "error" && params.get("ok") === "1";
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const shown = all.slice(0, loaded * PAGE_SIZE);
  const view: CandidatesState =
    state === "loading" ? "loading"
      : state === "error" && !recovered ? "error"
        : def.status !== "open" ? "not-open"
          : !def.required.length && !def.nice.length ? "not-enough-data"
            : all.length === 0 ? "no-candidates" : "ready";

  const showMore = () => {
    setLoadingMore(true);
    timer.current = window.setTimeout(() => {
      setLoadingMore(false);
      const next = new URLSearchParams(params);
      next.set("loaded", String(loaded + 1));
      setParams(next, { replace: true });
    }, 700);
  };

  return (
    <CandidatesView
      state={view}
      vacancy={toVacancy(def)}
      items={view === "ready" ? shown : undefined}
      total={all.length}
      hasMore={shown.length < all.length || state === "more-loading"}
      loadingMore={loadingMore}
      moreError={state === "more-error"}
      onShowMore={showMore}
      retrying={retrying}
      onRetry={() => {
        setRetrying(true);
        window.setTimeout(() => {
          setRetrying(false);
          const next = new URLSearchParams(params);
          next.set("ok", "1");
          setParams(next, { replace: true });
        }, 900);
      }}
      restoreId={restoreId}
      catalog={{ degrees: PROFILE_CATALOG.degrees, cities: PROFILE_CATALOG.cities }}
      routes={{ vacancy: r.vacancy, edit: r.edit, candidate: (id) => r.candidate(id, loaded > 1 ? `&loaded=${loaded}` : "") }}
    />
  );
}

/* ── S2 Candidate ──────────────────────────────────────── */

export const CANDIDATE_STATES = ["default", "minimal", "long-text", "no-cv", "low-match", "loading", "not-available", "error"] as const;
type CandidateStateName = (typeof CANDIDATE_STATES)[number];

export function CandidatePrototype() {
  const state = useViewState(CANDIDATE_STATES);
  return (
    <>
      <CandidateInner key={state} state={state} />
      <StateSwitcher states={CANDIDATE_STATES} />
    </>
  );
}

function CandidateInner({ state }: { state: CandidateStateName }) {
  const [params] = useSearchParams();
  const def = vacancyDef(params.get("v"));
  const r = routes(def.id);
  const ranked = useMemo(() => rankedCandidates(def), [def]);
  const loaded = params.get("loaded");
  const pickId =
    state === "minimal" ? STUDENT_MINIMAL.id : state === "long-text" ? STUDENT_LONG.id : state === "no-cv" ? "347" : state === "low-match" ? ranked[ranked.length - 1]?.profileId : params.get("id") ?? "341";
  const student = studentById(pickId ?? null);
  const candidate = student ? profileOf(student, def) : undefined;
  const [downloading, setDownloading] = useState(false);
  const viewState = state === "loading" ? "loading" : state === "error" ? "error" : state === "not-available" || !candidate ? "not-available" : "ready";
  const fromId = candidate?.profileId;

  return (
    <CandidateView
      state={viewState}
      candidate={candidate}
      catalog={PROFILE_CATALOG}
      downloading={downloading}
      onDownloadCv={() => {
        setDownloading(true);
        void wait(700).then(() => { setDownloading(false); toast.success("CV downloaded", { description: candidate?.cv?.fileName }); });
      }}
      onRetry={() => undefined}
      routes={{ list: r.list(`${loaded ? `&loaded=${loaded}` : ""}${fromId ? `&from=${fromId}` : ""}`) }}
    />
  );
}

/* ── S3 Vacancy page entry ─────────────────────────────── */

export const VACANCY_STATES = ["default", "loading", "no-candidates", "not-enough-data", "error", "draft", "paused", "closed"] as const;
type VacancyStateName = (typeof VACANCY_STATES)[number];

const VACANCY_OF: Partial<Record<VacancyStateName, typeof VACANCY_DA>> = {
  "no-candidates": VACANCY_NICHE, "not-enough-data": VACANCY_NO_SKILLS, draft: VACANCY_DRAFT, paused: VACANCY_PAUSED, closed: VACANCY_CLOSED,
};

export function VacancyPrototype() {
  const state = useViewState(VACANCY_STATES);
  return (
    <>
      <VacancyInner key={state} state={state} />
      <StateSwitcher states={VACANCY_STATES} />
    </>
  );
}

function VacancyInner({ state }: { state: VacancyStateName }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const def = params.has("v") ? vacancyDef(params.get("v")) : VACANCY_OF[state] ?? VACANCY_DA;
  const r = routes(def.id);
  const vacancy: VacancyItem = {
    id: def.id, title: def.title, status: def.status, type: "internship", field: def.field, city: "almaty", format: "hybrid",
    description: VACANCY_PAGE_TEXT, duration: "3 months", salary: { min: 200000, max: 300000, currency: "KZT" }, applyBy: "2026-12-30",
    requiredSkills: def.required, niceSkills: def.nice, closedOn: def.status === "closed" ? "2026-12-02" : null, closedBy: def.closedBy,
    applicants: 0, newApplicants: 0, hasApplications: false, version: 2, updatedOn: "2026-12-01",
  };
  const all = useMemo(() => rankedCandidates(def), [def]);
  const entryState: CandidatesEntryProps["state"] =
    state === "loading" ? "loading" : state === "error" ? "error" : !def.required.length && !def.nice.length ? "not-enough-data" : all.length === 0 ? "no-candidates" : "ready";
  return (
    <VacancyPageView
      state="ready"
      vacancy={vacancy}
      catalog={VACANCY_CATALOG}
      today="2026-12-07"
      routes={{ ...routesFor(false), edit: () => r.edit, view: () => r.vacancy }}
      candidates={
        <CandidatesEntry
          state={entryState}
          items={all.slice(0, PAGE_SIZE)}
          total={all.length}
          onRetry={() => navigate(`${BASE}/vacancy`)}
          catalog={{ degrees: PROFILE_CATALOG.degrees, cities: PROFILE_CATALOG.cities }}
          routes={{ list: r.list(), edit: r.edit, candidate: (id) => r.candidate(id) }}
        />
      }
      onAction={() => toast("Not part of this prototype")}
      onDialogCancel={() => undefined}
      onDialogConfirm={() => undefined}
    />
  );
}

/* ── S4 Student profile: Visible to employers ──────────── */

export const PROFILE_STATES = ["default", "hidden", "saving", "save-fails", "loading"] as const;
type ProfileStateName = (typeof PROFILE_STATES)[number];

export function ProfilePrototype() {
  const state = useViewState(PROFILE_STATES);
  return (
    <>
      <ProfileInner key={state} state={state} />
      <StateSwitcher states={PROFILE_STATES} />
    </>
  );
}

function ProfileInner({ state }: { state: ProfileStateName }) {
  const cv = useCvModel("uploaded");
  const [visible, setVisible] = useState(state !== "hidden");
  const [busy, setBusy] = useState(state === "saving");
  return (
    <StudentProfileView
      state={state === "loading" ? "loading" : "ready"}
      profile={STUDENT}
      catalog={PROFILE_CATALOG}
      routes={{ edit: PROFILE_ROUTES.edit }} sectionTo={protoSectionTo} addTo={protoAddTo}
      cv={cv}
      skills={{ state: "ready", skills: SAVED, suggestionCount: 0, hasCv: true, routes: { skills: "/prototypes/007-cv-skills/skills" } }}
      visibility={{
        visible,
        busy,
        onChange: (next) => {
          setBusy(true);
          void wait(600).then(() => {
            setBusy(false);
            if (state === "save-fails") { toast.error("Couldn't save", { description: "Your setting didn't change. Try again." }); return; }
            setVisible(next);
            toast.success(next ? "Visible to employers" : "Hidden from employers");
          });
        },
      }}
    />
  );
}

/* ── S5 Onboarding: the last step ──────────────────────── */

export const ONBOARDING_STATES = ["about", "saving"] as const;

export function OnboardingPrototype() {
  const state = useViewState(ONBOARDING_STATES);
  return (
    <>
      <StudentOnboardingInner key={state} state={state === "saving" ? "saving" : "about"} />
      <StateSwitcher states={ONBOARDING_STATES} />
    </>
  );
}


/* ── Revision 1a: the one-time notice for students who existed before 011 ── */

export const NOTICE_STATES = ["default", "saving", "save-fails"] as const;
type NoticeStateName = (typeof NOTICE_STATES)[number];

export function NoticePrototype() {
  const state = useViewState(NOTICE_STATES);
  return (
    <>
      <NoticeInner key={state} state={state} />
      <StateSwitcher states={NOTICE_STATES} />
    </>
  );
}

/** Any student page works as the background; the notice sits over it. Esc / the close button only close it for now. */
function NoticeInner({ state }: { state: NoticeStateName }) {
  const cv = useCvModel("uploaded");
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState<"ok" | "hide" | undefined>(state === "saving" ? "ok" : undefined);
  const [error, setError] = useState(state === "save-fails");
  const choose = (which: "ok" | "hide") => {
    setBusy(which);
    setError(false);
    void wait(700).then(() => {
      setBusy(undefined);
      if (state === "save-fails") { setError(true); return; }
      setOpen(false);
      if (which === "hide") toast.success("Hidden from employers");
    });
  };
  return (
    <>
      <StudentProfileView
        state="ready"
        profile={STUDENT}
        catalog={PROFILE_CATALOG}
        routes={{ edit: PROFILE_ROUTES.edit }} sectionTo={protoSectionTo} addTo={protoAddTo}
        cv={cv}
        skills={{ state: "ready", skills: SAVED, suggestionCount: 0, hasCv: true, routes: { skills: "/prototypes/007-cv-skills/skills" } }}
      />
      <VisibilityNoticeView open={open} busy={state === "saving" ? "ok" : busy} error={error} onOk={() => choose("ok")} onHide={() => choose("hide")} onDismiss={() => setOpen(false)} />
    </>
  );
}
