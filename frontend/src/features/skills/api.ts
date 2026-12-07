import { api } from "@/lib/api";
import type { SkillsAnalysis, SkillsCv, SkillsOutcome } from "./model";

/* Typed calls for specs/007-cv-skills/contracts/skills-api.md + the API <-> view-model mapping. */

export type ApiSkillsState = {
  account_id: number;
  skills_version: number;
  suggestions_version: number;
  skills: string[];
  suggestions: string[];
  cv: { id: string; file_name: string; size_bytes: number; uploaded_at: string } | null;
  analysis: {
    available: boolean;
    running: { id: string; started_at: string; sent_at: string | null } | null;
    last: { id: string; cv_id: string; outcome: SkillsOutcome; finished_at: string } | null;
    remaining: number;
    resets_at: string | null;
  };
  limits: { max_skills: number; max_length: number; max_pages: number; daily_analyses: number };
  now: string;
};

/** What the skills query caches (camelCase). `runningId` stays here, the view does not need it. */
export type SkillsState = {
  /** The account the state belongs to; a state for any other account is dropped (research R11) */
  accountId: number;
  skillsVersion: number;
  suggestionsVersion: number;
  skills: string[];
  suggestions: string[];
  cv: SkillsCv | null;
  analysis: SkillsAnalysis;
  runningId: string | null;
  /** The server's clock when this state was read; elapsed time counts against it, and an older state never replaces a newer one */
  now: string;
};

/** Scoped to the account: another account never sees (or inherits) this cache (research R11). */
export const skillsKey = (accountId: number | undefined) => ["me", accountId ?? null, "skills"] as const;
export const skillOptionsKey = (accountId: number | undefined) => ["me", accountId ?? null, "skill-options"] as const;

/** True for the skills query of any account (the CV block invalidates it after an upload, replace or remove). */
export const isSkillsQuery = (key: readonly unknown[]) => key[0] === "me" && key[2] === "skills";

const BASE = "/api/student/skills";

export const toSkillsState = (s: ApiSkillsState): SkillsState => ({
  accountId: s.account_id,
  skillsVersion: s.skills_version,
  suggestionsVersion: s.suggestions_version,
  skills: s.skills,
  suggestions: s.suggestions,
  cv: s.cv ? { id: s.cv.id, fileName: s.cv.file_name, sizeBytes: s.cv.size_bytes, uploadedAt: s.cv.uploaded_at } : null,
  analysis: {
    available: s.analysis.available,
    running: s.analysis.running ? { startedAt: s.analysis.running.started_at, sentAt: s.analysis.running.sent_at } : null,
    last: s.analysis.last ? { outcome: s.analysis.last.outcome, finishedAt: s.analysis.last.finished_at } : null,
    remaining: s.analysis.remaining,
    resetsAt: s.analysis.resets_at,
  },
  runningId: s.analysis.running?.id ?? null,
  now: s.now,
});

/** The `state` of a 409 / 429 body, mapped; undefined when the body had none. */
export const stateOf = (detail: Record<string, unknown> | undefined): SkillsState | undefined =>
  detail && typeof detail.state === "object" && detail.state ? toSkillsState(detail.state as ApiSkillsState) : undefined;

export const getSkills = async (signal?: AbortSignal): Promise<SkillsState> => toSkillsState(await api<ApiSkillsState>(BASE, { signal }));

/** `keepSuggestions` (008): the save deletes only the waiting suggestions it saved and keeps the rest; sent only when opened from an analysis step. */
export const saveSkills = async (
  body: { accountId: number; skillsVersion: number; suggestionsVersion: number; skills: string[]; keepSuggestions?: boolean },
): Promise<SkillsState> =>
  toSkillsState(await api<ApiSkillsState>(BASE, {
    method: "PUT",
    json: {
      account_id: body.accountId, skills_version: body.skillsVersion, suggestions_version: body.suggestionsVersion, skills: body.skills,
      ...(body.keepSuggestions ? { keep_suggestions: true } : {}),
    },
  }));

export const dismissSuggestions = async (accountId: number, suggestionsVersion: number): Promise<SkillsState> =>
  toSkillsState(await api<ApiSkillsState>(`${BASE}/suggestions?suggestions_version=${suggestionsVersion}&account_id=${accountId}`, { method: "DELETE" }));

export const startAnalysis = async (accountId: number, cvId: string): Promise<SkillsState> =>
  toSkillsState(await api<ApiSkillsState>(`${BASE}/analysis`, { method: "POST", json: { account_id: accountId, cv_id: cvId } }));

/** Known skills for the "Add a skill" field (any signed-in account; the shared catalogue). */
export const getSkillOptions = async (q: string, signal?: AbortSignal): Promise<string[]> =>
  (await api<{ skills: string[] }>(`/api/skills?q=${encodeURIComponent(q.slice(0, 40))}`, { signal })).skills;
