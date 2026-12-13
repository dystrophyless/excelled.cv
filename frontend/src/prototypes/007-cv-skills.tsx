import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { toast } from "@/components/ui";
import { CATALOG, ROUTES as PROFILE_ROUTES, STUDENT, protoAddTo, protoSectionTo } from "@/features/profiles/mocks";
import { StudentProfileView } from "@/features/profiles/views/StudentProfileView";
import {
  ANALYSIS_LIMIT, ANALYSIS_READY, KNOWN_SKILLS, NOW_ISO, SAVED, SAVED_MAX, SAVED_MAX_LONG, SAVED_NEAR_FULL, SAVED_FEW, SAVED_LONG, SKILLS_CV, SUGGESTED, SUGGESTED_50, SUGGESTED_LOTS, SUGGESTED_MANY, SUGGESTED_NEXT,
} from "@/features/skills/mocks";
import {
  SKILL_LIMITS, checkSkill, cleanSkill, hasSkill, sameSkill,
  type SkillAddError, type SkillsAnalysis, type SkillsCv, type SkillsError, type SkillsLoadState, type SkillsNotice, type SkillsOutcome,
} from "@/features/skills/model";
import type { ProfileSkillsProps } from "@/features/skills/views/ProfileSkills";
import { SkillsView, type SkillsConfirm, type SkillsViewProps } from "@/features/skills/views/SkillsView";
import { useCvModel, type CvPreviewState } from "./006-cv";

/*
 * Prototype wiring for 007-cv-skills, clickable end to end: "Find skills" runs a timer (checking, then sent and reading, then
 * the suggestions); selecting, adding, removing, saving, discarding, dismissing and leaving all work against local state; the
 * "server" is a timer. States that show a request in flight (saving, dismissing) hold until the state changes.
 * The fifth search of the day hits the daily limit.
 */

const BASE = "/prototypes/007-cv-skills";
const ROUTES = { profile: `${BASE}/profile`, skills: `${BASE}/skills`, cv: `${BASE}/profile#cv-block`, signIn: "/prototypes/001-user-auth/sign-in" };
const SERVER_MS = 1100;
const SENT_MS = 1300;
const FIND_MS = 7000;

/* ── Skills page (S2) ─────────────────────────────────── */

export const SKILLS_STATES = [
  "suggestions", "loading", "load-error",
  "no-cv-empty", "no-cv-skills", "cv-ready", "cv-ready-skills", "suggestions-only", "suggestions-many", "suggestions-50", "search-again", "long-names", "skills-30-long",
  "running-early", "running-late", "running-reload",
  "nothing-found", "nothing-found-empty", "protected", "unreadable", "too-long", "cv-changed", "service-down", "failed", "limit", "not-available",
  "invalid-duplicate", "invalid-too-long", "full-list", "overflow",
  "dirty", "saving", "save-failed", "changed-elsewhere",
  "leave-confirm", "discard-confirm", "dismiss-confirm", "dismissing", "dismiss-failed",
  "session-ended",
] as const;
type SkillsPreviewState = (typeof SKILLS_STATES)[number];

type Model = {
  load: SkillsLoadState;
  saved: string[];
  suggestions: string[];
  cv: SkillsCv | null;
  analysis: SkillsAnalysis;
  serverNow: string;
  draft: string[];
  picked: string[];
  addError: SkillAddError | null;
  inputKey: number;
  busy?: SkillsViewProps["busy"];
  error?: SkillsError;
  notice?: SkillsNotice;
  confirm: SkillsConfirm | null;
  searches: number;
};

const last = (outcome: SkillsOutcome): SkillsAnalysis => ({ ...ANALYSIS_READY, last: { outcome, finishedAt: NOW_ISO }, remaining: 4 });

/** An analysis that started `ago` ms ago; the file was sent `sentAfter` ms after the start (null: still being checked). */
const runningFor = (ago: number, sentAfter: number | null): SkillsAnalysis => {
  const start = Date.now() - ago;
  return { ...ANALYSIS_READY, running: { startedAt: new Date(start).toISOString(), sentAt: sentAfter === null ? null : new Date(start + sentAfter).toISOString() } };
};

function initial(s: SkillsPreviewState): Model {
  const base: Model = {
    load: "ready", saved: SAVED, suggestions: SUGGESTED, cv: SKILLS_CV, analysis: ANALYSIS_READY, serverNow: new Date().toISOString(), draft: SAVED, picked: [],
    addError: null, inputKey: 0, confirm: null, searches: 0,
  };
  const noSuggestions = { ...base, suggestions: [] };
  switch (s) {
    case "loading": return { ...base, load: "loading", saved: [], draft: [], suggestions: [], cv: null };
    case "load-error": return { ...base, load: "error", saved: [], draft: [], suggestions: [], cv: null };
    case "no-cv-empty": return { ...noSuggestions, cv: null, saved: [], draft: [] };
    case "no-cv-skills": return { ...noSuggestions, cv: null };
    case "cv-ready": return { ...noSuggestions, saved: [], draft: [] };
    case "cv-ready-skills": return noSuggestions;
    case "suggestions-only": return { ...base, saved: [], draft: [] };
    case "suggestions-many": return { ...base, suggestions: SUGGESTED_LOTS };
    case "suggestions-50": return { ...base, suggestions: SUGGESTED_50 };
    case "skills-30-long": return { ...noSuggestions, saved: SAVED_MAX_LONG, draft: SAVED_MAX_LONG };
    case "long-names": return { ...base, saved: SAVED_LONG, draft: SAVED_LONG, suggestions: ["Technical writing", "Prompt engineering for LLM apps"] };
    case "running-early": return { ...noSuggestions, analysis: runningFor(1500, null) };
    case "running-late": return { ...noSuggestions, analysis: runningFor(38000, 1500) };
    case "running-reload": return { ...noSuggestions, analysis: runningFor(47000, 1200) };
    case "nothing-found": return { ...noSuggestions, analysis: last("nothing_found") };
    case "nothing-found-empty": return { ...noSuggestions, saved: [], draft: [], analysis: last("nothing_found") };
    case "protected": return { ...noSuggestions, analysis: last("protected") };
    case "unreadable": return { ...noSuggestions, analysis: last("unreadable") };
    case "too-long": return { ...noSuggestions, analysis: last("too_long") };
    case "cv-changed": return { ...noSuggestions, analysis: last("cv_changed") };
    case "service-down": return { ...noSuggestions, analysis: last("unavailable") };
    case "failed": return { ...noSuggestions, analysis: last("failed") };
    case "limit": return { ...noSuggestions, analysis: ANALYSIS_LIMIT, searches: 5 };
    case "not-available": return { ...noSuggestions, analysis: { ...ANALYSIS_READY, available: false } };
    case "invalid-duplicate": return { ...noSuggestions, addError: { reason: "duplicate", name: "Python" } };
    case "invalid-too-long": return { ...noSuggestions, addError: { reason: "too_long", name: "Experience with building and operating large distributed data platforms" } };
    case "full-list": return { ...base, saved: SAVED_MAX, draft: SAVED_MAX, suggestions: [] };
    case "overflow": return { ...base, saved: SAVED_NEAR_FULL, draft: SAVED_NEAR_FULL, suggestions: SUGGESTED_MANY, picked: SUGGESTED_MANY.slice(0, 3) };
    case "dirty": return { ...base, draft: [...SAVED.filter((x) => x !== "Linux"), "Docker"], picked: ["Redis", "Django"] };
    case "saving": return { ...base, draft: [...SAVED, "Docker"], picked: ["Redis", "Django"], busy: "saving" };
    case "save-failed": return { ...base, draft: [...SAVED, "Docker"], picked: ["Redis", "Django"], error: "save-failed" };
    case "changed-elsewhere": return { ...base, saved: [...SAVED, "Docker"], draft: [...SAVED, "Docker"], suggestions: [], notice: "changed" };
    case "leave-confirm": return { ...base, draft: [...SAVED, "Docker"], picked: ["Redis"], confirm: "leave" };
    case "discard-confirm": return { ...base, draft: [...SAVED, "Docker"], picked: ["Redis"], confirm: "discard" };
    case "dismiss-confirm": return { ...base, confirm: "dismiss" };
    case "dismissing": return { ...base, confirm: "dismiss", busy: "dismissing" };
    case "dismiss-failed": return { ...base, confirm: "dismiss", error: "dismiss-failed" };
    case "session-ended": return { ...base, load: "session-ended" };
    default: return base;
  }
}

function useSkillsModel(start: SkillsPreviewState): SkillsViewProps {
  const navigate = useNavigate();
  // 008: "Review Docker in Skills" opens `?add=Docker&back=<analysis url>`: Docker waits as an unsaved addition, the CV
  // suggestions stay after Save, and Save / Back return to the analysis
  const [params] = useSearchParams();
  const add = params.get("add");
  const back = params.get("back");
  const savedCount = Number(params.get("saved"));
  const [m, setM] = useState<Model>(() => {
    const first = initial(start);
    const x = params.get("saved") && Number.isFinite(savedCount) && back ? { ...first, saved: SAVED.slice(0, savedCount), draft: SAVED.slice(0, savedCount) } : first;
    return add && !hasSkill(x.draft, add) ? { ...x, draft: [...x.draft, add], suggestions: x.suggestions.filter((s) => !sameSkill(s, add)) } : x;
  });
  const set = (patch: Partial<Model>) => setM((x) => ({ ...x, ...patch }));
  const later = (fn: () => void, ms = SERVER_MS) => window.setTimeout(fn, ms);
  const leaveTo = useRef<string>(ROUTES.profile);

  const pool = (x: Model) => [...x.draft, ...x.picked];

  return {
    state: m.load,
    saved: m.saved,
    suggestions: m.suggestions,
    cv: m.cv,
    analysis: m.analysis,
    serverNow: m.serverNow,
    defaultSearchOpen: start === "search-again",
    options: KNOWN_SKILLS,
    draft: m.draft,
    picked: m.picked,
    addError: m.addError,
    inputKey: m.inputKey,
    busy: m.busy,
    error: m.error,
    notice: m.notice,
    confirm: m.confirm,
    routes: back ? { ...ROUTES, profile: back } : ROUTES,
    backLabel: back ? "Profile analysis" : undefined,
    onGoTo: (to) => navigate(to),
    onFind: () => {
      const startedAt = new Date().toISOString();
      set({ analysis: { ...m.analysis, running: { startedAt, sentAt: null } }, serverNow: startedAt, error: undefined });
      later(() => setM((x) => (x.analysis.running ? { ...x, analysis: { ...x.analysis, running: { ...x.analysis.running, sentAt: new Date().toISOString() } } } : x)), SENT_MS);
      later(() => {
        const n = m.searches + 1;
        const remaining = SKILL_LIMITS.dailyAnalyses - n;
        const found = (n % 2 === 1 ? SUGGESTED : SUGGESTED_NEXT).filter((s) => !hasSkill(m.saved, s));
        setM((x) => ({
          ...x,
          searches: n,
          suggestions: found,
          picked: [],
          analysis: {
            ...x.analysis,
            running: null,
            remaining,
            last: { outcome: "found", finishedAt: NOW_ISO },
            resetsAt: remaining === 0 ? "2026-11-26T09:40:00+05:00" : null,
          },
        }));
      }, FIND_MS);
    },
    onAdd: (name) => {
      const err = checkSkill(name, pool(m));
      if (err) { set({ addError: err }); return; }
      setM((x) => ({ ...x, draft: [...x.draft, cleanSkill(name)], addError: null, inputKey: x.inputKey + 1 }));
    },
    onRemove: (name) => set({ draft: m.draft.filter((s) => !sameSkill(s, name)), addError: null }),
    onPick: (names) => {
      const room = SKILL_LIMITS.maxSkills - m.draft.length;
      set({ picked: m.suggestions.filter((s) => names.includes(s)).slice(0, room) });
    },
    onSave: () => {
      set({ busy: "saving", error: undefined });
      later(() => {
        setM((x) => {
          const next = [...x.draft, ...x.picked];
          // from the analysis: the waiting CV suggestions are kept (proposed `keep_suggestions`)
          return { ...x, busy: undefined, saved: next, draft: next, picked: [], suggestions: back ? x.suggestions.filter((s) => !hasSkill(next, s)) : [] };
        });
        if (back) {
          const added = [...m.draft, ...m.picked].filter((s) => !hasSkill(m.saved, s));
          navigate(`${back}${back.includes("?") ? "&" : "?"}added=${encodeURIComponent(added.join(","))}`);
          return;
        }
        toast.success("Skills saved");
      });
    },
    onAskDiscard: () => set({ confirm: "discard" }),
    onAskLeave: () => { leaveTo.current = back ?? ROUTES.profile; set({ confirm: "leave" }); },
    onAskDismiss: () => set({ confirm: "dismiss", error: undefined }),
    onCancelConfirm: () => set({ confirm: null, error: undefined }),
    onConfirm: () => {
      if (m.confirm === "discard") { set({ draft: m.saved, picked: [], addError: null, confirm: null }); return; }
      if (m.confirm === "leave") { navigate(leaveTo.current); return; }
      set({ busy: "dismissing", error: undefined });
      later(() => {
        setM((x) => ({ ...x, busy: undefined, confirm: null, suggestions: [], picked: [] }));
        toast.success("Suggestions dismissed");
      });
    },
    onClearAddError: () => set({ addError: null }),
    onRetryLoad: () => {
      set({ load: "loading" });
      later(() => setM((x) => ({ ...x, load: "ready", saved: SAVED, draft: SAVED, cv: SKILLS_CV })));
    },
    onDismissError: () => set({ error: undefined }),
    onDismissNotice: () => set({ notice: undefined }),
  };
}

function SkillsInner({ state }: { state: SkillsPreviewState }) {
  return <SkillsView {...useSkillsModel(state)} />;
}

export function SkillsPrototype() {
  const state = useViewState(SKILLS_STATES);
  return (
    <>
      <SkillsInner key={state} state={state} />
      <StateSwitcher states={SKILLS_STATES} />
    </>
  );
}

/* ── My profile with the Skills section (S1) and the PDF-only CV block (S3) ───────────────────── */

export const PROFILE_STATES = [
  "skills", "loading", "load-error", "none", "none-no-cv", "few", "thirty", "long-names", "waiting", "waiting-none",
  "cv-pdf-only", "cv-docx-refused",
] as const;
type ProfilePreviewState = (typeof PROFILE_STATES)[number];

type ProfileModel = { state: ProfileSkillsProps["state"]; skills: string[]; suggestionCount: number; hasCv: boolean };

function profileInitial(s: ProfilePreviewState): ProfileModel {
  const base: ProfileModel = { state: "ready", skills: SAVED, suggestionCount: 0, hasCv: true };
  switch (s) {
    case "loading": return { ...base, state: "loading", skills: [] };
    case "load-error": return { ...base, state: "error", skills: [] };
    case "none": return { ...base, skills: [] };
    case "none-no-cv": return { ...base, skills: [], hasCv: false };
    case "few": return { ...base, skills: SAVED_FEW };
    case "thirty": return { ...base, skills: SAVED_MAX };
    case "long-names": return { ...base, skills: SAVED_LONG };
    case "waiting": return { ...base, suggestionCount: SUGGESTED.length };
    case "waiting-none": return { ...base, skills: [], suggestionCount: SUGGESTED.length };
    default: return base;
  }
}

const CV_START: Partial<Record<ProfilePreviewState, CvPreviewState>> = {
  "none-no-cv": "none",
  "cv-pdf-only": "none",
  "cv-docx-refused": "refused-format",
};

function ProfileInner({ state }: { state: ProfilePreviewState }) {
  const navigate = useNavigate();
  const [m, setM] = useState<ProfileModel>(() => profileInitial(state));
  const cv = useCvModel(CV_START[state] ?? "uploaded");
  return (
    <StudentProfileView
      state="ready"
      profile={STUDENT}
      catalog={CATALOG}
      routes={{ edit: PROFILE_ROUTES.edit }} sectionTo={protoSectionTo} addTo={protoAddTo}
      onRetry={() => navigate(ROUTES.profile)}
      cv={cv}
      skills={{
        ...m,
        hasCv: Boolean(cv.cv),
        routes: { skills: ROUTES.skills },
        onRetry: () => {
          setM((x) => ({ ...x, state: "loading" }));
          window.setTimeout(() => setM((x) => ({ ...x, state: "ready", skills: SAVED })), SERVER_MS);
        },
      }}
    />
  );
}

export function SkillsProfilePrototype() {
  const state = useViewState(PROFILE_STATES);
  return (
    <>
      <ProfileInner key={state} state={state} />
      <StateSwitcher states={PROFILE_STATES} />
    </>
  );
}
