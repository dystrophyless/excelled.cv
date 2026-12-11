import { api } from "@/lib/api";

/* Typed calls for specs/013-career-recommendations/contracts/career-api.md (GET /api/student/career, PUT /answers, POST /runs). */

export type ApiOutcome = "done" | "unavailable" | "failed";
export type ApiEvidence = { source: "answers" | "project" | "experience" | "studies" | "skill" | "about"; label: string; quote: string; kind: "picked" | "done" | "related" };
export type ApiOpeningItem = {
  id: number; title: string; company: string; type: string; work_format: string; city: string | null; percent: number | null;
};
export type ApiOpenings = {
  /** 014 never sends "no_field"; the 0.13.1 API did (field null): an open tab may still receive it after a rollback */
  state: "listed" | "none_now" | "no_field";
  /** 014: never null; `group` is the one new attribute the screen needs (it · non_it · other) */
  field: { value: string; label: string; group?: "it" | "non_it" | "other" } | null;
  all_link: boolean;
  /** 014 (proposed): the direction shares its field with other directions, so the field is wider than the list above it */
  shared?: boolean;
  items: ApiOpeningItem[];
};
export type ApiDirection = {
  id: string; name: string; summary: string; is_group: boolean; group: string | null; worth_exploring: boolean; why: string | null;
  evidence: ApiEvidence[]; openings: ApiOpenings;
};
export type ApiCareerState = {
  account_id: number;
  kinds: { id: string; label: string; description: string; icon: string }[];
  answers: { kinds: string[]; not_sure: boolean; saved_at: string; revision: number } | null;
  prefill: string[];
  result: { made_at: string; stale: ("answers" | "profile")[]; empty: boolean; not_sure: boolean; directions: ApiDirection[] } | null;
  run: {
    available: boolean;
    running: { id: string; started_at: string } | null;
    last: { id: string; outcome: ApiOutcome; finished_at: string } | null;
    remaining: number;
    resets_at: string | null;
  };
  limits: { daily_runs: number };
  now: string;
};

/** Private to the account: scoped by it, so another account never reads (or inherits) this cache (research R14). */
export const careerKey = (accountId: number | undefined) => ["me", accountId ?? null, "career"] as const;

const BASE = "/api/student/career";

export const getCareer = (signal?: AbortSignal) => api<ApiCareerState>(BASE, { signal });

export const putAnswers = (body: { account_id: number; kinds: string[]; not_sure: boolean; expected_revision: number | null }) =>
  api<ApiCareerState>(`${BASE}/answers`, { method: "PUT", json: body });

export const postRun = (body: { account_id: number; expected_made_at: string | null; answers_revision: number }) =>
  api<ApiCareerState>(`${BASE}/runs`, { method: "POST", json: body });
