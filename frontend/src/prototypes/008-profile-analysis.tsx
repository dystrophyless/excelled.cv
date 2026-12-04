import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { Button, toast } from "@/components/ui";
import { CATALOG, ROUTES as PROFILE_ROUTES, STUDENT, STUDENT_MINIMAL } from "@/features/profiles/mocks";
import type { StudentProfile } from "@/features/profiles/model";
import { StudentProfileView } from "@/features/profiles/views/StudentProfileView";
import { SAVED } from "@/features/skills/mocks";
import { hasSkill } from "@/features/skills/model";
import {
  ANALYSIS, ANALYSIS_EMPTY_NOTE, ANALYSIS_FEW, ANALYSIS_LEGACY, ANALYSIS_LONG, ANALYSIS_NO_FIELDS, ANALYSIS_RU, ANALYSIS_TEMPLATE, ANALYSIS_TEMPLATE_LEGACY, RESETS_AT, RUN_IDLE, data, regenerate, type Changes,
} from "@/features/profile-analysis/mocks";
import {
  SECTION_TARGET, canAutoStart, entryStarts,
  type AnalysisData, type AnalysisLoadState, type ProfileAnalysis, type AnalysisNotice, type AnalysisRun, type AnalysisSection, type ShownStep,
} from "@/features/profile-analysis/model";
import { step as mapRecommendation, type Recommendation } from "@/features/profile-analysis/views/ModelComparison";
import { ProfileAnalysisView } from "@/features/profile-analysis/views/ProfileAnalysisView";
import { useCvModel } from "./006-cv";
import { REFINEMENT_BEFORE, REFINEMENT_BEFORE_LONG, REFINEMENT_ONE, REFINEMENT_PRESERVE, REFINEMENT_QUESTIONS, REFINEMENT_QUESTIONS_LONG, REFINEMENT_QUESTIONS_PLAIN, mockRewrite } from "@/features/profile-analysis/mocks";
import { EMPTY_DRAFT, buildAnswers, useRefinementFlow, type Draft, type FlowState, type RefinementAnswer, type RefinementResult } from "@/features/profile-analysis/refinementFlow";
import { RefinementDialog } from "@/features/profile-analysis/views/RefinementDialog";

/*
 * Prototype wiring for 008-profile-analysis (round 4), clickable end to end. The "server" is a timer plus sessionStorage, so
 * the loop survives leaving the page:
 *   Edit projects → Edit profile (003 prototype) with `?back=` → Save → back here at the step, "edited", out of date.
 *   Review Docker in Skills → Skills (007 prototype) with Docker waiting unsaved and the CV suggestions kept → Save → back here.
 *   Update analysis → a new analysis made from exactly those changes (mocks.regenerate); nothing else moves.
 */

const BASE = "/prototypes/008-profile-analysis";
const STORE = "proto-008-profile-analysis";
const PREPARE_MS = 800;
const WRITE_MS = 3200;

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const running = (startedAgo: number, sentAfter: number | null): AnalysisRun["running"] => ({
  id: "run-1", startedAt: ago(startedAgo), sentAt: sentAfter === null ? null : ago(startedAgo - sentAfter),
});
/** A failed try after the shown analysis (made 2 Dec, 14:05). */
const failedRun = (): AnalysisRun => ({ ...RUN_IDLE, remaining: 3, last: { id: "run-0", outcome: "failed", finishedAt: "2026-12-02T09:15:00Z" } });

export const ANALYSIS_STATES = [
  "result", "loading", "load-error", "session-ended",
  "incomplete", "incomplete-saved", "incomplete-no-project", "incomplete-no-project-saved", "incomplete-both", "ready", "ready-no-fields", "two-left",
  "running", "running-slow", "running-reload",
  "out-of-date", "edited", "updating", "hidden", "few", "empty-note", "empty-notes", "no-fields", "three-fields", "long-texts", "legacy", "russian", "template", "template-legacy", "template-mapped", "template-runs",
  "failed", "failed-with-analysis", "busy", "limit", "limit-with-analysis", "unavailable", "unavailable-with-analysis",
] as const;
type AnalysisPreviewState = (typeof ANALYSIS_STATES)[number];

type Model = {
  load: AnalysisLoadState;
  data: AnalysisData;
  skills: string[];
  /** What the student changed since the shown analysis (the only input of the next one) */
  changes: Changes;
  notice: AnalysisNotice;
  starting: boolean;
};


/* Raw comparison recommendations pushed through the real mapping (ModelComparison `step`): the dev-only comparison UI is not in the production build. */
const blankPart = (hint: string, example: string) => ({ hint, example, from_profile: false });
const raw = (id: string, over: Partial<Recommendation>): Recommendation => ({
  id, title: "Add a result to your dashboard", observation: "It does not say what it measures.", rationale: "", actionable_recommendation: "Say how many sensors and who uses it.",
  suggested_rewrite: null, suggested_template: null, source_field: "/student_data/profile/projects", refinement_available: false, evidence: [], ...over,
});
const PARTS_A = [{ text: "Built a dashboard from " }, blankPart("number", "40"), { text: " city sensors." }];
const PARTS_B = [{ text: "Wrote a bot used by " }, blankPart("who", "900 students"), { text: "." }];
/** `rewrite-wins`: a rewrite AND a template parts on one recommendation -> plain "Try writing:" text; the second has parts only -> template block. */
const MAPPED = (runId: string, parts: typeof PARTS_A, both: boolean): ProfileAnalysis => ({
  ...ANALYSIS,
  improvements: [
    mapRecommendation(raw("r1", { suggested_rewrite: both ? "Rewrite text wins over the template." : null, suggested_template: { parts } }), 0, undefined, runId),
    mapRecommendation(raw("r2", { title: "Say what you build in your summary", source_field: "/student_data/profile/about", suggested_template: { parts } }), 1, undefined, runId),
  ],
});

const NONE: Changes = { added: [], edited: [] };

/**
 * The incomplete variants recount on return: skills = the saved list, projects = what Edit profile saved. When both are met the
 * page shows the stored result (out of date: the profile changed) or the first-analysis intro, never a run by itself.
 */
function recount(x: Model, start: AnalysisPreviewState, projects: number): Model {
  if (!start.startsWith("incomplete")) return x;
  const complete = x.skills.length >= 5 && projects >= 1;
  const saved = start.endsWith("saved");
  return {
    ...x,
    data: {
      ...x.data,
      complete,
      skillsCount: x.skills.length,
      projectsCount: projects,
      analysis: saved ? { ...ANALYSIS, outOfDate: complete } : null,
    },
  };
}

function initial(s: AnalysisPreviewState): Model {
  const base: Model = { load: "ready", data: data({ analysis: ANALYSIS }), skills: SAVED, changes: NONE, notice: null, starting: false };
  const none = { ...base, data: data() };
  // stale because the student listed Docker after the analysis
  const docker: Model = { ...base, skills: [...SAVED, "Docker"], changes: { added: ["Docker"], edited: [] }, data: data({ analysis: { ...ANALYSIS, outOfDate: true } }) };
  switch (s) {
    case "loading": return { ...base, load: "loading" };
    case "load-error": return { ...base, load: "error" };
    case "session-ended": return { ...base, load: "session-ended" };
    case "incomplete": return { ...base, skills: SAVED.slice(0, 2), data: data({ complete: false, skillsCount: 2 }) };
    case "incomplete-saved": return { ...base, skills: SAVED.slice(0, 2), data: data({ complete: false, skillsCount: 2, hasSaved: true, analysis: ANALYSIS }) };
    case "incomplete-no-project": return { ...base, data: data({ complete: false, projectsCount: 0 }) };
    case "incomplete-no-project-saved": return { ...base, data: data({ complete: false, projectsCount: 0, hasSaved: true, analysis: ANALYSIS }) };
    case "incomplete-both": return { ...base, skills: SAVED.slice(0, 2), data: data({ complete: false, skillsCount: 2, projectsCount: 0 }) };
    case "empty-notes": return { ...base, data: data({ analysis: { ...ANALYSIS, notes: ANALYSIS.notes.map((n) => ({ ...n, shown: null, missing: null })) } }) };
    case "empty-note": return { ...base, data: data({ analysis: ANALYSIS_EMPTY_NOTE }) };
    case "ready": return none;
    case "ready-no-fields": return { ...none, data: data({ fields: [] }) };
    case "two-left": return { ...none, data: data({ run: { ...RUN_IDLE, remaining: 2 } }) };
    case "running": return { ...none, data: data({ run: { ...RUN_IDLE, running: running(1500, 700) } }) };
    case "running-slow": return { ...none, data: data({ run: { ...RUN_IDLE, running: running(18000, 800) } }) };
    case "running-reload": return { ...none, data: data({ run: { ...RUN_IDLE, running: running(400, null) } }) };
    case "out-of-date": return docker;
    case "edited": return { ...docker, changes: { added: ["Docker"], edited: ["projects"] } };
    case "updating": return { ...docker, data: { ...docker.data, run: { ...RUN_IDLE, running: running(1200, 700) } } };
    case "hidden": return { ...base, data: data({ analysis: { ...ANALYSIS, hidden: ["p2"] } }) };
    case "few": return { ...base, data: data({ analysis: ANALYSIS_FEW }) };
    case "no-fields": return { ...base, data: data({ analysis: ANALYSIS_NO_FIELDS, fields: [] }) };
    case "three-fields": return {
      ...base,
      data: data({
        fields: ["backend", "data_engineering", "data_science"],
        analysis: {
          ...ANALYSIS,
          notes: [...ANALYSIS.notes, { field: "data_science", shown: null, missing: null }],
        },
      }),
    };
    case "legacy": return { ...base, data: data({ analysis: ANALYSIS_LEGACY }) };
    case "template": return { ...base, data: data({ analysis: ANALYSIS_TEMPLATE }) };
    case "template-legacy": return { ...base, data: data({ analysis: ANALYSIS_TEMPLATE_LEGACY }) };
    case "template-mapped": return { ...base, data: data({ analysis: MAPPED("run-a", PARTS_A, true) }) };
    case "template-runs": return { ...base, data: data({ analysis: MAPPED("run-a", PARTS_A, false) }) };
    case "russian": return { ...base, data: data({ analysis: ANALYSIS_RU }) };
    case "long-texts": return { ...base, data: data({ analysis: ANALYSIS_LONG, fields: ["backend", "data_engineering", "data_science"] }) };
    case "failed": return { ...none, data: data({ run: failedRun() }) };
    case "failed-with-analysis": return { ...docker, data: { ...docker.data, run: failedRun() } };
    case "busy": return { ...docker, notice: "busy" };
    case "limit": return { ...none, data: data({ run: { ...RUN_IDLE, remaining: 0, resetsAt: RESETS_AT } }) };
    case "limit-with-analysis": return { ...docker, data: { ...docker.data, run: { ...RUN_IDLE, remaining: 0, resetsAt: RESETS_AT } } };
    case "unavailable": return { ...none, data: data({ run: { ...RUN_IDLE, available: false } }) };
    case "unavailable-with-analysis": return { ...base, data: data({ analysis: ANALYSIS, run: { ...RUN_IDLE, available: false } }) };
    default: return base;
  }
}

const readStore = (state: string): Model | null => {
  try {
    const raw = sessionStorage.getItem(STORE);
    const saved = raw ? (JSON.parse(raw) as { state: string; model: Model }) : null;
    return saved && saved.state === state ? saved.model : null;
  } catch { return null; }
};

/** The local "server". Coming back with `?added=` or `?edited=` applies that change to the stored model, once. */
function useAnalysisModel(start: AnalysisPreviewState) {
  const [params, setParams] = useSearchParams();
  const [focusStep, setFocusStep] = useState<string | null>(null);
  const [m, setM] = useState<Model>(() => {
    const added = params.get("added")?.split(",").filter(Boolean) ?? [];
    const edited = (params.get("edited") ?? "") as AnalysisSection | "";
    const projects = params.get("projects");
    const stored = readStore(start);
    // `from=1` marks a return (Save or Back) from Edit profile / Skills: Back without saving keeps what was stored, nothing else is read
    if (!stored || (added.length === 0 && !edited && params.get("from") !== "1")) return initial(start);
    const a = stored.data.analysis;
    const next: Model = {
      ...stored,
      starting: false,
      skills: [...stored.skills, ...added.filter((s) => !hasSkill(stored.skills, s))],
      changes: {
        added: [...stored.changes.added, ...added.filter((s) => !hasSkill(stored.changes.added, s))],
        edited: edited && !stored.changes.edited.includes(edited) ? [...stored.changes.edited, edited] : stored.changes.edited,
      },
      data: a && (added.length > 0 || edited) ? { ...stored.data, analysis: { ...a, outOfDate: true } } : stored.data,
    };
    return recount(next, start, projects !== null && Number.isFinite(Number(projects)) ? Number(projects) : stored.data.projectsCount);
  });
  const timers = useRef<number[]>([]);
  const later = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };

  useEffect(() => { sessionStorage.setItem(STORE, JSON.stringify({ state: start, model: m })); }, [m, start]);

  // Back from Edit profile or Skills: toast once, return to the step, drop the params so a reload doesn't apply them again
  useEffect(() => {
    const added = params.get("added");
    const edited = params.get("edited");
    const focus = params.get("focus");
    if (!added && !edited && !focus) return;
    const a = m.data.analysis;
    const step = a?.improvements.find((i) => (added && i.skill && added.toLowerCase().split(",").includes(i.skill.toLowerCase())) || (edited && i.section === edited));
    // the element the student left from (checklist row or field note), else the step, else (element gone) the tray heading
    setFocusStep(focus ?? step?.id ?? null);
    if (added || edited) toast.success("Saved");
    const next = new URLSearchParams(params);
    next.delete("added");
    next.delete("edited");
    next.delete("projects");
    next.delete("focus");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A run that was going when the page opened finishes too
  useEffect(() => {
    const r = m.data.run.running;
    if (r && !r.sentAt) later(PREPARE_MS, () => setM((x) => (x.data.run.running ? { ...x, data: { ...x.data, run: { ...x.data.run, running: { ...x.data.run.running, sentAt: new Date().toISOString() } } } } : x)));
    if (r && start !== "running-slow") later(PREPARE_MS + WRITE_MS, finish);
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function finish() {
    setM((x) => {
      if (!x.data.run.running) return x;
      const madeAt = new Date().toISOString();
      const prev = x.data.analysis;
      const next = prev ? regenerate(prev, x.changes, madeAt) : { ...(x.data.fields.length === 0 ? ANALYSIS_NO_FIELDS : ANALYSIS), madeAt, outOfDate: false };
      return {
        ...x,
        changes: NONE,
        data: { ...x.data, analysis: next, now: madeAt, run: { ...x.data.run, running: null, last: { id: "run-2", outcome: "done", finishedAt: madeAt } } },
      };
    });
  }

  /** `now`: the auto-start goes straight to running (no button was pressed). `fail`: the prototype's failing first run. */
  function analyze(now = false, fail = false) {
    if (m.data.run.remaining <= 0) return;
    const begin = () => {
      const startedAt = new Date().toISOString();
      // idempotent: a second call while one runs changes nothing (React StrictMode runs mount effects twice)
      setM((x) => (x.data.run.running ? x : {
        ...x,
        starting: false,
        notice: null,
        data: { ...x.data, now: startedAt, run: { ...x.data.run, remaining: x.data.run.remaining - 1, last: null, running: { id: `run-${Date.now()}`, startedAt, sentAt: null } } },
      }));
      later(PREPARE_MS, () => setM((x) => (x.data.run.running && !x.data.run.running.sentAt ? { ...x, data: { ...x.data, run: { ...x.data.run, running: { ...x.data.run.running, sentAt: new Date().toISOString() } } } } : x)));
      later(PREPARE_MS + WRITE_MS, fail ? failRun : finish);
    };
    if (now) { begin(); return; }
    setM((x) => ({ ...x, starting: true, notice: null }));
    later(500, begin);
  }

  function failRun() {
    const at = new Date().toISOString();
    setM((x) => ({ ...x, data: { ...x.data, now: at, run: { ...x.data.run, running: null, last: { id: "run-f", outcome: "failed", finishedAt: at } } } }));
  }

  const setHidden = (fn: (h: string[]) => string[]) =>
    setM((x) => (x.data.analysis ? { ...x, data: { ...x.data, analysis: { ...x.data.analysis, hidden: fn(x.data.analysis.hidden) } } } : x));

  function hide(step: ShownStep) {
    setHidden((h) => [...h, step.id]);
    toast("Suggestion hidden", { action: { label: "Undo", onClick: () => setHidden((h) => h.filter((id) => id !== step.id)) } });
  }

  return {
    m, focusStep, analyze, hide,
    showHidden: () => setHidden(() => []),
    retryLoad: () => {
      setM((x) => ({ ...x, load: "loading" }));
      later(900, () => setM(initial("result")));
    },
  };
}

function AnalysisInner({ state }: { state: AnalysisPreviewState }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { m, focusStep, analyze, hide, showHidden, retryLoad } = useAnalysisModel(state);
  // `template-runs` stands in for the run switch of the local comparison: two saved runs whose first step sits at the same index
  const [shownRun, setShownRun] = useState<"run-a" | "run-b">("run-a");
  const runs = state === "template-runs";
  const shown = runs ? { ...m.data, analysis: MAPPED(shownRun, shownRun === "run-a" ? PARTS_A : PARTS_B, false) } : m.data;
  // Round 8: arrived from the entry on My profile → the first analysis starts at once; `start` leaves the URL
  // (replace) so a reload cannot start a second run. Never for an update or a retry.
  useEffect(() => {
    if (params.get("start") !== "1") return;
    const fail = params.get("fail") === "1";
    const next = new URLSearchParams(params);
    next.delete("start");
    next.delete("fail");
    setParams(next, { replace: true });
    if (m.load === "ready" && canAutoStart(m.data, m.notice === "busy")) analyze(true, fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const here = `${BASE}/analysis?state=${state}&from=1`;
  const back = encodeURIComponent(here);
  const incompleteStart = state.startsWith("incomplete");
  // Add skills / Add a project open the editors with the counts this page shows; `focus` names where the student comes back to
  const editProjects = (source: string) => navigate(`${PROFILE_ROUTES.edit}?back=${encodeURIComponent(`${here}&focus=${source}`)}&projects=${m.data.projectsCount}#projects`);
  return (
    <ProfileAnalysisView
      state={m.load}
      data={shown}
      fields={CATALOG.fields}
      skills={m.skills}
      edited={m.changes.edited}
      notice={m.notice}
      starting={m.starting}
      focusStep={focusStep}
      routes={{
        profile: `${BASE}/profile${m.data.analysis?.outOfDate ? "?state=changed" : ""}`,
        signIn: "/prototypes/001-user-auth/sign-in",
        skills: `/prototypes/007-cv-skills/skills?state=cv-ready-skills&back=${encodeURIComponent(`${here}&focus=req-skills`)}${incompleteStart ? `&saved=${m.skills.length}` : ""}`,
        chooseFields: `${PROFILE_ROUTES.edit}?back=${back}#looking-for`,
      }}
      comparison={runs ? {
        error: null,
        controls: (
          <div aria-label="Saved runs">
            <Button variant="secondary" size="sm" onClick={() => setShownRun("run-a")}>Run A</Button>
            <Button variant="secondary" size="sm" onClick={() => setShownRun("run-b")}>Run B</Button>
          </div>
        ),
      } : undefined}
      onAnalyze={() => analyze()}
      onEdit={(step) => navigate(`${PROFILE_ROUTES.edit}?back=${back}&projects=${m.data.projectsCount}#${SECTION_TARGET[step.section!].anchor}`)}
      onReview={(step) => navigate(`/prototypes/007-cv-skills/skills?state=suggestions&add=${encodeURIComponent(step.skill!)}&back=${back}`)}
      onEditProjects={editProjects}
      onHide={hide}
      onShowHidden={showHidden}
      onGoTo={(to) => navigate(to)}
      onRetryLoad={retryLoad}
    />
  );
}

export function AnalysisPrototype() {
  const state = useViewState(ANALYSIS_STATES);
  return (
    <>
      <AnalysisInner key={state} state={state} />
      <StateSwitcher states={ANALYSIS_STATES} />
    </>
  );
}

/* ── S1: the way there from My profile ───────────────── */

export const PROFILE_STATES = ["current", "first", "first-fails", "changed", "incomplete", "limit", "minimal-profile"] as const;
type ProfilePreviewState = (typeof PROFILE_STATES)[number];

/** What the analysis API says for each My profile state (decides where the entry leads). */
const ENTRY: Record<ProfilePreviewState, { s2: AnalysisPreviewState; data: AnalysisData; changed?: boolean }> = {
  current: { s2: "result", data: data({ analysis: ANALYSIS }) },
  first: { s2: "ready", data: data() },
  "first-fails": { s2: "ready", data: data() },
  changed: { s2: "out-of-date", data: data({ analysis: { ...ANALYSIS, outOfDate: true } }), changed: true },
  incomplete: { s2: "incomplete", data: data({ complete: false, skillsCount: 2 }) },
  limit: { s2: "limit", data: data({ run: { ...RUN_IDLE, remaining: 0, resetsAt: RESETS_AT } }) },
  "minimal-profile": { s2: "result", data: data({ analysis: ANALYSIS }) },
};

function ProfileInner({ state }: { state: ProfilePreviewState }) {
  const navigate = useNavigate();
  const cv = useCvModel("uploaded");
  const profile: StudentProfile = state === "minimal-profile" ? { ...STUDENT_MINIMAL, lookingForFields: ["backend", "data_engineering"] } : STUDENT;
  const e = ENTRY[state];
  const starts = entryStarts(e.data);
  return (
    <StudentProfileView
      state="ready"
      profile={profile}
      catalog={CATALOG}
      routes={{ edit: PROFILE_ROUTES.edit }}
      cv={cv}
      skills={{ state: "ready", skills: state === "incomplete" ? SAVED.slice(0, 2) : SAVED, suggestionCount: 0, hasCv: true, routes: { skills: "/prototypes/007-cv-skills/skills" } }}
      analysis={{
        to: `${BASE}/analysis?state=${e.s2}${starts ? `&start=1${state === "first-fails" ? "&fail=1" : ""}` : ""}`,
        changed: e.changed,
        onGoTo: (to) => navigate(to),
      }}
    />
  );
}

export function AnalysisProfilePrototype() {
  const state = useViewState(PROFILE_STATES);
  return (
    <>
      <ProfileInner key={state} state={state} />
      <StateSwitcher states={PROFILE_STATES} />
    </>
  );
}

/* ── Revision 16: the AI questions flow, one question at a time ─────────────────────────────────────────────────────── */

export const REFINE_STATES = [
  "entry", "question", "question-picked", "question-own", "question-measure", "not-measured", "no-options", "last-question", "character-limit",
  "generating", "failed", "unavailable", "rewrite", "rewrite-contrary", "rewrite-copied", "copy-error", "preserve", "nothing-to-add", "nothing-measured",
  "one-question", "long", "long-rewrite",
] as const;
type RefineState = (typeof REFINE_STATES)[number];

const own = (value: string, from: Draft["from"] = "none"): Draft => ({ pick: "own", option: "", text: value, from });
const tile = (value: string): Draft => ({ pick: "option", option: value, text: "", from: "none" });
const NOT: Draft = { pick: "not_measured", option: "", text: "", from: "none" };
const ANSWERED = [tile("10–30"), tile("A city office or company"), EMPTY_DRAFT];
const LONG_TEXT = "The dashboard reads sensors across the city. ".repeat(84);
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
const rewriteOf = (questions: typeof REFINEMENT_QUESTIONS, drafts: Draft[], before = REFINEMENT_BEFORE): RefinementResult =>
  mockRewrite(questions, buildAnswers(questions, drafts), before) ?? REFINEMENT_PRESERVE;

/** Question sets and the flow's starting point per state (the flow state outlives the dialog, as in the page) */
function refineStart(s: RefineState): { questions: typeof REFINEMENT_QUESTIONS; open: boolean; flow: Partial<FlowState> } {
  const q = REFINEMENT_QUESTIONS;
  const result = (drafts: Draft[], over: Partial<FlowState> = {}) => ({
    questions: q, open: true,
    flow: { index: 2, drafts, stage: "result" as const, result: rewriteOf(q, drafts), ...over },
  });
  switch (s) {
    case "entry": return { questions: q, open: false, flow: {} };
    case "question-picked": return { questions: q, open: true, flow: { drafts: [tile("10–30"), EMPTY_DRAFT, EMPTY_DRAFT] } };
    case "question-own": return { questions: q, open: true, flow: { drafts: [own("24 sensors, 2 more are planned", "option"), EMPTY_DRAFT, EMPTY_DRAFT] } };
    case "question-measure": return { questions: q, open: true, flow: { index: 2, drafts: [tile("10–30"), tile("A city office or company"), EMPTY_DRAFT] } };
    case "not-measured": return { questions: q, open: true, flow: { index: 2, drafts: [tile("10–30"), tile("A city office or company"), NOT] } };
    case "no-options": return { questions: REFINEMENT_QUESTIONS_PLAIN, open: true, flow: { index: 2, drafts: [own("24"), own("The city ecology office"), EMPTY_DRAFT] } };
    case "last-question": return { questions: q, open: true, flow: { index: 2, drafts: ANSWERED } };
    case "character-limit": return { questions: q, open: true, flow: { drafts: [own(LONG_TEXT.slice(0, 3700)), EMPTY_DRAFT, EMPTY_DRAFT] } };
    case "generating": return { questions: q, open: true, flow: { index: 2, drafts: ANSWERED, stage: "generating" } };
    case "failed": return { questions: q, open: true, flow: { index: 2, drafts: ANSWERED, failure: "failed" } };
    case "unavailable": return { questions: q, open: true, flow: { stage: "unavailable" } };
    case "rewrite": return result(ANSWERED);
    case "rewrite-contrary": return result([tile("10–30"), EMPTY_DRAFT, own("It took longer at first, then about the same")]);
    case "rewrite-copied": return result(ANSWERED, { copy: "copied" });
    case "copy-error": return result(ANSWERED, { copy: "failed" });
    case "preserve": return { questions: q, open: true, flow: { index: 2, drafts: [EMPTY_DRAFT, EMPTY_DRAFT, tile("More time")], stage: "result", result: REFINEMENT_PRESERVE } };
    case "nothing-to-add": return { questions: q, open: true, flow: { index: 2, drafts: [EMPTY_DRAFT, EMPTY_DRAFT, EMPTY_DRAFT], stage: "result", result: { action: "nothing_to_add", measured: false } } };
    case "nothing-measured": return { questions: q, open: true, flow: { index: 2, drafts: [NOT, EMPTY_DRAFT, NOT], stage: "result", result: { action: "nothing_to_add", measured: true } } };
    case "one-question": return { questions: REFINEMENT_ONE, open: true, flow: {} };
    case "long": return { questions: REFINEMENT_QUESTIONS_LONG, open: true, flow: { drafts: [tile("I built most of it, a teammate helped"), own("24"), EMPTY_DRAFT, EMPTY_DRAFT] } };
    case "long-rewrite": {
      const drafts = [tile("I built most of it, a teammate helped"), own("24"), tile("Less time"), tile("I compared them with the official readings")];
      return { questions: REFINEMENT_QUESTIONS_LONG, open: true, flow: { index: 3, drafts, stage: "result", result: rewriteOf(REFINEMENT_QUESTIONS_LONG, drafts, REFINEMENT_BEFORE_LONG) } };
    }
    default: return { questions: q, open: true, flow: {} };
  }
}

function RefineInner({ state }: { state: RefineState }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const start = refineStart(state);
  const long = start.questions === REFINEMENT_QUESTIONS_LONG;
  const [open, setOpen] = useState(start.open);
  const failOnce = useRef(params.get("fail") === "1");
  const flow = useRefinementFlow(
    start.questions,
    async (answers: RefinementAnswer[]): Promise<RefinementResult> => {
      await wait(1_600);
      if (failOnce.current) { failOnce.current = false; throw new Error("provider"); }
      return mockRewrite(start.questions, answers, long ? REFINEMENT_BEFORE_LONG : REFINEMENT_BEFORE) ?? REFINEMENT_PRESERVE;
    },
    start.flow,
  );
  const analysis: ProfileAnalysis = {
    ...ANALYSIS,
    source: "model-comparison",
    improvements: ANALYSIS.improvements.map((item) => item.id === "p1"
      ? { ...item, refinementId: "p1", refinementDescription: "About what you built", refinementQuestions: start.questions }
      : item),
  };
  const here = `${BASE}/refine?state=${state}`;
  const edit = () => navigate(`${PROFILE_ROUTES.edit}?back=${encodeURIComponent(here)}#projects`);
  return (
    <>
      <ProfileAnalysisView
        state="ready"
        data={data({ analysis })}
        fields={CATALOG.fields}
        skills={SAVED}
        edited={[]}
        notice={null}
        starting={false}
        focusStep={null}
        routes={{ profile: `${BASE}/profile`, signIn: "/prototypes/001-user-auth/sign-in", skills: "", chooseFields: PROFILE_ROUTES.edit }}
        comparison={{ controls: null, error: null, onRefine: () => setOpen(true) }}
        onAnalyze={() => undefined}
        onEdit={edit}
        onReview={() => undefined}
        onEditProjects={() => undefined}
        onHide={() => undefined}
        onShowHidden={() => undefined}
        onGoTo={(to) => navigate(to)}
        onRetryLoad={() => undefined}
      />
      <RefinementDialog
        open={open}
        questions={start.questions}
        drafts={flow.state.drafts}
        index={flow.state.index}
        stage={flow.state.stage}
        failure={flow.state.failure}
        result={flow.state.result}
        original={long ? REFINEMENT_BEFORE_LONG : REFINEMENT_BEFORE}
        copy={flow.state.copy}
        editLabel="Edit projects"
        onDraftChange={flow.setDraft}
        onBack={flow.back}
        onNext={flow.next}
        onChangeAnswers={flow.changeAnswers}
        onCopy={(value) => void flow.copy(value)}
        onEdit={() => { setOpen(false); edit(); }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export function RefinePrototype() {
  const state = useViewState(REFINE_STATES);
  return (
    <>
      <RefineInner key={state} state={state} />
      <StateSwitcher states={REFINE_STATES} />
    </>
  );
}
