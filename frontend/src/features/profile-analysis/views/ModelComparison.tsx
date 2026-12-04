import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SelectField } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { analysisGeneration } from "../api";
import { liveAccountId } from "../hooks";
import type { AnalysisRun, AnalysisSection, FieldNote, Improvement, ProfileAnalysis, RefinementQuestion, TemplatePart } from "../model";
import styles from "./analysis.module.css";

const ENDPOINT = "/api/student/profile-analysis/comparison";
export const LOCAL_MODEL_COMPARISON = import.meta.env.DEV && import.meta.env.VITE_PROFILE_ANALYSIS_COMPARE === "true";

type ModelOption = { id: string; label: string; provider: string; zdr: boolean };
type Settings = { account_id: number; available: boolean; models: ModelOption[] };

export type Recommendation = {
  id: string;
  title: string;
  observation: string;
  rationale: string;
  actionable_recommendation: string;
  suggested_rewrite: string | null;
  suggested_template: string | { parts: TemplatePart[] } | null;
  source_field: string | null;
  edit_target?: { path?: string } | null;
  refinement_available: boolean;
  refinement_questions?: RefinementQuestion[];
  category?: string | null;
  evidence: { source_field?: string | null; excerpt: string | null }[];
};

type Result = {
  run_id?: string;
  model: string;
  finish_reason: string | null;
  profile_fingerprint: string;
  analysis: {
    field_notes?: FieldNote[] | null;
    strengths: { title: string; observation: string }[];
    recommendations: Recommendation[];
    missing_information?: { recommendation_id: string; information_needed: string }[];
  } | null;
};

type Attempt = {
  id: string;
  model: string;
  started_at: string;
  finished_at: string | null;
  status: "running" | "done" | "failed" | "interrupted";
  result: Result | null;
  error: string | null;
};
type SavedHistory = { account_id: number; attempts: Attempt[] };
type ViewState = {
  shown: string | null;
  pending: AnalysisRun["running"];
  error: string | null;
  hidden: Record<string, string[]>;
  generations: Record<string, number>;
};
const EMPTY: ViewState = { shown: null, pending: null, error: null, hidden: {}, generations: {} };
const SECTION_BY_FIELD: Record<string, AnalysisSection> = {
  about: "about", projects: "projects", languages: "languages",
  education: "studies", university: "studies", degree: "studies", major: "studies",
  study_year: "studies", graduated: "studies", gpa: "studies",
};

const CLARIFICATION_CONTEXT = new Map([
  ["ownership_gap", "your contribution"],
  ["evidence_gap", "evidence for the claim"],
  ["consistency_gap", "which detail is correct"],
  ["positioning_gap", "how your work relates to this direction"],
  ["presentation_gap", "what you built"],
]);

/** Exported for the prototype state that proves the rewrite-over-template rule. `runId` scopes the step (and its template block) to one saved run. */
export function step(item: Recommendation, index: number, informationNeeded?: string, runId = ""): Improvement {
  const fieldOf = (path?: string | null) => /^\/student_data\/profile\/([^/]+)(?:\/|$)/.exec(path ?? "")?.[1];
  const source = item.edit_target?.path ?? item.source_field;
  const field = fieldOf(source) ?? "";
  const quote = item.evidence.find((e) => e.excerpt && source
    && (e.source_field === source || e.source_field?.startsWith(source + "/")))
    ?? item.evidence.find((e) => e.excerpt);
  const detail = typeof informationNeeded === "string" ? informationNeeded.trim().replace(/\.$/, "") : "";
  const context = detail && detail.length <= 70 && !/[.!?\n]/.test(detail)
    ? detail
    : CLARIFICATION_CONTEXT.get(item.category ?? "");
  const questions = item.refinement_available && item.refinement_questions?.length ? item.refinement_questions : undefined;
  return {
    id: "compare-" + (runId ? runId + "-" : "") + (index + 1), kind: field === "skills" ? "skill" : "profile",
    section: Object.hasOwn(SECTION_BY_FIELD, field) ? SECTION_BY_FIELD[field] : undefined,
    title: item.title, reason: item.observation || item.rationale, action: item.actionable_recommendation,
    evidence: quote?.excerpt,
    // old saved runs hold the template as one string: plain text under "Template:"; new ones hold parts (chips)
    example: item.suggested_rewrite ?? (typeof item.suggested_template === "string" ? item.suggested_template : null),
    exampleLabel: !item.suggested_rewrite && typeof item.suggested_template === "string" ? "Template:" : undefined,
    template: !item.suggested_rewrite && item.suggested_template && typeof item.suggested_template === "object"
      ? item.suggested_template.parts : undefined,
    refinementId: questions ? item.id : undefined,
    refinementDescription: questions && context ? "About " + context : undefined,
    refinementQuestions: questions,
  };
}

export function useModelComparison(accountId: number | undefined, enabled: boolean, onSessionError: (error: unknown) => boolean) {
  const client = useQueryClient();
  const stateKey = ["me", accountId, "profile-analysis-comparison-ui"];
  const historyKey = ["me", accountId, "profile-analysis-comparison-history"];
  const options = useQuery({
    queryKey: ["me", accountId, "profile-analysis-comparison"],
    queryFn: ({ signal }) => api<Settings>(ENDPOINT, { signal }),
    enabled, retry: false,
  });
  const saved = useQuery({
    queryKey: historyKey,
    queryFn: ({ signal }) => api<SavedHistory>(ENDPOINT + "/history", { signal }),
    enabled,
    retry: false,
    refetchInterval: (query) => query.state.data?.attempts.some((attempt) => attempt.status === "running") ? 1500 : false,
  });
  const state = useQuery({ queryKey: stateKey, queryFn: () => EMPTY, initialData: EMPTY, enabled: false }).data;
  const history = saved.data?.account_id === accountId ? saved.data : undefined;
  const attempts = history?.attempts ?? [];
  const entries = attempts.filter((attempt) => attempt.status !== "running");
  const runningAttempt = attempts.slice().reverse().find((attempt) => attempt.status === "running");
  const running = state.pending ?? (runningAttempt ? {
    id: runningAttempt.id, startedAt: runningAttempt.started_at, sentAt: runningAttempt.started_at,
  } : null);
  const configuration = options.data?.account_id === accountId ? options.data : undefined;
  const [selectedModel, setModel] = useState("");
  const model = configuration?.models.find((item) => item.id === selectedModel) ?? configuration?.models[0];
  const chosen = entries.find((attempt) => attempt.id === state.shown) ?? entries.at(-1);
  const result = chosen?.result;
  const raw = result?.analysis;
  const needed = new Map(raw?.missing_information?.map(({ recommendation_id, information_needed }) => [recommendation_id, information_needed]));
  const generation = chosen ? state.generations[chosen.id] : undefined;
  const analysis: ProfileAnalysis | null = chosen && raw && Array.isArray(raw.field_notes) ? {
    madeAt: chosen.finished_at ?? chosen.started_at,
    outOfDate: generation !== undefined && generation !== analysisGeneration(accountId),
    source: "model-comparison",
    notes: raw.field_notes, strengths: raw.strengths.map(({ title, observation }) => ({ title, evidence: observation })),
    improvements: raw.recommendations.map((item, index) => step(item, index, needed.get(item.id), chosen.id)), hidden: state.hidden[chosen.id] ?? [],
  } : null;
  const update = (change: (previous: ViewState) => ViewState) =>
    client.setQueryData<ViewState>(stateKey, (previous = EMPTY) => change(previous));
  const setHidden = (madeAt: string, ids: string[]) => {
    if (!chosen || analysis?.madeAt !== madeAt) return;
    update((previous) => ({ ...previous, hidden: { ...previous.hidden, [chosen.id]: ids } }));
  };

  const run = async () => {
    if (accountId === undefined || liveAccountId(client) !== accountId || !model || !configuration?.available
      || !history || running || client.getQueryData<ViewState>(stateKey)?.pending) return;
    const modelId = model.id;
    const startedAt = new Date().toISOString();
    const generationAtStart = analysisGeneration(accountId);
    update((previous) => ({ ...previous, pending: { id: "comparison", startedAt, sentAt: startedAt }, error: null }));
    let runId: string | undefined;
    let errorMessage: string | null = null;
    try {
      const result = await api<Result>(ENDPOINT, { method: "POST", json: { account_id: accountId, model: modelId } });
      runId = result.run_id;
    } catch (error) {
      if (!onSessionError(error)) errorMessage = error instanceof ApiError ? error.message : "The analysis could not be completed.";
    } finally {
      if (liveAccountId(client) === accountId) {
        await client.invalidateQueries({ queryKey: historyKey, exact: true });
        if (liveAccountId(client) === accountId) update((previous) => ({
          ...previous, shown: runId ?? null, pending: null, error: errorMessage,
          generations: runId ? { ...previous.generations, [runId]: generationAtStart } : previous.generations,
        }));
      }
    }
  };

  const controls = configuration ? (
    <div className={styles.comparisonControls} aria-label="Local model comparison">
      <SelectField label="OpenRouter model" options={configuration.models.map(({ id, label }) => ({ value: id, label }))}
        value={model?.id} onChange={setModel} disabled={Boolean(running)}
        hint={model && !model.zdr ? "Alibaba may retain prompts." : undefined} />
      {entries.length > 1 && (
        <SelectField label="Run result"
          options={entries.map((item, index) => ({
            value: item.id,
            label: "#" + (index + 1) + " · " + (configuration.models.find(({ id }) => id === item.model)?.label ?? item.model)
              + (item.status === "failed" ? " · Failed" : item.status === "interrupted" ? " · Interrupted" : ""),
          }))}
          value={chosen?.id ?? ""} onChange={(value) => update((previous) => ({ ...previous, shown: value, error: null }))} />
      )}
      {result?.analysis && (
        <details className={styles.comparisonDetails}>
          <summary>Model response · {configuration.models.find(({ id }) => id === result.model)?.label ?? result.model} · Profile {result.profile_fingerprint.slice(0, 8)}</summary>
          <pre>{JSON.stringify(result.analysis, null, 2)}</pre>
        </details>
      )}
      {raw && !raw.field_notes && (
        <p className={styles.panelBody}>This run used the earlier analysis format. Its result is available in Model response.</p>
      )}
    </div>
  ) : null;

  return {
    active: enabled, available: Boolean(configuration?.available && history), hasSelected: Boolean(chosen),
    analysis, controls, run, setHidden,
    running, runId: result?.run_id,
    error: chosen?.error ?? (chosen?.status === "interrupted" ? "This analysis was interrupted." : null)
      ?? state.error ?? (saved.isError ? "Could not load saved analysis attempts." :
      options.isError ? "Local model comparison is unavailable." :
      configuration && !configuration.available ? "The local OpenRouter key is unavailable." : null),
  };
}

