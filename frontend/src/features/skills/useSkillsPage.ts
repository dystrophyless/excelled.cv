import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBlocker, useLocation, useNavigate } from "react-router";
import { toast } from "@/components/ui";
import { meKey, type Account } from "@/features/auth/api";
import { useMe } from "@/features/auth/hooks";
import { handleSessionError } from "@/features/cv/hooks";
import { dropAnalysis } from "@/features/profile-analysis/api";
import { dropOpportunities } from "@/features/opportunities/api";
import { backLabelOf, validBack } from "@/features/profile-analysis/returnTo";
import { ApiError } from "@/lib/api";
import { dismissSuggestions, saveSkills, skillsKey, startAnalysis, stateOf, type SkillsState } from "./api";
import { useSkillOptions, useSkills } from "./hooks";
import { checkSkill, cleanSkill, hasSkill, sameSkill, type SkillAddError, type SkillReason, type SkillsAnalysis, type SkillsError, type SkillsNotice } from "./model";
import { skillChanges, type SkillsConfirm, type SkillsViewProps } from "./views/types";

export const SKILLS_ROUTES = { profile: "/app/profile", cv: "/app/profile", skills: "/app/profile/skills", signIn: "/sign-in?next=%2Fapp%2Fprofile%2Fskills" } as const;

export const SKILLS_TOASTS = {
  saved: "Skills saved",
  dismissed: "Suggestions dismissed",
  searchFailed: "Couldn't find skills. Your earlier suggestions are still here.",
} as const;

const EMPTY_ANALYSIS: SkillsAnalysis = { available: true, running: null, last: null, remaining: 5, resetsAt: null };

/** The student's edits, kept apart from the server's copy: the list they started from (with its version), the list now, the picks. */
type Edit = { base: { version: number; suggestionsVersion: number; skills: string[] }; draft: string[]; picked: string[] };

const REASONS: SkillReason[] = ["empty", "too_long", "duplicate", "too_many"];

/**
 * S2 — /app/profile/skills: the query (polled while an analysis runs), the student's draft and picks, start / save / dismiss,
 * mapped to `SkillsViewProps` exactly as the ui-spec §4 says.
 *
 * Draft rule (research R11): once the student edits, the draft keeps the `skills_version` and `suggestions_version` it started from. Polling still
 * updates the CV panel (running, outcome, new suggestions) but never the saved list or the draft's version. A 409
 * `skills_changed` shows the current state and the notice; the draft and picks are dropped. Any other save failure keeps them.
 */
export function useSkillsPage(): SkillsViewProps {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const me = useMe();
  const accountId = me.data?.id;
  const key = skillsKey(accountId);
  // 008: opened from an analysis step (`?add=<skill>&back=<analysis path>`), or from "Add skills" (`?back=`); `back` only for the exact analysis path
  const { search } = useLocation();
  const [opened] = useState(() => {
    const q = new URLSearchParams(search);
    return { add: q.get("add"), back: validBack(q.get("back")) };
  });
  const home = opened.back ?? SKILLS_ROUTES.profile;
  const [ended, setEnded] = useState(false);
  const query = useSkills(!ended);
  const [typed, setTyped] = useState("");
  const { options, loading: optionsLoading } = useSkillOptions(typed);
  const data = query.data;

  const [edit, setEdit] = useState<Edit | null>(null);
  const [addError, setAddError] = useState<SkillAddError | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState<"saving" | "dismissing" | undefined>();
  const [error, setError] = useState<SkillsError | undefined>();
  const [notice, setNotice] = useState<SkillsNotice | undefined>();
  const [confirm, setConfirm] = useState<SkillsConfirm | null>(null);
  const [refocus, setRefocus] = useState(0);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // ── what the student sees: the draft over the server's list ───────────────────
  const suggestions = data?.suggestions ?? [];
  const picks = (edit?.picked ?? []).filter((s) => hasSkill(suggestions, s));
  const active = edit && skillChanges(edit.base.skills, edit.draft, picks).dirty ? edit : null;
  const saved = active ? active.base.skills : data?.skills ?? [];
  const draft = active ? active.draft : data?.skills ?? [];
  const picked = active ? picks : [];
  const dirty = active !== null;

  /** The current list as an edit, changed by `fn`; the base is captured at the first change. */
  const change = (fn: (e: Edit) => Edit) => {
    if (!data) return;
    setEdit(fn(active ?? { base: { version: data.skillsVersion, suggestionsVersion: data.suggestionsVersion, skills: data.skills }, draft: data.skills, picked: [] }));
  };

  // The skill of a step goes into the draft once, after the signed-in account's state has loaded. Already saved: nothing. A full
  // list: the normal 007 message (`checkSkill`).
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !data || !query.isFetchedAfterMount || data.accountId !== accountId) return;
    seeded.current = true;
    const name = opened.add ? cleanSkill(opened.add) : "";
    if (!name || hasSkill(data.skills, name)) return;
    // merged into the draft as it is now: what the student already typed or picked while the fresh read was slow is never replaced
    const live = active ?? null;
    if (live && hasSkill([...live.draft, ...picks], name)) return;
    const refusal = checkSkill(name, live ? [...live.draft, ...picks] : data.skills);
    if (refusal) {
      setAddError(refusal);
      return;
    }
    setEdit((cur) => {
      const base = cur ?? { base: { version: data.skillsVersion, suggestionsVersion: data.suggestionsVersion, skills: data.skills }, draft: data.skills, picked: [] };
      return hasSkill(base.draft, name) ? base : { ...base, draft: [...base.draft, name] };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, query.isFetchedAfterMount, accountId, opened.add]);

  // ── 401 / no profile: the page says so (no cached data, no leave prompt) ─────────
  const sessionEnded = useCallback(() => {
    setEnded(true);
    setEdit(null);
    setConfirm(null);
    setBusy(undefined);
  }, []);
  /** True when the error was a session problem and has been handled. */
  const handled = useCallback((e: unknown): boolean => {
    if (e instanceof ApiError && e.status === 401) {
      sessionEnded();
      return true;
    }
    if (e instanceof ApiError && e.code === "account_changed") {
      // the page was built for another account: nothing is written, the account is read again (the guards follow it)
      void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
      return true;
    }
    return handleSessionError(queryClient, e);
  }, [queryClient, sessionEnded]);
  useEffect(() => {
    // 401 is shown by the page itself (below); the other session error (no profile) is the guard's business
    if (query.error && !(query.error instanceof ApiError && query.error.status === 401)) handleSessionError(queryClient, query.error);
  }, [query.error, queryClient]);
  const sessionOver = ended || (query.error instanceof ApiError && query.error.status === 401);

  /** Our own result goes into the cache: a refetch that started earlier must not overwrite it. */
  const put = useCallback(async (next: SkillsState): Promise<boolean> => {
    if (next.accountId !== accountId) {
      // a state of another account is never kept (research R11): read the account again
      void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
      return false;
    }
    await queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData<SkillsState>(key, next);
    dropOpportunities(queryClient); // 010: a saved (or conflicting, newer) skills list changes every match
    return true;
  }, [queryClient, key, accountId]);

  // ── leaving with unsaved changes: router blocker + beforeunload ──────────────────
  const allowLeave = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && !sessionOver && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  // Focus after Save / Discard: the pressed button is gone, so focus goes to the count of the list (ui-spec §5)
  useEffect(() => {
    if (refocus === 0) return;
    const id = window.setTimeout(() => document.querySelector<HTMLElement>('[data-testid="skills-count"]')?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [refocus]);

  // ── analysis: start ─────────────────────────────────────────────────────────────
  /** A search that did not run: the old suggestions stay; with some waiting, a toast says so, else the outcome says it. */
  const searchFailed = (outcome: "unavailable") => {
    const current = queryClient.getQueryData<SkillsState>(key);
    if (!current) return;
    if (current.suggestions.length > 0) toast.error(SKILLS_TOASTS.searchFailed);
    else queryClient.setQueryData<SkillsState>(key, { ...current, analysis: { ...current.analysis, last: { outcome, finishedAt: current.now } } });
  };

  const starting = useRef(false);
  const onFind = () => {
    const cv = data?.cv;
    if (accountId === undefined || !cv || data.analysis.running || starting.current) return;
    starting.current = true;
    void (async () => {
      try {
        await put(await startAnalysis(accountId, cv.id));
      } catch (e) {
        if (!mounted.current || handled(e)) return;
        const body = e instanceof ApiError ? stateOf(e.detail) : undefined;
        if (e instanceof ApiError && e.status === 409 && body) {
          if (!(await put(body))) return; // analysis_running (adopt it, the poll follows) and cv_changed: the current state
        } else if (e instanceof ApiError && e.status === 429 && body) {
          const resets = typeof e.detail?.resets_at === "string" ? e.detail.resets_at : body.analysis.resetsAt;
          if (!(await put({ ...body, analysis: { ...body.analysis, remaining: 0, resetsAt: resets } }))) return;
        } else if (e instanceof ApiError && e.code === "analysis_unavailable") {
          const current = queryClient.getQueryData<SkillsState>(key);
          if (current) queryClient.setQueryData<SkillsState>(key, { ...current, analysis: { ...current.analysis, available: false } });
        } else if (e instanceof ApiError && e.code === "analysis_busy") {
          searchFailed("unavailable"); // the one confirmed refusal that gets an outcome of its own
        } else {
          // no answer from the server (network, 5xx): the search may have started. Read the state, invent no outcome.
          void queryClient.invalidateQueries({ queryKey: key });
        }
      } finally {
        starting.current = false;
      }
    })();
  };

  // The poll saw a search end badly while suggestions wait: they stay, and a toast says so
  const wasRunning = useRef<boolean | null>(null);
  useEffect(() => {
    if (!data) return;
    const running = Boolean(data.analysis.running);
    const outcome = data.analysis.last?.outcome;
    if (wasRunning.current && !running && (outcome === "failed" || outcome === "unavailable") && data.suggestions.length > 0) {
      toast.error(SKILLS_TOASTS.searchFailed);
    }
    wasRunning.current = running;
  }, [data]);

  // ── the list ───────────────────────────────────────────────────────────────────
  const onAdd = (raw: string) => {
    if (!data) return;
    const name = cleanSkill(raw);
    const refusal = checkSkill(name, [...draft, ...picked]);
    if (refusal) {
      setAddError(refusal);
      return;
    }
    setAddError(null);
    change((e) => ({ ...e, draft: [...e.draft, name] }));
    setInputKey((k) => k + 1);
  };
  const onRemove = (name: string) => {
    setAddError(null);
    change((e) => ({ ...e, draft: e.draft.filter((s) => !sameSkill(s, name)) }));
  };
  const onPick = (names: string[]) => change((e) => ({ ...e, picked: names }));

  // ── save ─────────────────────────────────────────────────────────────────────────
  const onSave = () => {
    if (!active || !data || busy || accountId === undefined) return;
    setBusy("saving");
    setError(undefined);
    void (async () => {
      try {
        const next = await saveSkills({
          accountId,
          skillsVersion: active.base.version,
          suggestionsVersion: active.base.suggestionsVersion,
          skills: [...active.draft, ...picks],
          keepSuggestions: opened.add !== null,
        });
        if (!mounted.current) return;
        if (!(await put(next))) return;
        // 008: the analysis may now be out of date (or the profile incomplete): drop it, the page reads it again
        dropAnalysis(queryClient, accountId);
        setEdit(null);
        if (opened.back) {
          // from an analysis step: the leave blocker is bypassed, one toast, back to the step
          allowLeave.current = true;
          toast.success("Saved");
          void navigate(opened.back);
          return;
        }
        setRefocus((n) => n + 1);
        toast.success(SKILLS_TOASTS.saved);
      } catch (e) {
        if (!mounted.current || handled(e)) return;
        const body = e instanceof ApiError ? stateOf(e.detail) : undefined;
        if (e instanceof ApiError && e.code === "skills_changed" && body) {
          if (!(await put(body))) return;
          setEdit(null);
          setNotice("changed");
        } else if (e instanceof ApiError && e.code === "skills_invalid" && REASONS.includes(e.detail?.reason as SkillReason)) {
          setAddError({ reason: e.detail?.reason as SkillReason, name: String(e.detail?.name ?? "") });
          setError("save-failed");
        } else {
          setError("save-failed"); // network, 5xx, malformed: the draft stays for a retry
        }
      } finally {
        if (mounted.current) setBusy(undefined);
      }
    })();
  };

  // ── dismiss the suggestions ─────────────────────────────────────────────────────────
  const dismiss = () => {
    if (!data || busy || accountId === undefined) return;
    setBusy("dismissing");
    setError(undefined);
    void (async () => {
      try {
        const next = await dismissSuggestions(accountId, data.suggestionsVersion);
        if (!mounted.current) return;
        if (!(await put(next))) return;
        setConfirm(null);
        toast.success(SKILLS_TOASTS.dismissed);
      } catch (e) {
        if (!mounted.current || handled(e)) return;
        const body = e instanceof ApiError ? stateOf(e.detail) : undefined;
        if (e instanceof ApiError && e.code === "suggestions_changed" && body) {
          if (!(await put(body))) return; // the current suggestions replace the ones the student was looking at; the picks are dropped
          setEdit((e) => (e ? { ...e, picked: [] } : e));
          setConfirm(null);
        } else {
          setError("dismiss-failed");
        }
      } finally {
        if (mounted.current) setBusy(undefined);
      }
    })();
  };

  const closeConfirm = () => {
    if (blocker.state === "blocked") blocker.reset();
    setConfirm(null);
    setError((e) => (e === "dismiss-failed" ? undefined : e));
  };

  const onConfirm = () => {
    const open = blocker.state === "blocked" ? "leave" : confirm;
    if (open === "dismiss") return dismiss();
    if (open === "discard") {
      setEdit(null);
      setAddError(null);
      setConfirm(null);
      setRefocus((n) => n + 1);
      return;
    }
    if (open === "leave") {
      allowLeave.current = true;
      setConfirm(null);
      if (blocker.state === "blocked") blocker.proceed();
      else void navigate(home);
    }
  };

  const onGoTo = (to: string) => {
    if (to === SKILLS_ROUTES.signIn) {
      // the session is gone: the guard sends the visitor to sign-in and back here afterwards
      queryClient.setQueryData<Account | null>(meKey, null);
      return;
    }
    void navigate(to);
  };

  return {
    state: sessionOver ? "session-ended" : data ? "ready" : query.isError ? "error" : "loading",
    saved,
    suggestions,
    cv: data?.cv ?? null,
    analysis: data?.analysis ?? EMPTY_ANALYSIS,
    options,
    onQuery: setTyped,
    optionsLoading,
    draft,
    picked,
    addError,
    serverNow: data?.now ?? "",
    inputKey,
    busy,
    error,
    notice,
    confirm: blocker.state === "blocked" ? "leave" : confirm,
    backLabel: opened.back ? backLabelOf(opened.back) : undefined,
    routes: { profile: home, cv: SKILLS_ROUTES.cv, signIn: SKILLS_ROUTES.signIn },
    onFind,
    onAdd,
    onRemove,
    onPick,
    onSave,
    onAskDiscard: () => setConfirm("discard"),
    onAskLeave: () => setConfirm("leave"),
    onAskDismiss: () => { setError(undefined); setConfirm("dismiss"); },
    onConfirm,
    onCancelConfirm: closeConfirm,
    onClearAddError: () => setAddError(null),
    onRetryLoad: () => void query.refetch(),
    onDismissError: () => setError(undefined),
    onDismissNotice: () => setNotice(undefined),
    onGoTo,
  };
}
