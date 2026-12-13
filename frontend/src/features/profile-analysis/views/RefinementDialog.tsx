import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Alert, Button, Checkbox, ChoiceCard, Modal, Radio, ShimmerText, Skeleton, TextareaField } from "@/components/ui";
import { useCompact } from "@/features/skills/views/parts";
import {
  ANSWER_LIMIT, EMPTY_DRAFT, canMeasure, isAnswered,
  type CopyState, type Draft, type FlowFailure, type FlowResult, type FlowStage, type Unavailable,
} from "../refinementFlow";
import { formatAt, type RefinementQuestion } from "../model";
import styles from "./refinementDialog.module.css";

/*
 * AI questions flow (008, revision 16, design-architect). One dialog for the whole flow: a quiet "Question n of N", the
 * question as the focal point, the model's answers, quieter ways out, one forward button. The result is the student's
 * wording in the same quiet inset as the step's "Try writing:" example. No tray footer: the buttons sit at the bottom of the
 * white card and stay in view while the answers scroll. Presentational: state and callbacks come in as props
 * (state machine: refinementFlow.ts).
 */

const NOT_MEASURED = "__not_measured";
/** at most three of the model's answers become tiles */
const MAX_TILES = 3;
/** answers this short sit side by side as a scale (desktop); longer ones, and every answer on phones, form a list */
const SHORT_ANSWER = 16;
const ADVANCE_MS = 250;

/** The label of a step with no section: it opens My profile, so it gets the profile icon, not the pencil */
const OPEN_PROFILE = "Open profile";

export type RefinementDialogProps = {
  open: boolean;
  questions: RefinementQuestion[];
  drafts: Draft[];
  /** the question shown while stage = question */
  index: number;
  stage: FlowStage;
  /** failed = the last request failed; the answers are kept and Try again resends them. limit = 429: the answers are kept, nothing can be sent until the limit lifts */
  failure: FlowFailure;
  result: FlowResult | null;
  /** the student's current text the wording replaces (`refinement.original_text`), shown on every result; null = the step has none, no line */
  original: string | null;
  /** where an added wording goes ("About", "your project description"); used when the result's `placement` is start or end */
  target: string;
  /** when the daily wording limit lifts (ISO); used by stage = limit and failure = limit */
  resetsAt: string | null;
  /** why the questions are gone, while stage = unavailable */
  unavailable: Unavailable;
  copy: CopyState;
  /** the step's edit action, e.g. "Edit projects"; "Open profile" (pencil replaced by the profile icon) when the step has no section */
  editLabel: string;
  onDraftChange: (index: number, change: Partial<Draft>) => void;
  onBack: () => void;
  onNext: () => void;
  onChangeAnswers: () => void;
  onCopy: (text: string) => void;
  onEdit: () => void;
  onClose: () => void;
};

export function RefinementDialog(p: RefinementDialogProps) {
  const compact = useCompact();
  const content = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const measured = useRef<HTMLInputElement>(null);
  const answers = useRef<HTMLFieldSetElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const resultAction = useRef<HTMLButtonElement>(null);
  const working = useRef<HTMLDivElement>(null);
  const copyField = useRef<HTMLTextAreaElement>(null);
  const pointer = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const live = useRef(p);
  useEffect(() => { live.current = p; });

  const last = p.index === p.questions.length - 1;
  const question = p.questions[p.index];
  const draft = p.drafts[p.index] ?? EMPTY_DRAFT;
  const pick = draft.pick;
  const anyAnswered = p.drafts.some(isAnswered);
  const writing = pick === "own";
  const copyFailed = p.copy === "failed";

  // A pending auto-advance is dropped on any new selection, input, question change, stage change and close
  const cancelAdvance = () => window.clearTimeout(timer.current);
  useEffect(() => cancelAdvance, [p.index, p.stage, p.open]);

  // Focus follows the flow: the chosen answer (else the first) or the field, the failure, the wait, the result's main action.
  // On opening the dialog focuses its first control itself, so the move waits a frame.
  const moment = `${p.open}|${p.stage}|${p.index}|${p.failure}|${writing}|${copyFailed}`;
  const lastMoment = useRef("");
  const moveTicket = useRef(0);
  useLayoutEffect(() => {
    if (!p.open) { lastMoment.current = ""; return; }
    const moved = lastMoment.current !== moment;
    lastMoment.current = moment;
    const active = document.activeElement;
    // within one moment focus moves only when it was lost (e.g. "Clear choice" removed itself)
    if (!moved && active && active !== document.body && content.current?.closest("dialog")?.contains(active) && !active.matches("[aria-label=Close]")) return;
    let target: HTMLElement | null | undefined = null;
    if (p.stage === "question") {
      target = p.failure ? notice.current
        : answers.current ? (answers.current.querySelector<HTMLElement>("input:checked") ?? answers.current.querySelector<HTMLElement>("input"))
        : pick === "not_measured" ? measured.current : field.current;
    } else if (p.stage === "generating") target = working.current;
    else if (p.stage === "result") target = copyFailed ? copyField.current : resultAction.current;
    else target = resultAction.current;
    // the dialog may not be open yet (it opens in its own effect and focuses its first control): wait until it is.
    // The newest move wins; a re-render in between does not cancel it.
    const ticket = ++moveTicket.current;
    let tries = 0;
    const move = () => {
      if (ticket !== moveTicket.current || !target?.isConnected) return;
      const dialog = content.current?.closest("dialog");
      if (dialog?.open || tries++ > 30) target.focus();
      else requestAnimationFrame(move);
    };
    requestAnimationFrame(move);
  }, [moment, p.open, p.stage, p.failure, pick, copyFailed]);
  useEffect(() => { if (p.copy === "failed") requestAnimationFrame(() => copyField.current?.select()); }, [p.copy]);

  /** One advance per question and selection: it runs only if the same answer is still chosen in the same open question */
  const scheduleAdvance = (value: string) => {
    cancelAdvance();
    const quick = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const at = p.index;
    timer.current = window.setTimeout(() => {
      const now = live.current;
      const d = now.drafts[at];
      const still = d && (value === NOT_MEASURED ? d.pick === "not_measured" : d.pick === "option" && d.option === value);
      if (now.open && now.stage === "question" && now.index === at && still) now.onNext();
    }, quick ? 0 : ADVANCE_MS);
  };
  const choose = (value: string) => {
    p.onDraftChange(p.index, value === NOT_MEASURED ? { pick: "not_measured" } : { pick: "option", option: value });
    if (pointer.current && !last) scheduleAdvance(value);
    pointer.current = false;
  };
  // tapping the answer that is already chosen (after Back) fires no change event, so the click moves on
  const tapChosen = (event: MouseEvent<HTMLFieldSetElement>) => {
    if (!pointer.current) return;
    const input = (event.target as HTMLElement).closest("label")?.querySelector("input");
    const chosen = pick === "option" ? draft.option : pick === "not_measured" ? NOT_MEASURED : null;
    if (input?.type === "radio" && input.value === chosen) {
      pointer.current = false;
      if (!last) scheduleAdvance(input.value);
    }
  };
  const writeOwn = () => {
    cancelAdvance();
    p.onDraftChange(p.index, { pick: "own", from: pick === "option" || pick === "not_measured" ? pick : draft.from });
  };
  const showChoices = () => p.onDraftChange(p.index, { pick: draft.from });
  const submitWithKeyboard = (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); p.onNext(); }
  };
  const close = () => { cancelAdvance(); p.onClose(); };

  const result = p.result;
  const status = p.stage === "generating" ? "Writing suggested wording."
    : p.stage === "result" ? (result?.action === "generate_rewrite" ? (p.copy === "copied" ? "Wording copied." : "Suggested wording is ready.") : "Your wording stays as it is.") : "";

  const nav = (start: ReactNode, end: ReactNode) => (
    <div className={styles.nav}>
      {start && <div className={styles.navStart}>{start}</div>}
      <div className={styles.navEnd}>{end}</div>
    </div>
  );
  const limitLine = `You can get wording again ${p.resetsAt ? formatAt(p.resetsAt) : "within 24 hours"}.`;
  const replaces = (text: string | null, label: string) => text ? (
    <blockquote className={styles.quote} data-testid="refinement-original"><span className={styles.lead}>{label}: </span>{text}</blockquote>
  ) : null;

  let title: ReactNode = null;
  let body: ReactNode = null;

  if (p.stage === "question" && question) {
    const measurable = canMeasure(question);
    const options = (question.options ?? []).slice(0, MAX_TILES);
    const own = pick === "own" || options.length === 0;
    const scale = !compact && options.length > 1 && options.every((option) => option.length <= SHORT_ANSWER);
    const left = ANSWER_LIMIT - draft.text.length;
    const stuck = p.failure === "limit" && last;
    const label = stuck ? "Close" : p.failure === "failed" ? "Try again" : last ? (anyAnswered ? "Get wording" : "Skip") : isAnswered(draft) ? "Next" : "Skip";
    const name = `refinement-${p.index}`;
    const questionId = `${name}-question`;
    title = (
      <>
        <span className={styles.label} data-testid="refinement-progress">Question {p.index + 1} of {p.questions.length}</span>
        <span id={questionId} className={styles.question}>{question.question}</span>
      </>
    );
    body = (
      <>
        <div className={styles.stack}>
          {p.failure && (
            <div ref={notice} tabIndex={-1} className={styles.focusTarget} data-testid="refinement-failed">
              {p.failure === "limit"
                ? <Alert tone="neutral" data-testid="refinement-limit">{limitLine} Your answers are kept.</Alert>
                : <Alert tone="error">Couldn't get suggested wording. Your answers are kept, try again.</Alert>}
            </div>
          )}
          {!own ? (
            <fieldset
              key={p.index}
              ref={answers}
              className={styles.answers}
              aria-labelledby={questionId}
              onPointerDownCapture={() => { pointer.current = true; }}
              onKeyDownCapture={() => { pointer.current = false; cancelAdvance(); }}
              onClick={tapChosen}
            >
              <div className={styles.tiles} data-layout={scale ? "scale" : "list"} data-count={options.length}>
                {options.map((option) => (
                  <ChoiceCard
                    key={option}
                    type="radio"
                    size={scale ? "sm" : "md"}
                    name={name}
                    value={option}
                    label={option}
                    checked={pick === "option" && draft.option === option}
                    onChange={() => choose(option)}
                  />
                ))}
              </div>
              <div className={styles.alternatives}>
                {measurable && (
                  <Radio name={name} value={NOT_MEASURED} label="I didn't measure this" checked={pick === "not_measured"} onChange={() => choose(NOT_MEASURED)} />
                )}
                <Button variant="ghost" size={compact ? "md" : "sm"} icon={<Icon name="edit" />} onClick={writeOwn} data-testid="refinement-own">Write your own</Button>
                {(pick === "option" || pick === "not_measured") && (
                  <Button variant="ghost" size={compact ? "md" : "sm"} onClick={() => { cancelAdvance(); p.onDraftChange(p.index, { pick: "none" }); }} data-testid="refinement-clear">Clear choice</Button>
                )}
              </div>
            </fieldset>
          ) : (
            <div className={styles.answers}>
              <TextareaField
                key={p.index}
                ref={field}
                hideLabel
                label={question.question}
                value={pick === "not_measured" ? "" : draft.text}
                onChange={(event) => p.onDraftChange(p.index, { pick: "own", text: event.target.value })}
                onKeyDown={submitWithKeyboard}
                maxLength={ANSWER_LIMIT}
                rows={4}
                disabled={pick === "not_measured"}
                hint={left <= 400 ? `${left} characters left` : undefined}
              />
              {options.length > 0 ? (
                <div className={styles.alternatives}>
                  <Button variant="ghost" size={compact ? "md" : "sm"} icon={<Icon name="arrowLeft" />} onClick={showChoices} data-testid="refinement-show-choices">Show choices</Button>
                </div>
              ) : measurable && (
                <div className={styles.alternatives}>
                  <Checkbox
                    ref={measured}
                    label="I didn't measure this"
                    checked={pick === "not_measured"}
                    onChange={(event) => p.onDraftChange(p.index, { pick: event.target.checked ? "not_measured" : draft.text.trim() ? "own" : "none" })}
                  />
                </div>
              )}
            </div>
          )}
        </div>
        {nav(
          p.index > 0 ? <Button variant="ghost" icon={<Icon name="arrowLeft" />} onClick={() => { cancelAdvance(); p.onBack(); }}>Back</Button> : null,
          <Button variant={label === "Skip" || stuck ? "secondary" : "primary"} onClick={() => { cancelAdvance(); if (stuck) p.onClose(); else p.onNext(); }} data-testid="refinement-next">{label}</Button>,
        )}
      </>
    );
  } else if (p.stage === "generating") {
    title = <span className={styles.label} data-testid="refinement-progress">Suggested wording</span>;
    body = (
      <>
        <div ref={working} tabIndex={-1} className={styles.focusTarget}>
          <div className={styles.stack} aria-busy="true" data-testid="refinement-generating">
            <div className={styles.wording} aria-hidden="true">
              <span className={styles.lines}>
                <Skeleton width="100%" height={14} radius={6} />
                <Skeleton width="92%" height={14} radius={6} />
                <Skeleton width="58%" height={14} radius={6} />
              </span>
            </div>
            <p className={styles.note}><ShimmerText>Writing your wording…</ShimmerText></p>
          </div>
        </div>
        {nav(
          <Button variant="ghost" disabled>Change answers</Button>,
          <>
            <Button variant="secondary" icon={<Icon name={p.editLabel === OPEN_PROFILE ? "profile" : "edit"} />} disabled>{p.editLabel}</Button>
            <Button icon={<Icon name="copy" />} disabled>Copy wording</Button>
          </>,
        )}
      </>
    );
  } else if (p.stage === "limit") {
    title = <span className={styles.label} data-testid="refinement-progress">Wording limit reached</span>;
    body = (
      <>
        <Alert tone="neutral" data-testid="refinement-limit">{limitLine}</Alert>
        {nav(null, <Button ref={resultAction} variant="secondary" onClick={close}>Close</Button>)}
      </>
    );
  } else if (p.stage === "unavailable") {
    title = <span className={styles.label} data-testid="refinement-progress">Questions unavailable</span>;
    body = (
      <>
        <Alert tone="error" data-testid="refinement-unavailable" data-reason={p.unavailable}>
          {p.unavailable === "replaced"
            ? "This analysis was replaced by a newer one, so these questions no longer apply. Close this window to see the current steps."
            : "Your profile changed after this analysis, so these questions are out of date. Update your analysis to get new questions."}
        </Alert>
        {nav(null, <Button ref={resultAction} variant="secondary" onClick={close}>Close</Button>)}
      </>
    );
  } else if (result?.action === "generate_rewrite") {
    title = <span className={styles.label} data-testid="refinement-progress">Suggested wording</span>;
    body = (
      <>
        <div className={styles.stack}>
          {copyFailed ? (
            <TextareaField
              ref={copyField}
              hideLabel
              label="Suggested wording to copy"
              readOnly
              rows={4}
              value={result.after}
              onFocus={(event) => event.currentTarget.select()}
              hint="Couldn't copy automatically. Select the text and copy it."
              data-testid="refinement-copy-field"
            />
          ) : (
            <div className={styles.wording}>
              <p className={styles.wordingText} data-testid="refinement-after">{result.after}</p>
            </div>
          )}
          <p className={styles.note} data-testid="refinement-explanation">{result.explanation}</p>
          {result.placement ? (
            <p className={styles.quote} data-testid="refinement-placement" data-placement={result.placement}>
              <span className={styles.lead}>Add at the {result.placement === "start" ? "start" : "end"} of {p.target}</span>
            </p>
          ) : replaces(p.original, "Replaces")}
        </div>
        {nav(
          <Button variant="ghost" onClick={p.onChangeAnswers} data-testid="refinement-change">Change answers</Button>,
          <>
            <Button variant="secondary" icon={<Icon name={p.editLabel === OPEN_PROFILE ? "profile" : "edit"} />} onClick={p.onEdit} data-testid="refinement-edit">{p.editLabel}</Button>
            <Button ref={resultAction} icon={<Icon name={p.copy === "copied" ? "check" : "copy"} />} onClick={() => p.onCopy(result.after)} data-testid="refinement-copy">
              {p.copy === "copied" ? "Copied" : "Copy wording"}
            </Button>
          </>,
        )}
      </>
    );
  } else if (result) {
    // the server kept the wording (guidance), or the client had nothing to send
    const text = result.action === "preserve_original"
      ? result.guidance
      : result.measured
        ? "You haven't measured these yet, so your wording stays as it is. Add the numbers when you have them."
        : "You skipped every question, so your wording stays as it is.";
    title = <span className={styles.label} data-testid="refinement-progress">Keep your wording</span>;
    body = (
      <>
        <div className={styles.stack}>
          <p className={styles.sentence} data-testid="refinement-guidance">{text}</p>
          {replaces(p.original, "Your wording")}
        </div>
        {nav(
          <Button variant="ghost" onClick={p.onChangeAnswers} data-testid="refinement-change">Change answers</Button>,
          <Button ref={resultAction} onClick={close} data-testid="refinement-done">Done</Button>,
        )}
      </>
    );
  }

  return (
    <Modal
      open={p.open && title !== null}
      onClose={close}
      busy={p.stage === "generating"}
      size="lg"
      title={title ?? ""}
      data-testid="refinement-flow"
      data-stage={p.stage}
    >
      <div ref={content} className={styles.content}>
        <p className="sr-only" role="status" data-testid="refinement-said">{status}</p>
        {body}
      </div>
    </Modal>
  );
}
