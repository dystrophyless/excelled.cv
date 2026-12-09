import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "@/components/ui";
import { useAccountId, useMe } from "@/features/auth/hooks";
import { useCareer, useCareerActions } from "./hooks";
import { NO_PROFILE, forResultScreen, type Answers, type CareerData, type LoadState } from "./model";
import { CareerView, type CareerScreen } from "./views/CareerView";

/*
 * /app/career — S1 Ask, S2 Result and S3 Change answers (`?answers=edit`) of ui-spec.md, wired to the career API. The view takes props only:
 * this container reads the state (hooks.ts), keeps the tiles the student is editing, and maps the query status to the view's `load`.
 * The page is keyed by the account, so the tiles of one account never reach the next.
 */

export const CAREER_PATH = "/app/career";
const CHANGE_PATH = `${CAREER_PATH}?answers=edit`;
const BACK = encodeURIComponent(CAREER_PATH);

export function CareerPage() {
  const accountId = useAccountId();
  return <CareerInner key={accountId ?? "none"} />;
}

const NONE: Answers = { kinds: [], notSure: false };

function CareerInner() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // P0: an account without a profile is not asked anything (the 403 of the first read marks the account the same way)
  const noProfile = useMe().data?.has_profile === false;
  const query = useCareer({ enabled: !noProfile });
  const state = query.data;
  const base = state?.data;

  const actions = useCareerActions(state?.revision ?? null, base?.result?.madeAt ?? null);

  // the tiles: null = nothing touched yet, show the saved answers (or the prefill); opening S3 shows the saved answers again
  const [touched, setTouched] = useState<Answers | null>(null);
  const [error, setError] = useState(false);
  const editing = params.get("answers") === "edit" && Boolean(base?.result);
  const wasEditing = useRef(editing);
  // the revision of the saved answers the editor was opened with (sent as expected_revision); undefined = not opened yet
  const opened = useRef<number | null | undefined>(undefined);
  const loaded = Boolean(state);
  const revision = state?.revision ?? null;
  useEffect(() => {
    if (loaded && opened.current === undefined) opened.current = revision;
    if (editing && !wasEditing.current) {
      opened.current = revision;
      setTouched(null);
      setError(false);
    }
    wasEditing.current = editing;
  }, [editing, loaded, revision]);

  // back from a posting (`?direction=&posting=`): focus that row, or the direction's heading when the posting is gone (ui-spec, openings)
  const returnDirection = params.get("direction");
  const returnPosting = params.get("posting");
  const settled = Boolean(base?.result) && !editing && !query.isFetching;
  useEffect(() => {
    if (!returnDirection || !settled) return;
    requestAnimationFrame(() => {
      const tray = document.getElementById(`direction-${returnDirection}`);
      const row = returnPosting ? [...(tray?.querySelectorAll<HTMLElement>('[data-testid="opening-row"]') ?? [])].find((el) => el.dataset.id === returnPosting) : undefined;
      (row ?? document.getElementById(`name-${returnDirection}`))?.focus();
      setParams({}, { replace: true });
    });
  }, [returnDirection, returnPosting, settled, setParams]);

  const load: LoadState = noProfile ? "ready" : state ? "ready" : query.isError && !query.isFetching ? "error" : "loading";
  const screen: CareerScreen = editing ? "change" : base?.result ? "result" : "ask";
  const draft = touched ?? base?.answers ?? { kinds: base?.prefill ?? NONE.kinds, notSure: false };

  const data: CareerData | undefined = noProfile ? NO_PROFILE : !state ? undefined : screen === "result" ? forResultScreen(state) : state.data;
  // a failure of this page's own submit shows like one the server reports, until the next try
  const shown: CareerData | undefined = data && actions.problem && !data.run.running ? { ...data, run: { ...data.run, problem: actions.problem } } : data;

  const onSubmit = async (mode: "run" | "save") => {
    if (!draft.notSure && draft.kinds.length === 0) {
      setError(true);
      return;
    }
    const outcome = await actions.submit(draft, mode, opened.current ?? null, (rev) => { opened.current = rev; });
    if (outcome.reloadAnswers) setTouched(null);
    if (outcome.conflict) {
      // other answers were saved since the editor opened: the state is reloaded, the draft stays, and the next save is checked against them
      opened.current = outcome.conflict.revision === undefined ? ((await query.refetch()).data?.revision ?? null) : outcome.conflict.revision;
      toast.error("Your answers changed elsewhere", { description: "We reloaded them. Your picks are still here; check them and try again." });
    }
    // S3 has no place for the first-run notice: the same words come as a toast, and the tiles stay
    if (outcome.problem && editing) toast.error(outcome.problem === "unavailable" ? "Career directions aren't available right now." : "Couldn't update your directions.");
    if (outcome.leave) {
      setTouched(null);
      if (outcome.saved && mode === "save") toast.success("Answers saved");
      if (editing) navigate(CAREER_PATH);
    }
  };

  return (
    <CareerView
      load={load}
      data={shown}
      screen={screen}
      draft={draft}
      onDraft={(next) => { setTouched(next); setError(false); }}
      error={error}
      starting={actions.starting}
      onSubmit={(mode) => void onSubmit(mode)}
      onUpdate={() => void actions.update()}
      onRetryLoad={() => void query.refetch()}
      routes={{
        result: CAREER_PATH,
        change: CHANGE_PATH,
        createProfile: `/onboarding?next=${encodeURIComponent(CAREER_PATH)}`,
        projects: `/app/profile/edit?back=${BACK}#projects`,
        skills: `/app/profile/skills?back=${BACK}`,
        opening: (id, directionId) => `/app/opportunities/${id}?from=career&direction=${encodeURIComponent(directionId)}`,
        field: (value) => `/app/opportunities?field=${encodeURIComponent(value)}`,
      }}
    />
  );
}
