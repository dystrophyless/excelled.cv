import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { toast } from "@/components/ui";
import { meKey, type Account } from "@/features/auth/api";
import { useMe } from "@/features/auth/hooks";
import { handleSessionError } from "@/features/cv/hooks";
import { useProfileCatalog } from "@/features/profiles/hooks";
import { useSkills } from "@/features/skills/hooks";
import { ApiError } from "@/lib/api";
import { analysisGeneration, analysisKey, startRun, stateOf, type AnalysisSnapshot } from "./api";
import { HIDDEN_TOASTS, liveAccountId, useHiddenSteps, usePutAnalysis, useProfileAnalysis } from "./hooks";
import { canAutoStart, type AnalysisData, type AnalysisLoadState, type AnalysisNotice, type ShownStep } from "./model";
import {
  ANALYSIS_PATH, ANALYSIS_SIGN_IN, addEdited, editUrl, focusReturn, isSection, readEdited, skillsUrl, stepReturn,
} from "./returnTo";
import { ProfileAnalysisView } from "./views/ProfileAnalysisView";
import { LOCAL_MODEL_COMPARISON, useModelComparison } from "./views/ModelComparison";
import { ComparisonRefinement } from "./views/ComparisonRefinement";

const PROFILE_ROUTE = "/app/profile";
const STEP_ID = /^[A-Za-z0-9_-]{1,16}$/;
/** A requirement row (`req-…`), a field note (`note-…`) or the shared action of several notes (`notes`) */
const FOCUS_ID = /^(?:req-[a-z]{1,16}|note-[A-Za-z0-9_-]{1,64}|notes)$/;

/** What the return context of a step carried: `?step=&made=&edited=` (research R12). Read once, at mount. */
function readReturn(search: string) {
  const q = new URLSearchParams(search);
  const made = Number(q.get("made"));
  const step = q.get("step");
  const edited = q.get("edited");
  return {
    start: q.get("start") === "1",
    present: q.has("step") || q.has("made") || q.has("edited") || q.has("focus"),
    focusGiven: q.has("focus"),
    focus: q.get("focus") && FOCUS_ID.test(q.get("focus") ?? "") ? q.get("focus") : null,
    step: step && STEP_ID.test(step) ? step : null,
    made: Number.isFinite(made) && q.get("made") ? made : null,
    edited: isSection(edited) ? edited : null,
  };
}

/**
 * S2 — /app/profile/analysis: the query (polled while a run is active), the first run from the entry, Hide / Undo / Show again
 * and the way back from Edit profile and Skills, mapped to `ProfileAnalysisView` as the ui-spec § 2 says. The View renders
 * StudentLayout itself.
 */
export function ProfileAnalysisPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const me = useMe();
  const accountId = me.data?.id;
  const [ended, setEnded] = useState(false);
  const query = useProfileAnalysis(!ended);
  const catalog = useProfileCatalog();
  const skills = useSkills(!ended);
  const put = usePutAnalysis();
  const data = query.data;

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // ── 401 / no profile: the page says so (no cached content, no polling) ─────────────────
  const handled = useCallback((e: unknown): boolean => {
    if (e instanceof ApiError && e.status === 401) {
      setEnded(true);
      return true;
    }
    if (e instanceof ApiError && e.code === "account_changed") {
      void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
      return true;
    }
    return handleSessionError(queryClient, e);
  }, [queryClient]);
  useEffect(() => {
    // 401 is shown by the page itself; the other session error (no profile) is the guard's business
    if (query.error && !(query.error instanceof ApiError && query.error.status === 401)) handleSessionError(queryClient, query.error);
  }, [query.error, queryClient]);
  const sessionOver = ended || (query.error instanceof ApiError && query.error.status === 401);

  // ── hidden steps ─────────────────────────────────────────────────────────────────────────
  const { hidden, setHidden } = useHiddenSteps(data, handled);
  // Private content is hidden at once when the state belongs to another account (or the account is not confirmed), until /me confirms
  const foreign = Boolean(data && data.accountId !== accountId) || (query.error instanceof ApiError && query.error.code === "account_mismatch");
  const compared = useModelComparison(accountId, LOCAL_MODEL_COMPARISON && Boolean(data?.complete) && !foreign && !sessionOver, handled);
  const comparison = compared.active ? compared : null;
  const visibleHidden = comparison?.analysis?.hidden ?? hidden;
  const [refinement, setRefinement] = useState<{
    accountId: number;
    runId: string;
    recommendationId: string;
    questions: NonNullable<ShownStep["refinementQuestions"]>;
    step: ShownStep;
  } | null>(null);
  const view: AnalysisData | undefined = useMemo(
    () => (data && !foreign ? {
      ...data,
      analysis: comparison?.hasSelected ? comparison.analysis : (data.analysis ? { ...data.analysis, hidden } : null),
      run: comparison ? { ...data.run, available: comparison.available, running: comparison.running, last: null } : data.run,
      now: comparison?.running?.startedAt ?? data.now,
    } : undefined),
    [data, hidden, foreign, comparison],
  );
  const madeAt = view?.analysis?.madeAt ?? null;
  const hiddenNow = useRef<{ accountId: number | undefined; madeAt: string | null; ids: string[] }>({ accountId: undefined, madeAt: null, ids: [] });
  useEffect(() => { hiddenNow.current = { accountId: view ? data?.accountId : undefined, madeAt, ids: visibleHidden }; }, [view, data?.accountId, madeAt, visibleHidden]);
  const undoToast = useRef<{ id: number; madeAt: string } | null>(null);
  useEffect(() => {
    // Undo belongs to the analysis it was made on
    if (undoToast.current && undoToast.current.madeAt !== madeAt) {
      toast.dismiss(undoToast.current.id);
      undoToast.current = null;
    }
  }, [madeAt]);

  const writeHidden = (account: number, made: string, ids: string[]) => {
    if (comparison?.analysis?.madeAt === made) comparison.setHidden(made, ids);
    else setHidden(account, made, ids);
  };
  const onHide = (step: ShownStep) => {
    const forAccount = hiddenNow.current.accountId;
    if (!madeAt || forAccount === undefined || liveAccountId(queryClient) !== forAccount) return;
    const forMade = madeAt;
    writeHidden(forAccount, forMade, [...hiddenNow.current.ids.filter((id) => id !== step.id), step.id]);
    undoToast.current = {
      madeAt: forMade,
      id: toast(HIDDEN_TOASTS.hidden, {
        action: {
          label: "Undo",
          onClick: () => {
            const now = hiddenNow.current;
            // another analysis or another account: nothing to undo
            if (now.accountId !== forAccount || liveAccountId(queryClient) !== forAccount || now.madeAt !== forMade || !now.ids.includes(step.id)) return;
            writeHidden(forAccount, forMade, now.ids.filter((id) => id !== step.id));
          },
        },
      }),
    };
  };
  const onShowHidden = () => {
    const forAccount = hiddenNow.current.accountId;
    if (madeAt && forAccount !== undefined && liveAccountId(queryClient) === forAccount) writeHidden(forAccount, madeAt, []);
  };

  // ── a run: Analyze profile, Update analysis, Try again ─────────────────────────────────────
  const [notice, setNotice] = useState<AnalysisNotice>(null);
  const [starting, setStarting] = useState(false);
  const posting = useRef(false);
  /**
   * `shown` is the snapshot the student acted on: `expected_made_at` is ITS analysis, never whatever the cache holds now. If the
   * cache holds another analysis, nothing is sent (the page already shows that one). `auto` is true only for the automatic first
   * run of research R13. Every step checks the live account.
   */
  const send = useCallback(async (shown: AnalysisSnapshot | undefined, auto: boolean) => {
    if (posting.current || !shown) return;
    const account = shown.accountId;
    if (liveAccountId(queryClient) !== account) return;
    const current = queryClient.getQueryData<AnalysisSnapshot>(analysisKey(account));
    if (!current || current.accountId !== account || current.run.running) return;
    const expected = shown.complete ? shown.analysis?.madeAt ?? null : null;
    if ((current.complete ? current.analysis?.madeAt ?? null : null) !== expected) return; // another analysis is cached: show it, do not run over it
    posting.current = true;
    setStarting(true);
    setNotice(null);
    const gen = analysisGeneration(account);
    try {
      await put(await startRun(account, expected, auto), gen);
    } catch (e) {
      if (analysisGeneration(account) !== gen) return; // a save dropped the cache while this was in flight: the page reads afresh
      if (!mounted.current || liveAccountId(queryClient) !== account || handled(e)) return;
      const body = e instanceof ApiError ? stateOf(e.detail) : undefined;
      if (e instanceof ApiError && e.status === 409 && body) {
        await put(body, gen); // analysis_running (adopted, the poll follows), analysis_changed, profile_incomplete: the current state
      } else if (e instanceof ApiError && e.status === 429 && body) {
        const resets = typeof e.detail?.resets_at === "string" ? e.detail.resets_at : body.run.resetsAt;
        await put({ ...body, run: { ...body.run, remaining: 0, resetsAt: resets } }, gen);
      } else if (e instanceof ApiError && e.code === "analysis_unavailable") {
        const now = queryClient.getQueryData<AnalysisSnapshot>(analysisKey(account));
        if (now && liveAccountId(queryClient) === account && analysisGeneration(account) === gen) queryClient.setQueryData<AnalysisSnapshot>(analysisKey(account), { ...now, run: { ...now.run, available: false } });
      } else if (e instanceof ApiError && e.code === "analysis_busy") {
        setNotice("busy");
      } else {
        // no answer from the server (network, 5xx): the run may have started. Read the state; never send again by ourselves.
        void queryClient.invalidateQueries({ queryKey: analysisKey(account), exact: true });
      }
    } finally {
      posting.current = false;
      if (mounted.current) setStarting(false);
    }
  }, [queryClient, put, handled]);

  // a run that is active, or an analysis that is new, replaces the refusal of this tab
  const running = Boolean(data?.run.running);
  useEffect(() => { if (running) setNotice(null); }, [running]);

  // ── the URL: first run from the entry (R13) and the way back from a step (R12) ─────────────
  const [entryAccount] = useState(accountId);
  const [entry] = useState(() => {
    const r = readReturn(location.search);
    return { ...r, fromEntry: r.start && (location.state as { fromEntry?: boolean } | null)?.fromEntry === true };
  });
  const dropParams = useCallback((names: string[]) => {
    const url = new URL(window.location.href);
    for (const n of names) url.searchParams.delete(n);
    void navigate({ pathname: url.pathname, search: url.search }, { replace: true, state: null });
  }, [navigate]);

  // The intent is consumed at once: the URL loses `start` and the router state is cleared, so a reload cannot send again
  const urlCleaned = useRef(false);
  useEffect(() => {
    if (urlCleaned.current) return;
    urlCleaned.current = true;
    if (entry.start) dropParams(["start"]);
  }, [entry.start, dropParams]);

  // The first run starts once, on the first state read after mount, and only if nothing stands in the way. It never waits for
  // eligibility to change later, and it never retries.
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current) return;
    if (LOCAL_MODEL_COMPARISON || !entry.fromEntry || query.isError) { decided.current = true; return; }
    if (!query.isFetchedAfterMount || !data) return;
    decided.current = true;
    // the intent belongs to the account that opened the page
    if (data.accountId === entryAccount && !foreign && canAutoStart(data, false)) void send(data, true);
  }, [entry.fromEntry, entryAccount, foreign, query.isError, query.isFetchedAfterMount, data, send]);

  // Back from a step: remember "edited", focus the step (or the heading when the analysis has changed), then drop the params
  const [focusStep, setFocusStep] = useState<string | null>(null);
  const [focusHeading, setFocusHeading] = useState(false);
  const [editedTick, setEditedTick] = useState(0);
  const returned = useRef(false);
  useEffect(() => {
    if (returned.current || !entry.present) return;
    if (query.isError) { returned.current = true; dropParams(["step", "made", "edited", "focus"]); return; }
    if (!query.isFetchedAfterMount || !view || accountId === undefined) return;
    returned.current = true;
    const a = view.complete ? view.analysis : null;
    if (a && entry.made !== null && entry.made === Date.parse(a.madeAt)) {
      if (entry.edited) {
        addEdited(accountId, a.madeAt, entry.edited);
        setEditedTick((n) => n + 1);
      }
      if (entry.step) setFocusStep(entry.step);
    } else if (entry.step) {
      // the analysis is not the one the student left: no marker, the tray heading takes the focus (once the page is drawn)
      setFocusHeading(true);
    }
    // back from "Add a project" / "Edit projects": the requirement row or note it started from (the heading when it is gone)
    if (entry.focus) setFocusStep(entry.focus);
    else if (entry.focusGiven) setFocusHeading(true); // empty or malformed: the tray heading
    dropParams(["step", "made", "edited", "focus"]);
  }, [entry, query.isError, query.isFetchedAfterMount, view, accountId, dropParams]);
  const edited = useMemo(
    () => readEdited(accountId, madeAt ?? undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accountId, madeAt, editedTick],
  );

  // ── routes ─────────────────────────────────────────────────────────────────────────────────
  const onGoTo = (to: string) => {
    if (to === ANALYSIS_SIGN_IN) {
      // the session is gone: the guard sends the visitor to sign-in and back here afterwards
      queryClient.setQueryData<Account | null>(meKey, null);
      return;
    }
    void navigate(to);
  };
  const routes = useMemo(
    () => ({ profile: PROFILE_ROUTE, signIn: ANALYSIS_SIGN_IN, skills: skillsUrl(focusReturn("req-skills")), chooseFields: editUrl("looking_for", ANALYSIS_PATH) }),
    [],
  );

  const loadState: AnalysisLoadState = sessionOver
    ? "session-ended"
    : view ? (catalog.data ? "ready" : catalog.isError ? "error" : "loading") : query.isError ? "error" : "loading";

  useEffect(() => {
    if (!focusHeading || loadState !== "ready") return;
    setFocusHeading(false);
    document.querySelector<HTMLElement>('[data-testid="analysis-overview"] h2')?.focus();
  }, [focusHeading, loadState]);

  const editStep = (step: ShownStep) => {
    if (madeAt && (step.section || comparison?.analysis)) onGoTo(editUrl(step.section, stepReturn(step.id, madeAt)));
  };
  const reviewStep = (step: ShownStep) => {
    if (madeAt && (step.skill || comparison?.analysis)) onGoTo(skillsUrl(stepReturn(step.id, madeAt), step.skill ?? undefined));
  };
  const refineStep = (step: ShownStep) => {
    if (accountId === undefined || !comparison?.runId || !step.refinementId || !step.refinementQuestions?.length) return;
    setRefinement({ accountId, runId: comparison.runId, recommendationId: step.refinementId, questions: step.refinementQuestions, step });
  };

  return (
    <>
      <ProfileAnalysisView
      state={loadState}
      comparison={comparison ? { controls: comparison.controls, error: comparison.error, onRefine: comparison.runId ? refineStep : undefined } : undefined}
      data={sessionOver ? undefined : view}
      fields={catalog.data?.fields ?? []}
      skills={skills.data?.skills ?? []}
      edited={edited}
      notice={notice}
      starting={starting}
      focusStep={focusStep}
      routes={routes}
      onAnalyze={() => void (comparison ? comparison.run() : send(data, false))}
      onEdit={editStep}
      onReview={reviewStep}
      onEditProjects={(source) => onGoTo(editUrl("projects", focusReturn(source)))}
      onHide={onHide}
      onShowHidden={onShowHidden}
      onGoTo={onGoTo}
      onRetryLoad={() => {
        void query.refetch();
        if (catalog.isError) void catalog.refetch();
      }}
      />
      {refinement && refinement.accountId === accountId && !sessionOver && (
        <ComparisonRefinement
          key={refinement.runId + "/" + refinement.recommendationId}
          accountId={refinement.accountId}
          runId={refinement.runId}
          recommendationId={refinement.recommendationId}
          questions={refinement.questions}
          title={refinement.step.title}
          onClose={() => setRefinement(null)}
          onGoToEdit={() => {
            setRefinement(null);
            if (refinement.step.kind === "skill") reviewStep(refinement.step);
            else editStep(refinement.step);
          }}
          onSessionError={handled}
        />
      )}
    </>
  );
}
