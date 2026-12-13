import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { toast } from "@/components/ui";
import { CV_STORED } from "@/features/cv/mocks";
import { CV_LIMITS } from "@/features/cv/model";
import type { CvBlockProps } from "@/features/cv/views/CvBlock";
import { CATALOG, protoAddTo, protoSectionTo, sectionScreen } from "@/features/profiles/mocks";
import {
  SAVED_KEY, STUDENT_LONG_EXPERIENCE, STUDENT_NO_EXPERIENCE, STUDENT_ONE_EXPERIENCE, STUDENT_WITH_EXPERIENCE,
} from "@/features/profiles/experience-mocks";
import type { StudentExperience } from "@/features/profiles/experience";
import type { LoadState, StudentProfile } from "@/features/profiles/model";
import { StudentProfileView } from "@/features/profiles/views/StudentProfileView";
import { ANALYSIS_ASSESSMENTS, RUN_IDLE, data as analysisData } from "@/features/profile-analysis/mocks";
import type { AnalysisData, AnalysisSection, Improvement, ProfileAnalysis } from "@/features/profile-analysis/model";
import { ProfileAnalysisView } from "@/features/profile-analysis/views/ProfileAnalysisView";
import { SAVED } from "@/features/skills/mocks";
import { DETAILS_PATH, IDLE, PROJECTS_HREF, SKILLS_HREF, fieldHref, withResult } from "@/features/career/mocks";
import type { CareerData } from "@/features/career/model";
import { CareerView } from "@/features/career/views/CareerView";

/*
 * Prototype wiring for 015-work-experience. Screens: My profile (Work experience filled / empty), the editor is the 016 prototype, Profile
 * analysis (readiness row + an experience step), Career (an experience evidence row). The employer's Candidate and Applicant pages are
 * the 011 and 012 prototypes with 015's mock data: see registry.ts (the same screens, states "default" / "long-text" show the section,
 * "minimal" has none).
 * Clickable end to end: Edit saves into sessionStorage, My profile (?state=saved) reads it back, sorted by date.
 */

const BASE = "/prototypes/015-work-experience";
const ROUTES = { profile: `${BASE}/profile`, edit: "/prototypes/016-profile-section-edit/profile", analysis: `${BASE}/analysis` };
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
        routes={{ edit: ROUTES.edit }} sectionTo={protoSectionTo} addTo={protoAddTo}
        cv={STORED_CV}
        skills={{ state: "ready", skills: [], suggestionCount: 0, hasCv: false, routes: { skills: "/app/profile/skills" } }}
      />
      <StateSwitcher states={PROFILE_STATES} />
    </>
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
  const [hidden, setHidden] = useState<string[]>([]);
  const edited: AnalysisSection[] = params.get("edited") === "experience" ? ["experience"] : [];
  const incomplete = state !== "result";
  const d: AnalysisData = incomplete
    ? analysisData({ complete: false, skillsCount: state === "incomplete-both" ? 2 : 6, projectsCount: 0, experiencesCount: 0, analysis: null })
    : analysisData({ analysis: { ...RESULT, hidden, outOfDate: edited.length > 0 }, projectsCount: 2, experiencesCount: 2, run: RUN_IDLE });
  const toEdit = (section: string) => navigate(sectionScreen(section, { back: "analysis" }));
  return (
    <ProfileAnalysisView
      state="ready"
      data={d}
      fields={CATALOG.fields}
      skills={SAVED}
      edited={edited}
      focusStep={null}
      routes={{ profile: ROUTES.profile, signIn: "/prototypes/001-user-auth/sign-in", skills: "/prototypes/007-cv-skills/skills?state=cv-ready-skills", chooseFields: sectionScreen("looking-for", { back: "analysis" }) }}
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
