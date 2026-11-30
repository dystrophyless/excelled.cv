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
import { analysisKey, startRun, stateOf, type AnalysisSnapshot } from "./api";
import { HIDDEN_TOASTS, useHiddenSteps, usePutAnalysis, useProfileAnalysis } from "./hooks";
import { canAutoStart, type AnalysisData, type AnalysisLoadState, type AnalysisNotice, type ShownStep } from "./model";
import {
  ANALYSIS_PATH, ANALYSIS_SIGN_IN, addEdited, editUrl, isSection, readEdited, skillsUrl, stepReturn,
} from "./returnTo";
import { ProfileAnalysisView } from "./views/ProfileAnalysisView";

const PROFILE_ROUTE = "/app/profile";
const STEP_ID = /^[A-Za-z0-9_-]{1,16}$/;

/** What the return context of a step carried: `?step=&made=&edited=` (research R12). Read once, at mount. */
function readReturn(search: string) {
  const q = new URLSearchParams(search);
  const made = Number(q.get("made"));
  const step = q.get("step");
  const edited = q.get("edited");
  return {
    start: q.get("start") === "1",
    present: q.has("step") || q.has("made") || q.has("edited"),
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
  const view: AnalysisData | undefined = useMemo(
    () => (data ? { ...data, analysis: data.analysis ? { ...data.analysis, hidden } : null } : undefined),
    [data, hidden],
  );
  const madeAt = data?.analysis?.madeAt ?? null;
  const hiddenNow = useRef<{ madeAt: string | null; ids: string[] }>({ madeAt: null, ids: [] });
  useEffect(() => { hiddenNow.current = { madeAt, ids: hidden }; }, [madeAt, hidden]);
  const undoToast = useRef<{ id: number; madeAt: string } | null>(null);
  useEffect(() => {
    // Undo belongs to the analysis it was made on
    if (undoToast.current && undoToast.current.madeAt !== madeAt) {
      toast.dismiss(undoToast.current.id);
      undoToast.current = null;
    }
  }, [madeAt]);

  const onHide = (step: ShownStep) => {
    if (!madeAt) return;
    const forMade = madeAt;
    setHidden(forMade, [...hiddenNow.current.ids.filter((id) => id !== step.id), step.id]);
    undoToast.current = {
      madeAt: forMade,
      id: toast(HIDDEN_TOASTS.hidden, {
        action: {
          label: "Undo",
          onClick: () => {
            const now = hiddenNow.current;
            if (now.madeAt !== forMade || !now.ids.includes(step.id)) return; // another analysis: nothing to undo
            setHidden(forMade, now.ids.filter((id) => id !== step.id));
          },
        },
      }),
    };
  };
  const onShowHidden = () => { if (madeAt) setHidden(madeAt, []); };

  // ── a run: Analyze profile, Update analysis, Try again ─────────────────────────────────────
  const [notice, setNotice] = useState<AnalysisNotice>(null);
  const [starting, setStarting] = useState(false);
  const posting = useRef(false);
  const send = useCallback(async () => {
    if (posting.current || accountId === undefined) return;
    const current = queryClient.getQueryData<AnalysisSnapshot>(analysisKey(accountId));
    if (!current || current.run.running) return;
    posting.current = true;
    setStarting(true);
    setNotice(null);
    try {
      // the analysis on screen, or null for a first run: the server refuses a run over an analysis we have not seen (R13)
      await put(await startRun(accountId, current.complete ? current.analysis?.madeAt ?? null : null));
    } catch (e) {
      if (!mounted.current || handled(e)) return;
      const body = e instanceof ApiError ? stateOf(e.detail) : undefined;
      if (e instanceof ApiError && e.status === 409 && body) {
        await put(body); // analysis_running (adopted, the poll follows), analysis_changed, profile_incomplete: the current state
      } else if (e instanceof ApiError && e.status === 429 && body) {
        const resets = typeof e.detail?.resets_at === "string" ? e.detail.resets_at : body.run.resetsAt;
        await put({ ...body, run: { ...body.run, remaining: 0, resetsAt: resets } });
      } else if (e instanceof ApiError && e.code === "analysis_unavailable") {
        const now = queryClient.getQueryData<AnalysisSnapshot>(analysisKey(accountId));
        if (now) queryClient.setQueryData<AnalysisSnapshot>(analysisKey(accountId), { ...now, run: { ...now.run, available: false } });
      } else if (e instanceof ApiError && e.code === "analysis_busy") {
        setNotice("busy");
      } else {
        // no answer from the server (network, 5xx): the run may have started. Read the state; never send again by ourselves.
        void queryClient.invalidateQueries({ queryKey: analysisKey(accountId), exact: true });
      }
    } finally {
      posting.current = false;
      if (mounted.current) setStarting(false);
    }
  }, [accountId, queryClient, put, handled]);

  // a run that is active, or an analysis that is new, replaces the refusal of this tab
  const running = Boolean(data?.run.running);
  useEffect(() => { if (running) setNotice(null); }, [running]);

  // ── the URL: first run from the entry (R13) and the way back from a step (R12) ─────────────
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
    if (!entry.fromEntry || query.isError) { decided.current = true; return; }
    if (!query.isFetchedAfterMount || !data) return;
    decided.current = true;
    if (canAutoStart(data, false)) void send();
  }, [entry.fromEntry, query.isError, query.isFetchedAfterMount, data, send]);

  // Back from a step: remember "edited", focus the step (or the heading when the analysis has changed), then drop the params
  const [focusStep, setFocusStep] = useState<string | null>(null);
  const [focusHeading, setFocusHeading] = useState(false);
  const [editedTick, setEditedTick] = useState(0);
  const returned = useRef(false);
  useEffect(() => {
    if (returned.current || !entry.present) return;
    if (query.isError) { returned.current = true; dropParams(["step", "made", "edited"]); return; }
    if (!query.isFetchedAfterMount || !data || accountId === undefined) return;
    returned.current = true;
    const a = data.complete ? data.analysis : null;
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
    dropParams(["step", "made", "edited"]);
  }, [entry, query.isError, query.isFetchedAfterMount, data, accountId, dropParams]);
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
    () => ({ profile: PROFILE_ROUTE, signIn: ANALYSIS_SIGN_IN, skills: skillsUrl(ANALYSIS_PATH), chooseFields: editUrl("looking_for", ANALYSIS_PATH) }),
    [],
  );

  const loadState: AnalysisLoadState = sessionOver
    ? "session-ended"
    : data ? (catalog.data ? "ready" : catalog.isError ? "error" : "loading") : query.isError ? "error" : "loading";

  useEffect(() => {
    if (!focusHeading || loadState !== "ready") return;
    setFocusHeading(false);
    document.querySelector<HTMLElement>('[data-testid="analysis-overview"] h2')?.focus();
  }, [focusHeading, loadState]);

  return (
    <ProfileAnalysisView
      state={loadState}
      data={sessionOver ? undefined : view}
      fields={catalog.data?.fields ?? []}
      skills={skills.data?.skills ?? []}
      edited={edited}
      notice={notice}
      starting={starting}
      focusStep={focusStep}
      routes={routes}
      onAnalyze={() => void send()}
      onEdit={(s) => { if (s.section && madeAt) onGoTo(editUrl(s.section, stepReturn(s.id, madeAt))); }}
      onReview={(s) => { if (s.skill && madeAt) onGoTo(skillsUrl(stepReturn(s.id, madeAt), s.skill)); }}
      onHide={onHide}
      onShowHidden={onShowHidden}
      onGoTo={onGoTo}
      onRetryLoad={() => {
        void query.refetch();
        if (catalog.isError) void catalog.refetch();
      }}
    />
  );
}
