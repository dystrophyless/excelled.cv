import type { IconName } from "@/components/icons";
import { formatAt } from "@/features/profile-analysis/model";
import type { ApiCareerState, ApiDirection, ApiOpenings } from "./api";

/*
 * Career directions, version 2 (013, proposal-ux.md): one question ("What kind of work would you enjoy?"), one engine, one answer.
 * The page shows at most 3 directions. Each has a why sentence (only when every record it relies on is still current), up to 3
 * evidence lines (picked / done / related, never padded) and its openings. A direction with no ✓ done item is "worth exploring".
 * The only number anywhere is the 010 match percent on an opening; a student without skills sees none, and a score under 25% shows none.
 */

export type LoadState = "loading" | "error" | "ready";

/** One of the 12 tiles of the question */
export type Kind = { id: string; label: string; description: string; icon: IconName };

/** The saved answer: 1-3 kinds, or "not sure" (never both, never neither) */
export type Answers = { kinds: string[]; notSure: boolean };
export const MAX_PICKS = 3;
export const NOT_SURE = "not-sure";

/** ✓ done: the profile says the student did it · ○ related: knowledge or interest the profile shows · ♡ picked: the student said they would enjoy it */
export type EvidenceKind = "picked" | "done" | "related";
export type EvidenceSource = "answers" | "project" | "experience" | "studies" | "skill" | "about";
export type Evidence = { kind: EvidenceKind; source: EvidenceSource; label: string; quote: string };

export type OpeningItem = {
  id: string;
  title: string;
  company: string;
  /** "Internship", "Part-time" … */
  typeLabel: string;
  /** The 010 match percent; null when the student has no skills or the score is under 25% */
  percent: number | null;
};

/** The direction's field. `group` (014) tells the "any stack" link from the non-IT "any specialty" one */
export type OpeningsField = { value: string; label: string; group?: "it" | "non_it" | "other" };

/** listed: rows of the direction's field · none_now: the field has nothing open. 014: every direction has a field, so there is no third state */
export type Openings =
  | { state: "listed"; field: OpeningsField; items: OpeningItem[] }
  | { state: "none_now"; field: OpeningsField };

export type Direction = {
  id: string;
  name: string;
  summary: string;
  /** One sentence. null = hidden: the server dropped it, or a record it relies on changed since the run */
  why: string | null;
  evidence: Evidence[];
  /** Server-derived at run time: at least one ✓ done item. Not backed = "Worth exploring" */
  backed: boolean;
  /** null = no openings section (an old response without a field) */
  openings: Openings | null;
  /** How the "all opportunities" link reads: "All {Field} opportunities, any stack" · "…, any specialty" · "See all {Field} opportunities" */
  link: LinkVariant;
};

export type LinkVariant = "any-stack" | "any-specialty" | "see-all";

/** What changed since the run: the answers, the profile, or both */
export type Stale = { answers: boolean; profile: boolean };
export type CareerResult = { madeAt: string; stale: Stale; directions: Direction[] };

export type RunInfo = {
  /** the run in flight, or the last one that finished */
  id: string | null;
  /** a run (first or update) is in progress */
  running: boolean;
  /** a failed or unavailable run newer than the shown result */
  problem: "failed" | "unavailable" | null;
  /** ISO time when the next run is allowed again (rolling 24 h); null = runs left */
  limitAt: string | null;
};

export type CareerData = {
  hasProfile: boolean;
  /** The 12 tiles, one source */
  kinds: Kind[];
  /** Saved answers; null before the first run */
  answers: Answers | null;
  /** Kinds from the profile's "looking for" (only the student's own answer, never the major); empty = nothing prefilled */
  prefill: string[];
  result: CareerResult | null;
  run: RunInfo;
};

/** P0: an account without a student profile (no request is made; the view shows the prompt) */
export const NO_PROFILE: CareerData = { hasProfile: false, kinds: [], answers: null, prefill: [], result: null, run: { id: null, running: false, problem: null, limitAt: null } };

export const EMPTY_ANSWERS: Answers = { kinds: [], notSure: false };

/** The 010 tiers, as on Matches: 75 and up ink semibold, 50-74 body, below muted */
export const tier = (percent: number) => (percent >= 75 ? "high" : percent >= 50 ? "mid" : "low");

/** Openings of a field with nothing special about its name: "Other" has no useful "See all" */
export const hasFieldLink = (o: Openings) => o.field.value !== "other";

/** The thin nudge: only on a current result where no direction rests on work the student did */
export const needsNudge = (r: CareerResult) => !isStale(r) && r.directions.length > 0 && !r.directions.some((d) => d.backed);

export const isStale = (r: CareerResult) => r.stale.answers || r.stale.profile;

/** "Based on your previous answers" / "profile" / "answers and profile" (the fingerprint keeps the two parts apart) */
export const staleTitle = (s: Stale) =>
  `Based on your previous ${s.answers && s.profile ? "answers and profile" : s.answers ? "answers" : "profile"}`;

export const resetText = (iso: string | null) => (iso ? formatAt(iso) : "within 24 hours");

/** Answers in the same shape for comparing (order does not matter) */
export const sameAnswers = (a: Answers, b: Answers) => a.notSure === b.notSure && [...a.kinds].sort().join() === [...b.kinds].sort().join();

/* ── The contract State → the view's CareerData (ui-spec §4) ─────────────────────────────────────────── */

const TYPE_LABELS: Record<string, string> = { internship: "Internship", full_time: "Full-time", part_time: "Part-time", research: "Research" };

/** An old (0.13.1) response may carry no field: that direction has no openings section at all */
const toOpenings = (o: ApiOpenings): Openings | null => {
  const field = o.field;
  if (o.state === "no_field" || !field) return null;
  if (o.state === "none_now") return { state: "none_now", field };
  return {
    state: "listed",
    field,
    items: o.items.map((i) => ({ id: String(i.id), title: i.title, company: i.company, typeLabel: TYPE_LABELS[i.type] ?? i.type, percent: i.percent })),
  };
};

const toDirection = (d: ApiDirection): Direction => ({
  id: d.id,
  name: d.name,
  summary: d.summary,
  why: d.why,
  evidence: d.evidence.map((e) => ({ kind: e.kind, source: e.source, label: e.label, quote: e.quote })),
  backed: !d.worth_exploring,
  openings: toOpenings(d.openings),
  link: linkOf(d),
});

/** Contract order: an any-stack `group` → "any-stack"; else a shared non-IT field → "any-specialty"; else "see-all" */
const linkOf = (d: ApiDirection): LinkVariant =>
  d.group !== null ? "any-stack" : d.openings.shared === true && d.openings.field?.group === "non_it" ? "any-specialty" : "see-all";

/** What the page needs beyond the view's data: the saved revision (sent back with the run) and the answers the result was made with. */
export type CareerState = { data: CareerData; revision: number | null; resultNotSure: boolean; accountId: number; now: string };

export function toCareerState(s: ApiCareerState): CareerState {
  const r = s.result;
  const last = s.run.last;
  // the page shows the last run's failure only when it finished after the result, or when there is no result (contract)
  const newer = last && (!r || Date.parse(last.finished_at) > Date.parse(r.made_at));
  const problem: RunInfo["problem"] =
    s.run.running ? null : newer && last.outcome === "failed" ? "failed" : newer && last.outcome === "unavailable" ? "unavailable" : !s.run.available ? "unavailable" : null;
  const data: CareerData = {
    hasProfile: true,
    kinds: s.kinds.map((k) => ({ id: k.id, label: k.label, description: k.description, icon: k.icon as Kind["icon"] })),
    answers: s.answers ? { kinds: s.answers.kinds, notSure: s.answers.not_sure } : null,
    prefill: s.prefill,
    result: r && {
      madeAt: r.made_at,
      stale: { answers: r.stale.includes("answers"), profile: r.stale.includes("profile") },
      directions: r.empty ? [] : r.directions.map(toDirection),
    },
    run: {
      id: s.run.running?.id ?? last?.id ?? null,
      running: Boolean(s.run.running),
      problem,
      limitAt: s.run.remaining <= 0 ? s.run.resets_at : null,
    },
  };
  return { data, revision: s.answers?.revision ?? null, resultNotSure: Boolean(r?.not_sure), accountId: s.account_id, now: s.now };
}

/** The result screen titles an empty answer by the answers the result was made with, not the ones saved since */
export const forResultScreen = (s: CareerState): CareerData =>
  s.data.result && s.data.answers ? { ...s.data, answers: { ...s.data.answers, notSure: s.resultNotSure } } : s.data.result ? { ...s.data, answers: { kinds: [], notSure: s.resultNotSure } } : s.data;
