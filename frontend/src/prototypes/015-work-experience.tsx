import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { toast } from "@/components/ui";
import { CV_STORED } from "@/features/cv/mocks";
import { CV_LIMITS } from "@/features/cv/model";
import type { CvBlockProps } from "@/features/cv/views/CvBlock";
import { CATALOG } from "@/features/profiles/mocks";
import {
  SAVED_KEY, STUDENT_EXPERIENCE_NEWER, STUDENT_LONG_EXPERIENCE, STUDENT_NO_EXPERIENCE, STUDENT_ONE_EXPERIENCE, STUDENT_TEN_EXPERIENCES,
  STUDENT_WITH_EXPERIENCE,
} from "@/features/profiles/experience-mocks";
import { sortExperiences, toExperienceIn, type StudentExperience } from "@/features/profiles/experience";
import {
  PROFILE_TOASTS, emptyExperience, toStudentValues, validateStudent, type LoadState, type StudentErrors, type StudentProfile, type StudentValues,
} from "@/features/profiles/model";
import { StudentProfileEditView } from "@/features/profiles/views/StudentProfileEditView";
import { StudentProfileView } from "@/features/profiles/views/StudentProfileView";
import { ANALYSIS_ASSESSMENTS, RUN_IDLE, data as analysisData } from "@/features/profile-analysis/mocks";
import type { AnalysisData, AnalysisSection, Improvement, ProfileAnalysis } from "@/features/profile-analysis/model";
import { ProfileAnalysisView } from "@/features/profile-analysis/views/ProfileAnalysisView";
import { SAVED } from "@/features/skills/mocks";
import { DETAILS_PATH, IDLE, PROJECTS_HREF, SKILLS_HREF, fieldHref, withResult } from "@/features/career/mocks";
import type { CareerData } from "@/features/career/model";
import { CareerView } from "@/features/career/views/CareerView";
import { useEditForm, useSectionFromHash } from "./003-profiles";

/*
 * Prototype wiring for 015-work-experience. Screens: My profile (Work experience filled / empty), Edit profile (the editor), Profile
 * analysis (readiness row + an experience step), Career (an experience evidence row). The employer's Candidate and Applicant pages are
 * the 011 and 012 prototypes with 015's mock data: see registry.ts (the same screens, states "default" / "long-text" show the section,
 * "minimal" has none).
 * Clickable end to end: Edit saves into sessionStorage, My profile (?state=saved) reads it back, sorted by date.
 */

const BASE = "/prototypes/015-work-experience";
const ROUTES = { profile: `${BASE}/profile`, edit: `${BASE}/profile-edit`, analysis: `${BASE}/analysis` };
const noop = () => {};

const STORED_CV: CvBlockProps = {
  state: "ready", cv: CV_STORED, limits: CV_LIMITS,
  onChoose: noop, onUpload: noop, onCancelPending: noop, onConfirmReplace: noop,
  onAskRemove: noop, onConfirmRemove: noop, onCancelRemove: noop, onDownload: noop,
};

/* ── My profile ──────────────────────────────────────────── */

export const PROFILE_STATES = ["default", "empty", "one-entry", "long-text", "saved"] as const;
type ProfileState = (typeof PROFILE_STATES)[number];

function readSaved(): StudentProfile {
  try {
    const raw = sessionStorage.getItem(SAVED_KEY);
    if (raw) return { ...STUDENT_WITH_EXPERIENCE, experiences: JSON.parse(raw) as StudentExperience[] };
  } catch { /* no storage: show the default */ }
  return STUDENT_WITH_EXPERIENCE;
}

const PROFILE_OF: Record<ProfileState, () => StudentProfile> = {
  default: () => STUDENT_WITH_EXPERIENCE,
  empty: () => STUDENT_NO_EXPERIENCE,
  "one-entry": () => STUDENT_ONE_EXPERIENCE,
  "long-text": () => STUDENT_LONG_EXPERIENCE,
  saved: readSaved,
};

export function ProfilePrototype() {
  const state = useViewState(PROFILE_STATES);
  return (
    <>
      <StudentProfileView
        state="ready"
        profile={PROFILE_OF[state]()}
        catalog={CATALOG}
        routes={{ edit: ROUTES.edit }}
        cv={STORED_CV}
        skills={{ state: "ready", skills: [], suggestionCount: 0, hasCv: false, routes: { skills: "/app/profile/skills" } }}
      />
      <StateSwitcher states={PROFILE_STATES} />
    </>
  );
}

/* ── Edit profile ────────────────────────────────────────── */

export const EDIT_STATES = ["default", "empty", "adding", "limit", "validation", "saving", "conflict", "long-text"] as const;
type EditState = (typeof EDIT_STATES)[number];

const BASE_OF: Record<EditState, StudentProfile> = {
  default: STUDENT_WITH_EXPERIENCE,
  empty: STUDENT_NO_EXPERIENCE,
  adding: STUDENT_NO_EXPERIENCE,
  limit: STUDENT_TEN_EXPERIENCES,
  validation: STUDENT_WITH_EXPERIENCE,
  saving: STUDENT_WITH_EXPERIENCE,
  conflict: STUDENT_WITH_EXPERIENCE,
  "long-text": STUDENT_LONG_EXPERIENCE,
};

export function EditPrototype() {
  const state = useViewState(EDIT_STATES);
  return (
    <>
      <EditInner key={state} state={state} />
      <StateSwitcher states={EDIT_STATES} />
    </>
  );
}

function EditInner({ state }: { state: EditState }) {
  const navigate = useNavigate();
  useSectionFromHash();
  // 008: opened from a step of the profile analysis (`?back=<url>#experience`): Back and Save return there
  const [params] = useSearchParams();
  const back = params.get("back");
  const savedTo = back ? `${back}${back.includes("?") ? "&" : "?"}edited=experience` : null;

  const loaded = toStudentValues(BASE_OF[state]);
  const exp = loaded.experiences;
  // "validation": the QA internship ends before it starts, and a new entry is left empty
  const invalid: Partial<StudentValues> = {
    experiences: [
      ...exp.map((x) => (x.role === "QA intern" ? { ...x, endMonth: "03", endYear: "2026" } : x)),
      emptyExperience(),
    ],
  };
  const f = useEditForm<StudentValues, StudentErrors>({
    // the shared hook's own state names
    state: state === "adding" || state === "saving" || state === "conflict" ? (state === "adding" ? "dirty" : state) : state === "validation" ? "validation" : "default",
    loaded,
    newer: toStudentValues(STUDENT_EXPERIENCE_NEWER),
    dirtyPatch: { experiences: [...exp, emptyExperience()] },
    invalidPatch: invalid,
    validate: validateStudent,
    onSaved: (_before, after) => {
      // what the API stores: trimmed entries, sorted by date (current first)
      const stored = sortExperiences(after.experiences.map(toExperienceIn)) as StudentExperience[];
      try { sessionStorage.setItem(SAVED_KEY, JSON.stringify(stored)); } catch { /* ignore */ }
      toast.success(PROFILE_TOASTS.saved);
      window.setTimeout(() => navigate(savedTo ?? `${ROUTES.profile}?state=saved`), 0);
    },
  });

  return (
    <StudentProfileEditView
      state={"ready" satisfies LoadState}
      values={f.values}
      dirty={f.dirty}
      errors={f.errors}
      formAlert={f.alert}
      saving={f.saving}
      leaveOpen={f.leaveOpen}
      catalog={CATALOG}
      routes={{ profile: back ?? ROUTES.profile }}
      backLabel={back ? "Profile analysis" : undefined}
      onChange={f.onChange}
      onSave={f.onSave}
      onDiscard={f.onDiscard}
      onLeaveCancel={f.onLeaveCancel}
      onLeaveConfirm={() => { if (!f.onLeaveConfirm()) navigate(back ?? ROUTES.profile); }}
      onLoadLatest={f.onLoadLatest}
      onRetry={() => navigate(ROUTES.edit)}
    />
  );
}

/* ── Profile analysis ────────────────────────────────────── */

export const ANALYSIS_STATES = ["result", "incomplete", "incomplete-both"] as const;
type AnalysisState = (typeof ANALYSIS_STATES)[number];

const EXPERIENCE_STEP: Improvement = {
  id: "e1", kind: "profile", section: "experience", priority: "high",
  title: "Say what you tested as a QA intern",
  evidence: "Tested the app",
  issue: "It says you tested, not what you tested or what came out of it.",
  reason: "A reader can't tell how big the work was or which part was yours, so a real internship reads like a line on a form.",
  action: "Add what you tested, how many cases or bugs, and one thing you set up yourself.",
  example: "Wrote and ran [number] test cases for the checkout flow of the mobile app and reported [number] bugs, [number] of them blocking.",
};
const RESULT: ProfileAnalysis = {
  ...ANALYSIS_ASSESSMENTS,
  notes: [
    { field: "backend", assessment: "Your profile shows hands-on API and database work, and your QA internship shows you tested software in a team.", shown: null, missing: null },
    ANALYSIS_ASSESSMENTS.notes[1],
  ],
  improvements: [EXPERIENCE_STEP, ...ANALYSIS_ASSESSMENTS.improvements.filter((i) => i.id !== "p2")],
  strengths: [
    { title: "An internship with named tasks", evidence: "QA intern at Brightline Soft: wrote and ran test cases for the checkout flow" },
    ...ANALYSIS_ASSESSMENTS.strengths.slice(0, 2),
  ],
};

export function AnalysisPrototype() {
  const state = useViewState(ANALYSIS_STATES);
  return (
    <>
      <AnalysisInner key={state} state={state} />
      <StateSwitcher states={ANALYSIS_STATES} />
    </>
  );
}

function AnalysisInner({ state }: { state: AnalysisState }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const here = encodeURIComponent(`${ROUTES.analysis}?state=${state}`);
  const [hidden, setHidden] = useState<string[]>([]);
  const edited: AnalysisSection[] = params.get("edited") === "experience" ? ["experience"] : [];
  const incomplete = state !== "result";
  const d: AnalysisData = incomplete
    ? analysisData({ complete: false, skillsCount: state === "incomplete-both" ? 2 : 6, projectsCount: 0, experiencesCount: 0, analysis: null })
    : analysisData({ analysis: { ...RESULT, hidden, outOfDate: edited.length > 0 }, projectsCount: 2, experiencesCount: 2, run: RUN_IDLE });
  const toEdit = (hash: string) => navigate(`${ROUTES.edit}?back=${here}#${hash}`);
  return (
    <ProfileAnalysisView
      state="ready"
      data={d}
      fields={CATALOG.fields}
      skills={SAVED}
      edited={edited}
      focusStep={null}
      routes={{ profile: ROUTES.profile, signIn: "/prototypes/001-user-auth/sign-in", skills: "/prototypes/007-cv-skills/skills?state=cv-ready-skills", chooseFields: `${ROUTES.edit}#looking-for` }}
      onAnalyze={noop}
      onEdit={(step) => toEdit(step.section === "experience" ? "experience" : step.section ?? "about")}
      onReview={noop}
      onEditProjects={() => toEdit("projects")}
      onEditExperience={() => toEdit("experience")}
      onHide={(step) => { setHidden((h) => [...h, step.id]); toast("Step hidden", { action: { label: "Undo", onClick: () => setHidden((h) => h.filter((x) => x !== step.id)) } }); }}
      onShowHidden={() => setHidden([])}
      onGoTo={(to) => navigate(to)}
    />
  );
}

/* ── Career ──────────────────────────────────────────────── */

export const CAREER_STATES = ["result"] as const;

/** Dana (3rd year, backend projects) picked testing; her QA internship is the evidence of the QA direction. */
function careerData(): CareerData {
  const base = withResult("dana", {}, undefined, { kinds: ["build-software", "data", "quality"], notSure: false });
  const result = base.result && {
    ...base.result,
    directions: base.result.directions.map((d) =>
      d.id === "qa-automation"
        ? {
            ...d, backed: true,
            why: "You picked testing software, and as a QA intern you wrote and ran test cases for a mobile app.",
            evidence: [
              d.evidence.find((e) => e.kind === "picked"),
              { kind: "done" as const, source: "experience" as const, label: "QA intern, Brightline Soft", quote: "Wrote and ran test cases for the checkout flow" },
              ...d.evidence.filter((e) => e.source === "skill"),
            ].filter((e): e is NonNullable<typeof e> => Boolean(e)),
          }
        : d,
    ),
  };
  return { ...base, result: result ?? null, run: IDLE };
}

export function CareerPrototype() {
  const data = careerData();
  return (
    <>
      <CareerView
        load={"ready" satisfies LoadState}
        data={data}
        screen="result"
        draft={data.answers ?? { kinds: [], notSure: false }}
        onDraft={noop}
        error={false}
        starting={false}
        onSubmit={noop}
        onUpdate={noop}
        onRetryLoad={noop}
        routes={{
          result: `${BASE}/career`, change: `${BASE}/career`, createProfile: ROUTES.profile, projects: PROJECTS_HREF, skills: SKILLS_HREF,
          opening: (id, directionId) => `${DETAILS_PATH}?id=${id}&p=dana&dir=${directionId}`, field: fieldHref,
        }}
      />
      <StateSwitcher states={CAREER_STATES} />
    </>
  );
}
