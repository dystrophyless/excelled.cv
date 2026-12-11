import type { IconName } from "@/components/icons";
import { hasSkill } from "@/features/skills/model";

/*
 * Profile analysis (008), round 4: client types and the exact copy of ui-spec.md. The API client maps the contract's
 * snake_case into these (builder). Fields marked "proposed" are the contract changes of ux-rationale.md § 12.
 */

export const ANALYSIS_LIMITS = { minSkills: 5, minProjects: 1, runsPer24h: 5, maxSkills: 100 } as const;

/** Where a profile step is fixed: an Edit profile section (proposed `improvements[].section`). */
export type AnalysisSection = "about" | "projects" | "experience" | "languages" | "studies" | "looking_for";

/** Legacy analyses carry the old `reason` text in `evidence`; the view shows it as it is. */
export type Strength = { title: string; evidence: string | null };

export type Priority = "high" | "medium" | "low";
/** `options`: 2-5 short ready-made answers written by the model for this question (absent on old saved runs: free text only) */
export type RefinementQuestion = { question: string; dimension: string; options?: string[] };

/** A piece of a template: fixed text, or a blank with a hint and an example (from_profile: the profile states the value). */
export type TemplatePart = { text: string } | { hint: string; example: string; from_profile: boolean };

export type Improvement = {
  /** proposed: stable id within the analysis (hide, return to the step) */
  id: string;
  kind: "skill" | "profile";
  /** The short action ("Add a result to your dashboard"). Legacy: the old title. */
  title: string;
  /** Why it matters. The only explanation of a legacy step. */
  reason: string;
  /** New analyses only (all null on legacy ones): the steps arrive sorted by priority, so the order carries it; not shown as a label */
  priority?: Priority | null;
  /** an exact quote of the student's own text, null when the step is about something absent */
  evidence?: string | null;
  /** what is weak in it */
  issue?: string | null;
  /** the concrete thing to do */
  action?: string | null;
  /** an example rewrite in the student's language with [placeholders] for unknown facts; null for skill steps */
  example?: string | null;
  /** a sentence to finish: text parts and blanks (hint, example, from_profile); a rewrite (`example`) wins over it */
  template?: TemplatePart[] | null;
  /** the step's AI questions: the recommendation id the wording request names, and the line under the button */
  refinementId?: string;
  refinementDescription?: string;
  /** `refinement.original_text`: the student's current text the wording replaces; null = none (a skill step, or no text yet). Always mapped from the API */
  refinementOriginal?: string | null;
  /** `refinement.placement` from GET: start / end = the wording is added to the text; used when the wording answer does not carry it */
  refinementPlacement?: "start" | "end" | null;
  refinementQuestions?: RefinementQuestion[];
  /** proposed: kind = profile → the section to open */
  section?: AnalysisSection | null;
  /** proposed: kind = skill → the one skill to review in Skills */
  skill?: string | null;
};

/** proposed (toolcall): per field, what the profile already shows (plus) and what is missing (minus), each ≤ 120; both null = not enough information. */
export type FieldNote = {
  field: string;
  /** new analyses (revision 19): one short paragraph per field, up to 280 characters, never a score */
  assessment: string | null;
  /** analyses stored before revision 19 only */
  shown: string | null;
  missing: string | null;
};

export type ProfileAnalysis = {
  madeAt: string;
  outOfDate: boolean;
  /** what the profile shows per field (the readout; owner's choice, round 5) */
  notes: FieldNote[];
  strengths: Strength[];
  improvements: Improvement[];
  /** proposed: ids the student hid as inaccurate (kept with the analysis; a new analysis starts empty) */
  hidden: string[];
};

export type AnalysisOutcome = "done" | "incomplete" | "unavailable" | "failed";

export type AnalysisRun = {
  available: boolean;
  running: { id: string; startedAt: string; sentAt: string | null } | null;
  last: { id: string; outcome: AnalysisOutcome; finishedAt: string } | null;
  remaining: number;
  resetsAt: string | null;
};

export type AnalysisData = {
  complete: boolean;
  skillsCount: number;
  /** Projects on the profile. Complete = at least 5 saved skills and 1 project or work experience entry (015) */
  projectsCount: number;
  /** 015: work experience entries on the profile; they count like projects for readiness */
  experiencesCount?: number;
  /** proposed: an analysis is stored but hidden because fewer than 5 skills are saved */
  hasSaved: boolean;
  fields: string[];
  analysis: ProfileAnalysis | null;
  run: AnalysisRun;
  /** wording requests left in 24 h (`refinements`, revision 17); the dialog says on open when none are left */
  refinements: { remaining: number; resetsAt: string | null };
  now: string;
};

export type AnalysisLoadState = "loading" | "error" | "ready" | "session-ended";

/** A refusal of POST /runs shown until the next action: 503 analysis_busy. */
export type AnalysisNotice = "busy" | null;

/** The line under "Answer AI questions" when the server gives no topic: by the recommendation's category (moved from the retired model comparison). */
const CATEGORY_TOPIC = new Map([
  ["ownership_gap", "your contribution"],
  ["evidence_gap", "evidence for the claim"],
  ["consistency_gap", "which detail is correct"],
  ["positioning_gap", "how your work relates to this direction"],
  ["presentation_gap", "what you built"],
]);

/** "About " + the topic the server named, else the category's copy, else no line. */
export function refinementDescription(topic: string | null, category: string | null): string | undefined {
  const text = topic?.trim() || (category ? CATEGORY_TOPIC.get(category) : undefined);
  return text ? `About ${text}` : undefined;
}

/* ── Steps ──────────────────────────────────────────────────────────────── */

export const SECTION_TARGET: Record<AnalysisSection, { anchor: string; action: string; icon: IconName; done: string }> = {
  about: { anchor: "about", action: "Edit About", icon: "profile", done: "About edited" },
  projects: { anchor: "projects", action: "Edit projects", icon: "project", done: "Projects edited" },
  experience: { anchor: "experience", action: "Edit work experience", icon: "experience", done: "Work experience edited" },
  languages: { anchor: "languages", action: "Edit languages", icon: "language", done: "Languages edited" },
  studies: { anchor: "studies", action: "Edit studies", icon: "education", done: "Studies edited" },
  looking_for: { anchor: "looking-for", action: "Choose fields", icon: "vacancy", done: "Fields edited" },
};

/** Where an added wording goes, as the dialog says it ("Add at the start of {target}"); the project's title is not on the client */
export const placementTarget = (section: AnalysisSection | null | undefined): string =>
  section === "about" ? "About" : section === "projects" ? "your project description" : section === "experience" ? "your experience description" : "your profile text";

export type StepState = "open" | "added" | "edited";
export type ShownStep = Improvement & { state: StepState };

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The steps the page renders, in order: profile fixes, then skills. A skill step needs its skill; a profile step may have no
 * section (revision 17: it opens Edit profile as a whole); duplicates (same skill, same section + title) are dropped; hidden ones are left out; a skill now in Skills is "added", a section
 * edited since the analysis is "edited". Fewer than 3 is fine: nothing is padded.
 */
export function shownSteps(a: ProfileAnalysis, skills: string[], edited: AnalysisSection[], noFields: boolean): ShownStep[] {
  const seen = new Set<string>();
  const out: ShownStep[] = [];
  for (const i of a.improvements) {
    if (a.hidden.includes(i.id)) continue;
    // a profile step may have no section (the model could not name one): it stays, with a generic "Edit profile"
    if (i.kind === "skill" && !i.skill) continue;
    // with no fields the readout already offers "Choose fields": one way to the same place
    if (noFields && i.section === "looking_for") continue;
    const key = i.kind === "skill" ? `skill:${norm(i.skill!)}` : `section:${i.section ?? "none"}:${norm(i.title)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const state: StepState = i.kind === "skill" && hasSkill(skills, i.skill!) ? "added" : i.section && edited.includes(i.section) ? "edited" : "open";
    out.push({ ...i, state });
  }
  return [...out.filter((s) => s.kind === "profile"), ...out.filter((s) => s.kind === "skill")];
}

export const stepAnchor = (s: Improvement) => `step-${s.id}`;

/* ── Copy (ui-spec § 2, exact) ─────────────────────────────────────────── */

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const TZ = "Asia/Almaty";
/** "2 Dec" */
export const formatDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: TZ });
const formatTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ });
/** "3 Dec at 09:40" (the rolling 24-hour limit: never "today" / "tomorrow") */
export const formatAt = (iso: string) => `${formatDay(iso)} at ${formatTime(iso)}`;

/** A failed or unavailable run newer than the shown analysis. */
export function lastProblem(d: AnalysisData): "failed" | "unavailable" | null {
  const last = d.run.last;
  if (!last || d.run.running) return null;
  if (d.analysis && Date.parse(last.finishedAt) <= Date.parse(d.analysis.madeAt)) return null;
  return last.outcome === "failed" ? "failed" : last.outcome === "unavailable" ? "unavailable" : null;
}

/**
 * Round 8: the first analysis starts by itself when the page was opened from the entry on My profile (`?start=1`) and nothing
 * stands in the way. Never for an update, never as a retry.
 */
export function canAutoStart(d: AnalysisData, busy: boolean) {
  return d.complete && !d.analysis && !d.run.running && d.run.available && d.run.remaining > 0 && !busy && lastProblem(d) === null;
}

/** My profile's entry opens the page with `?start=1` exactly when that would start the first analysis. */
export const entryStarts = (d: AnalysisData) => canAutoStart(d, false);

export const runPhase = (r: NonNullable<AnalysisRun["running"]>) => (r.sentAt ? "writing" : "preparing");
