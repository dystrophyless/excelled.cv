import { api } from "@/lib/api";
import type { Placement, RefinementAnswer, RefinementResult } from "./refinementFlow";
import { refinementDescription, type AnalysisData, type AnalysisOutcome, type AnalysisSection, type FieldNote, type Improvement, type Priority, type RefinementQuestion, type TemplatePart } from "./model";

/* Typed calls for specs/008-profile-analysis/contracts/profile-analysis-api.md + the API <-> view-model mapping. */

export type ApiImprovement = {
  id: string; kind: "skill" | "profile"; title: string; reason: string; section: AnalysisSection | null; skill: string | null;
  priority: Priority | null; category: string | null; evidence: string | null; issue: string | null; action: string | null; example: string | null;
  template: { parts: TemplatePart[] } | null;
  refinement: { topic: string | null; original_text: string | null; placement?: Placement; questions: RefinementQuestion[] } | null;
};

export type ApiAnalysisState = {
  account_id: number;
  complete: boolean;
  skills_count: number;
  projects_count: number;
  /** 015: work experience entries (absent on an older server) */
  experiences_count?: number;
  has_saved: boolean;
  fields: string[];
  analysis: {
    made_at: string;
    out_of_date: boolean;
    notes: { field: string; assessment: string | null; shown: string | null; missing: string | null }[];
    strengths: { title: string; evidence: string | null }[];
    improvements: ApiImprovement[];
    hidden: string[];
  } | null;
  run: {
    available: boolean;
    running: { id: string; started_at: string; sent_at: string | null } | null;
    last: { id: string; outcome: AnalysisOutcome; finished_at: string } | null;
    remaining: number;
    resets_at: string | null;
  };
  refinements: { remaining: number; resets_at: string | null };
  limits: { min_skills: number; min_projects: number; daily_analyses: number; daily_refinements: number };
  now: string;
};

/** What the query caches (camelCase). The account it belongs to travels with it: a state of another account is dropped (research R10). */
export type AnalysisSnapshot = AnalysisData & { accountId: number };

/** Scoped to the account: another account never sees (or inherits) this cache. */
export const analysisKey = (accountId: number | undefined) => ["me", accountId ?? null, "profile-analysis"] as const;

/**
 * Generation of the account's analysis cache: `dropAnalysis` raises it. A write (run, hidden set, read) captures it when it is
 * sent; if it changed by the time the answer arrives, the answer describes a profile that was since saved and is ignored.
 */
const generations = new Map<number | null, number>();
export const analysisGeneration = (accountId: number | undefined): number => generations.get(accountId ?? null) ?? 0;

/**
 * A save that can change completeness (profile, skills) must not leave the old snapshot to be drawn ahead of the next read:
 * the snapshot is dropped, so the analysis page shows its loading state until a fresh GET succeeds (or its load error).
 */
export function dropAnalysis(queryClient: { removeQueries: (f: { queryKey: readonly unknown[]; exact: boolean }) => void }, accountId: number | undefined) {
  generations.set(accountId ?? null, analysisGeneration(accountId) + 1);
  queryClient.removeQueries({ queryKey: analysisKey(accountId), exact: true });
}

const BASE = "/api/student/profile-analysis";

/** A rewrite wins over a template; questions are offered only when the server sent some. */
const toImprovement = (i: ApiImprovement): Improvement => {
  const questions = i.refinement?.questions.length ? i.refinement.questions : undefined;
  return {
    id: i.id, kind: i.kind, title: i.title, reason: i.reason, section: i.section, skill: i.skill,
    priority: i.priority, evidence: i.evidence, issue: i.issue, action: i.action, example: i.example,
    template: i.example ? null : i.template?.parts ?? null,
    refinementId: questions ? i.id : undefined,
    refinementDescription: questions ? refinementDescription(i.refinement?.topic ?? null, i.category) : undefined,
    refinementOriginal: i.refinement?.original_text ?? null,
    refinementPlacement: questions ? i.refinement?.placement ?? null : null,
    refinementQuestions: questions,
  };
};

export const toSnapshot = (s: ApiAnalysisState): AnalysisSnapshot => ({
  accountId: s.account_id,
  complete: s.complete,
  skillsCount: s.skills_count,
  projectsCount: s.projects_count,
  experiencesCount: s.experiences_count ?? 0,
  hasSaved: s.has_saved,
  fields: s.fields,
  analysis: s.analysis
    ? {
        madeAt: s.analysis.made_at,
        outOfDate: s.analysis.out_of_date,
        notes: s.analysis.notes.map((n): FieldNote => ({ field: n.field, assessment: n.assessment, shown: n.shown, missing: n.missing })),
        strengths: s.analysis.strengths.map((x) => ({ title: x.title, evidence: x.evidence })),
        improvements: s.analysis.improvements.map(toImprovement),
        hidden: s.analysis.hidden,
      }
    : null,
  run: {
    available: s.run.available,
    running: s.run.running ? { id: s.run.running.id, startedAt: s.run.running.started_at, sentAt: s.run.running.sent_at } : null,
    last: s.run.last ? { id: s.run.last.id, outcome: s.run.last.outcome, finishedAt: s.run.last.finished_at } : null,
    remaining: s.run.remaining,
    resetsAt: s.run.resets_at,
  },
  refinements: { remaining: s.refinements.remaining, resetsAt: s.refinements.resets_at },
  now: s.now,
});

/** The `state` of a 409 / 429 body, mapped; undefined when the body had none. */
export const stateOf = (detail: Record<string, unknown> | undefined): AnalysisSnapshot | undefined =>
  detail && typeof detail.state === "object" && detail.state ? toSnapshot(detail.state as ApiAnalysisState) : undefined;

export const getAnalysis = async (signal?: AbortSignal): Promise<AnalysisSnapshot> => toSnapshot(await api<ApiAnalysisState>(BASE, { signal }));

/** `expectedMadeAt`: null for a first run, the shown analysis's `made_at` for an update (research R13). */
export const startRun = async (accountId: number, expectedMadeAt: string | null, auto: boolean): Promise<AnalysisSnapshot> =>
  toSnapshot(await api<ApiAnalysisState>(`${BASE}/runs`, { method: "POST", json: { account_id: accountId, expected_made_at: expectedMadeAt, auto } }));

export const putHidden = async (accountId: number, madeAt: string, ids: string[]): Promise<AnalysisSnapshot> =>
  toSnapshot(await api<ApiAnalysisState>(`${BASE}/hidden`, { method: "PUT", json: { account_id: accountId, made_at: madeAt, ids } }));

/** The wording for one step's answers (one batch); `refinements` is the allowance left, read by the page. */
export const postRefinement = async (
  accountId: number, madeAt: string, recommendationId: string, answers: RefinementAnswer[],
): Promise<{ result: RefinementResult; refinements: { remaining: number; resetsAt: string | null } }> => {
  const { refinements, ...result } = await api<RefinementResult & { refinements: { remaining: number; resets_at: string | null } }>(
    `${BASE}/refinements`,
    { method: "POST", json: { account_id: accountId, made_at: madeAt, recommendation_id: recommendationId, answers } },
  );
  const mapped = result.action === "generate_rewrite"
    ? { ...result, placement: (result as { placement?: Placement }).placement ?? null }
    : result;
  return { result: mapped as RefinementResult, refinements: { remaining: refinements.remaining, resetsAt: refinements.resets_at } };
};

/**
 * Exact order of two server timestamps (ISO, up to microseconds, any offset): `Date.parse` alone drops everything below a
 * millisecond, so two snapshots of the same millisecond would tie. Negative: a is earlier.
 */
export function compareNow(a: string, b: string): number {
  const split = (iso: string) => {
    const m = /^(.*?)(?:\.(\d+))?(Z|[+-]\d\d:?\d\d)?$/.exec(iso);
    const whole = Date.parse(`${m?.[1] ?? iso}${m?.[3] ?? "Z"}`);
    return { whole, frac: (m?.[2] ?? "").padEnd(9, "0") };
  };
  const x = split(a);
  const y = split(b);
  if (x.whole !== y.whole) return x.whole < y.whole ? -1 : 1;
  return x.frac === y.frac ? 0 : x.frac < y.frac ? -1 : 1;
}

/** True when `cached` is strictly newer than `next` (then `next` must not replace it). A snapshot of another account never counts. */
export const isNewer = (cached: AnalysisSnapshot | undefined, next: AnalysisSnapshot): boolean =>
  cached !== undefined && cached.accountId === next.accountId && compareNow(cached.now, next.now) > 0;
