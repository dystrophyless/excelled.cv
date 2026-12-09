import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { SegmentedControl, toast } from "@/components/ui";
import {
  CAREER_PATH, DETAILS_PATH, IDLE, LONG_RESULT, MADE_AT, PERSONA_IDS, PROJECTS_HREF, RESETS_AT, SKILLS_HREF, buildResult, fieldHref, firstVisit, noProfile,
  personaLine, personaName, picksOf, skillsOf, withResult, type PersonaId,
} from "@/features/career/mocks";
import { sameAnswers, type Answers, type CareerData, type LoadState, type Stale } from "@/features/career/model";
import { CareerView, type CareerScreen } from "@/features/career/views/CareerView";
import styles from "@/features/career/views/career.module.css";
import { matchOf } from "@/features/opportunities/matchMocks";
import { CATALOG, MOCK_TODAY, detailOf } from "@/features/opportunities/mocks";
import { OpportunityDetailsView, type OpportunityDetailsState } from "@/features/opportunities/views/OpportunityDetailsView";

/*
 * Prototype wiring for 013-career-v2 (proposal-ux.md): the one question, the answer as equal trays, the edit of the answers and the
 * opportunity details opened from Career ("← Career", back to the same direction and row). The "server" is component state and a timer.
 *   ?state=    the starting state            ?persona=  who the student is (the result depends on the persona and the picks)
 *   ?answers=  edit | view                   ?a= / ?rs= the saved answers ("design.product" or "ns") and the start of a run in flight:
 *              they keep the run and its result when the student leaves for a posting and comes back.
 * The first design (013-career-recommendations) is kept untouched next to this one.
 */

const RUN_MS = 3200;

export const CAREER_STATES = [
  "ask", "ask-prefilled", "ask-three", "ask-not-sure", "ask-error", "ask-failed", "ask-unavailable", "running",
  "result", "result-two", "result-one", "result-thin", "result-not-sure", "result-backend", "result-medicine", "result-words", "non-it", "empty", "empty-not-sure",
  "out-of-date", "out-of-date-answers", "out-of-date-both", "updating", "update-failed", "limit", "update-unavailable",
  "change", "change-limit", "no-profile", "loading", "load-error", "long-texts",
] as const;
type PreviewState = (typeof CAREER_STATES)[number];

type Model = { load: LoadState; data: CareerData; draft: Answers; error: boolean };

/** Who a state is about, when the address does not say */
const STATE_PERSONA: Partial<Record<PreviewState, PersonaId>> = {
  "ask-prefilled": "dana", "result-thin": "aibek", "result-not-sure": "aibek", "result-backend": "dana", "result-medicine": "aruzhan",
  "result-words": "zarina", "non-it": "madina", "empty-not-sure": "dias",
};
const NOT_SURE: Answers = { kinds: [], notSure: true };

const trim = (d: CareerData, n: number): CareerData => ({ ...d, result: d.result && { ...d.result, directions: d.result.directions.slice(0, n) } });
const run = (over: Partial<CareerData["run"]> = {}): CareerData["run"] => ({ ...IDLE, id: "run-1", ...over });
const PROFILE: Stale = { answers: false, profile: true };

function initial(s: PreviewState, who: PersonaId): Model {
  const m = (data: CareerData, over: Partial<Model> = {}): Model => ({ load: "ready", data, draft: data.answers ?? { kinds: data.prefill, notSure: false }, error: false, ...over });
  const old = (over: Partial<CareerData> = {}, stale: Stale = PROFILE) => withResult(who, over, stale);
  switch (s) {
    case "ask": case "ask-prefilled": return m(firstVisit(who));
    case "ask-three": return m(firstVisit(who), { draft: { kinds: ["design", "data", "product"], notSure: false } });
    case "ask-not-sure": return m(firstVisit(who), { draft: NOT_SURE });
    case "ask-error": return m(firstVisit(who), { error: true });
    case "ask-failed": return m(firstVisit(who, { run: run({ problem: "failed" }) }), { draft: picksOf(who) });
    case "ask-unavailable": return m(firstVisit(who, { run: run({ problem: "unavailable" }) }), { draft: picksOf(who) });
    case "running": return m(firstVisit(who, { answers: picksOf(who), run: run({ running: true }) }), { draft: picksOf(who) });
    case "result": case "result-thin": case "result-backend": case "result-medicine": case "result-words": case "non-it": case "change": return m(withResult(who));
    case "result-not-sure": case "empty-not-sure": return m(withResult(who, {}, undefined, NOT_SURE));
    case "result-two": return m(trim(withResult(who), 2));
    case "result-one": return m(trim(withResult(who), 1));
    case "empty": return m(withResult(who, { result: { madeAt: MADE_AT, stale: { answers: false, profile: false }, directions: [] } }));
    case "out-of-date": return m(old());
    case "out-of-date-answers": return m(old({}, { answers: true, profile: false }));
    case "out-of-date-both": return m(old({}, { answers: true, profile: true }));
    case "updating": return m(old({ run: run({ running: true }) }));
    case "update-failed": return m(old({ run: run({ problem: "failed" }) }));
    case "limit": case "change-limit": return m(old({ run: run({ limitAt: RESETS_AT }) }, s === "limit" ? PROFILE : { answers: false, profile: false }));
    case "update-unavailable": return m(old({ run: run({ problem: "unavailable" }) }));
    case "no-profile": return m(noProfile());
    case "loading": return m(withResult(who), { load: "loading" });
    case "load-error": return m(withResult(who), { load: "error" });
    case "long-texts": return m(withResult(who, { result: LONG_RESULT }));
  }
}

const EDITING: ReadonlySet<PreviewState> = new Set(["change", "change-limit"]);
const encode = (a: Answers) => (a.notSure ? "ns" : a.kinds.join("."));
const decode = (v: string): Answers => (v === "ns" ? NOT_SURE : { kinds: v.split(".").filter(Boolean), notSure: false });

export function CareerV2Prototype() {
  const state = useViewState(CAREER_STATES);
  const [params, setParams] = useSearchParams();
  const who = (PERSONA_IDS.find((x) => x === params.get("persona")) ?? STATE_PERSONA[state] ?? "timur") as PersonaId;
  return (
    <>
      <CareerInner key={`${state}-${who}`} start={state} who={who} />
      {params.get("bar") !== "0" && (
        <div className={styles.personaBar} data-testid="persona-bar" title={`${personaName(who)}: ${personaLine(who)}`}>
          <SegmentedControl
            aria-label="Student"
            size="sm"
            value={who}
            onChange={(v) => {
              const next = new URLSearchParams(params);
              ["a", "ra", "rs", "fresh", "answers", "row"].forEach((k) => next.delete(k));
              next.set("persona", v);
              setParams(next, { replace: true });
            }}
            options={PERSONA_IDS.map((id) => ({ value: id, label: personaName(id) }))}
          />
        </div>
      )}
      {params.get("bar") !== "0" && <StateSwitcher states={CAREER_STATES} />}
    </>
  );
}

/** The model of a state plus what the address says: saved answers, the last completed result, the run in flight */
function fromAddress(start: PreviewState, who: PersonaId, sp: URLSearchParams): Model {
  const m = initial(start, who);
  const a = sp.get("a");
  if (!a) return m;
  const saved = decode(a);
  const seedResult = m.data.result;
  const rs = Number(sp.get("rs"));
  const going = rs > 0 && Date.now() - rs < RUN_MS;
  const expired = rs > 0 && !going; // the run finished while the student was away
  const fresh = sp.get("fresh") === "1" || expired;
  const doneAnswers = expired ? saved : sp.get("ra") ? decode(sp.get("ra")!) : m.data.answers ?? saved;
  const stale: Stale = { answers: !sameAnswers(saved, doneAnswers), profile: fresh ? false : Boolean(seedResult?.stale.profile) };
  if (!fresh && !sp.get("ra") && seedResult?.stale.answers) stale.answers = true;
  const result = seedResult || sp.get("ra") || expired ? buildResult(who, doneAnswers, stale) : null;
  const runInfo = going ? run({ id: `run-${rs}`, running: true }) : fresh ? { ...IDLE, id: `run-${rs || "u"}` } : { ...m.data.run, running: false, problem: m.data.run.problem };
  return { ...m, draft: saved, data: { ...m.data, answers: saved, result, run: runInfo } };
}

function CareerInner({ start, who }: { start: PreviewState; who: PersonaId }) {
  const here = useLocation();
  const [params, setParams] = useSearchParams();

  // three things live in the address, apart from each other: the saved answers (?a=), the last completed result (?ra=, ?fresh=)
  // and the quota (the seeded state's limit, kept until a run completes). A run in flight is ?rs= (its start).
  const [model, setModel] = useState<Model>(() => fromAddress(start, who, new URLSearchParams(window.location.search)));
  const timer = useRef<number | undefined>(undefined);
  const [starting, setStarting] = useState(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const { data, draft } = model;
  const editing = params.has("answers") ? params.get("answers") === "edit" : EDITING.has(start);
  const screen: CareerScreen = editing ? "change" : data.result ? "result" : "ask";

  // opening the edit shows the saved answers
  const wasEditing = useRef(editing);
  useEffect(() => {
    if (editing && !wasEditing.current && data.answers) setModel((m) => ({ ...m, draft: data.answers!, error: false }));
    wasEditing.current = editing;
  }, [editing, data.answers]);

  // read the live address, not the render's copy: timers outlive the render that made them
  const update = (fn: (n: URLSearchParams) => void, replace = true, keepDraft = true) => {
    const n = new URLSearchParams(window.location.search);
    fn(n);
    setParams(n, { replace });
    setModel((m) => ({ ...fromAddress(start, who, n), draft: keepDraft ? m.draft : fromAddress(start, who, n).draft, error: false }));
  };
  const toView = (n: URLSearchParams) => { n.set("state", start); n.set("answers", "view"); };

  // a run ends: its answers become the completed result, the quota and the old-context line are gone
  const finish = (answers: Answers) => update((n) => { n.set("a", encode(answers)); n.set("ra", encode(answers)); n.set("fresh", "1"); n.delete("rs"); });
  // a run that was going when the page opened (a seeded state, or the address) ends by itself
  useEffect(() => {
    if (!data.run.running) return;
    const rs = Number(params.get("rs"));
    const left = rs > 0 ? Math.max(0, RUN_MS - (Date.now() - rs)) : RUN_MS;
    const answers = data.answers ?? draft;
    if (!(rs > 0)) update((n) => n.set("rs", String(Date.now() - (RUN_MS - left))));
    timer.current = window.setTimeout(() => { timer.current = undefined; finish(answers); }, left);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // coming back from a posting: the direction in view and the posting's row focused; a closed posting falls back to the direction's heading
  useEffect(() => {
    if (!here.hash.startsWith("#direction-")) return;
    const el = document.getElementById(here.hash.slice(1));
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    const row = params.get("row");
    const target = (row && el.querySelector<HTMLElement>(`[data-testid="opening-row"][data-id="${row}"]`)) || el.querySelector<HTMLElement>("h2");
    target?.focus({ preventScroll: true });
    if (row) setParams((prev) => { const n = new URLSearchParams(prev); n.delete("row"); return n; }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startRun = (answers: Answers, leaveEdit: boolean) => {
    if (starting || data.run.running) return; // one run at a time, from the first click
    setStarting(true);
    window.setTimeout(() => {
      setStarting(false);
      update((n) => { n.set("a", encode(answers)); n.set("rs", String(Date.now())); if (leaveEdit) toView(n); }, !leaveEdit);
      timer.current = window.setTimeout(() => { timer.current = undefined; finish(answers); }, RUN_MS);
    }, 350);
  };

  const onSubmit = (mode: "run" | "save") => {
    if (!draft.notSure && draft.kinds.length === 0) { setModel((m) => ({ ...m, error: true })); return; }
    if (mode === "save") {
      update((n) => { n.set("a", encode(draft)); toView(n); }, false);
      toast.success("Answers saved");
      return;
    }
    startRun(draft, editing);
  };
  const onUpdate = () => startRun(data.answers ?? draft, false);

  const to = (answers: "edit" | "view") => {
    const n = new URLSearchParams(params);
    n.set("state", start);
    n.set("answers", answers);
    n.delete("row");
    return `${CAREER_PATH}?${n}`;
  };
  const openingHref = (id: string, directionId: string) => {
    const back = new URLSearchParams(params);
    back.set("state", start);
    back.delete("row");
    return `${DETAILS_PATH}?id=${id}&p=${who}&dir=${directionId}&back=${encodeURIComponent(back.toString())}`;
  };
  const bar = params.get("bar") === "0" ? "&bar=0" : ""; // the dev-bar flag survives the trip through onboarding
  const createProfile = `/prototypes/003-profiles/onboarding?return=${encodeURIComponent(`${CAREER_PATH}?state=ask${bar}`)}&cancel=${encodeURIComponent(`${CAREER_PATH}?state=no-profile${bar}`)}`;

  return (
    <CareerView
      load={model.load}
      data={data}
      screen={screen}
      draft={draft}
      onDraft={(next) => setModel((m) => ({ ...m, draft: next, error: false }))}
      error={model.error}
      starting={starting}
      onSubmit={onSubmit}
      onUpdate={onUpdate}
      onRetryLoad={() => { toast("Reloaded"); setModel(initial("result", who)); }}
      routes={{ result: to("view"), change: to("edit"), createProfile, projects: PROJECTS_HREF, skills: SKILLS_HREF, opening: openingHref, field: fieldHref }}
    />
  );
}

/* ── Opportunity details opened from Career ─────────────── */

export const CAREER_DETAILS_STATES = ["default"] as const;

export function CareerV2DetailsPrototype() {
  const [params] = useSearchParams();
  const id = params.get("id") ?? "o10";
  // the same persona and the same 010 calculation as the row on Career; only the row hides a percent under 25%, the details shows the number
  const who = (PERSONA_IDS.find((x) => x === params.get("p")) ?? "timur") as PersonaId;
  const base = detailOf(id);
  const opportunity = base && { ...base, match: matchOf(base, { skills: skillsOf(who), reason: false }) };
  const viewState: OpportunityDetailsState = opportunity ? "ready" : "unavailable";
  const dir = params.get("dir");
  const back = new URLSearchParams(params.get("back") ?? "state=result");
  back.set("row", id);
  return (
    <>
      <OpportunityDetailsView
        state={viewState}
        opportunity={opportunity}
        catalog={CATALOG}
        today={MOCK_TODAY}
        backTo={`${CAREER_PATH}?${back}${dir ? `#direction-${dir}` : ""}`}
        backLabel="Career"
        onCopyLink={() => toast.success("Link copied")}
        onRetry={() => undefined}
        skillsHref={SKILLS_HREF}
      />
      {params.get("bar") !== "0" && <StateSwitcher states={CAREER_DETAILS_STATES} />}
    </>
  );
}
