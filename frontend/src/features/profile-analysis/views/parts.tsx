import { forwardRef, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Button, ThinkingLoader } from "@/components/ui";
import type { Option } from "@/features/profiles/model";
import { useCompact } from "@/features/skills/views/parts";
import { useElapsed } from "@/features/skills/views/waiting";
import {
  ANALYSIS_LIMITS, SECTION_TARGET, runPhase, stepAnchor,
  type AnalysisRun, type FieldNote, type ShownStep, type Strength, type TemplatePart,
} from "../model";
import styles from "./analysis.module.css";

/* Pieces of S2. Presentational: data and callbacks come in as props. */

export const labelOf = (fields: Option[], value: string) => fields.find((f) => f.value === value)?.label ?? value;

export function joinAnd(items: string[]) {
  if (items.length <= 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Revision 19: a new analysis gives each field one short paragraph (`assessment`, up to 280 characters), plain text with no icon
 * (nothing implies good or bad). Analyses stored earlier keep the two lines below. Per field, legacy: what the profile already shows (success check) and what is missing (neutral minus), each on its own line.
 * Either may be absent. All absent (the model gave no note): a fixed line, never a claim about the profile, and Edit projects:
 * one under the line for a single blank field; with 2 or more blank fields each row keeps the short line and one shared
 * action follows the list (round 13). Screen readers hear "Shown:" / "Missing:".
 */
export function ReadinessReadout({ notes, fields, onEditProjects }: {
  notes: FieldNote[]; fields: Option[]; onEditProjects: (source: string) => void;
}) {
  const size = useCompact() ? "md" : "sm";
  const blank = notes.filter((n) => !n.assessment && !n.shown && !n.missing);
  const grouped = blank.length >= 2;
  const action = (source: string, label: string) => (
    <Button variant="secondary" size={size} icon={<Icon name="edit" />} className={styles.readAction} aria-label={label} onClick={() => onEditProjects(source)}>Edit projects</Button>
  );
  return (
    <>
      <ul className={styles.readList} aria-label="By field" data-testid="analysis-readout">
        {notes.map((n) => (
          <li key={n.field} id={`note-${n.field}`} tabIndex={-1} className={styles.readRow} data-field={n.field}>
            <span className={styles.readField}>{labelOf(fields, n.field)}</span>
            <span className={styles.readParts}>
              {n.assessment && <p className={styles.readText} data-testid="analysis-assessment">{n.assessment}</p>}
              {!n.assessment && n.shown && (
                <span className={styles.readPart} data-kind="shown">
                  <Icon name="success" size={14} className={styles.partIcon} />
                  <span><span className="sr-only">Shown: </span>{n.shown}</span>
                </span>
              )}
              {!n.assessment && n.missing && (
                <span className={styles.readPart} data-kind="missing">
                  <Icon name="gap" size={14} className={styles.partIcon} />
                  <span><span className="sr-only">Missing: </span>{n.missing}</span>
                </span>
              )}
              {!n.assessment && !n.shown && !n.missing && (
                <>
                  <span className={styles.readText} data-empty="">
                    {grouped ? "No feedback for this field yet." : "No feedback for this field yet. If you've done a project in this area, describe what you built."}
                  </span>
                  {!grouped && action(`note-${n.field}`, `Edit projects for ${labelOf(fields, n.field)}`)}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {grouped && (
        <div id="notes" tabIndex={-1} className={styles.readGroup} data-testid="analysis-blank-action">
          <p className={styles.panelBody}>If you've done a project in these areas, describe what you built.</p>
          {action("notes", "Edit projects for the fields without feedback")}
        </div>
      )}
    </>
  );
}

/** No field chosen: the way to choose one, directly. */
export function NoFields({ onChoose }: { onChoose: () => void }) {
  const compact = useCompact();
  return (
    <div className={styles.noFields} data-testid="analysis-no-fields">
      <p className={styles.panelBody}>No fields chosen.</p>
      <Button variant="secondary" size={compact ? "md" : "sm"} icon={<Icon name="vacancy" />} onClick={onChoose}>Choose fields</Button>
    </div>
  );
}

/* ── Panels of the status card ─────────────────────────────────────────── */

export function IntroPanel({ fieldNames }: { fieldNames: string[] }) {
  return (
    <p className={styles.panelTitle} data-testid="analysis-intro">
      {fieldNames.length > 0 ? `Get feedback for ${joinAnd(fieldNames)}` : "Get feedback on your profile"}
    </p>
  );
}

/**
 * Incomplete (round 13): the goal as an h3 that labels the list, then one row per requirement (always both): marker, what it is,
 * where the student stands, and its own button when open. The first open row's button is the one primary; a later open row's is
 * secondary. Complete = at least 5 saved skills and 1 project. Rows are focus targets (`req-skills`, `req-project`).
 */
export function IncompletePanel({ count, projectsCount, experiencesCount = 0, hasSaved, onAddSkills, onAddProject, onAddExperience, compact }: {
  count: number; projectsCount: number; experiencesCount?: number; hasSaved: boolean; onAddSkills: () => void; onAddProject: () => void;
  /** 015: a second way to meet the same requirement (a ghost button beside "Add a project") */
  onAddExperience?: () => void; compact: boolean;
}) {
  const min = ANALYSIS_LIMITS.minSkills;
  const minProjects = ANALYSIS_LIMITS.minProjects;
  const skillsDone = count >= min;
  // 015: a work experience entry counts like a project
  const evidence = projectsCount + experiencesCount;
  const projectDone = evidence >= minProjects;
  const rows = [
    {
      key: "skills", done: skillsDone, label: `At least ${min} saved skills`,
      status: skillsDone ? `${count} saved` : `${count} of ${min} saved`,
      button: "Add skills", icon: "add" as const, onClick: onAddSkills,
    },
    {
      key: "project", done: projectDone, label: onAddExperience ? `At least ${minProjects} project or work experience` : `At least ${minProjects} project`,
      status: projectDone ? `${evidence} added` : onAddExperience ? "Nothing added" : "No projects added",
      button: "Add a project", icon: "project" as const, onClick: onAddProject,
    },
  ];
  const open = rows.filter((r) => !r.done);
  const firstOpen = open[0]?.key;
  const size = compact ? "md" : "sm";
  const later = open.length === 2 ? "Once both are complete, you'll see your earlier analysis again." : "Once this is complete, you'll see your earlier analysis again.";
  return (
    <div className={styles.panelText} data-testid="analysis-incomplete" data-missing={open.length === 2 ? "both" : open[0]?.key === "skills" ? "skills" : "project"}>
      <h3 className={styles.reqLead} id="analysis-needs">To get feedback, your profile needs:</h3>
      <ul className={styles.reqList} aria-labelledby="analysis-needs">
        {rows.map((r) => (
          <li key={r.key} id={`req-${r.key}`} tabIndex={-1} className={styles.req} data-testid="analysis-requirement" data-requirement={r.key} data-state={r.done ? "done" : "open"}>
            <span className={styles.reqMark} aria-hidden="true">
              <Icon name={r.done ? "success" : "gap"} size={16} className={styles.reqIcon} data-done={r.done ? "" : undefined} />
            </span>
            <span className={styles.reqText}>
              <span className={styles.reqLabel}><span className="sr-only">{r.done ? "Done: " : "Not done: "}</span>{r.label}</span>
              <span className={styles.reqStatus}>{r.status}</span>
            </span>
            {!r.done && (
              <span className={styles.reqActions}>
                <Button variant={r.key === firstOpen ? "primary" : "secondary"} size={size} icon={<Icon name={r.icon} />} onClick={r.onClick}>{r.button}</Button>
                {r.key === "project" && onAddExperience && (
                  <Button variant="ghost" size={size} icon={<Icon name="experience" />} onClick={onAddExperience}>Add work experience</Button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      {hasSaved && <p className={styles.panelBody}>{later}</p>}
    </div>
  );
}

/** a run usually takes 1-2 minutes (live runs 76-175 s); past 2 minutes it is "longer than usual" (the server stops at 330 s) */
const LONG_RUN_S = 120;

export function RunningPanel({ running, serverNow }: { running: NonNullable<AnalysisRun["running"]>; serverNow: string }) {
  const seconds = useElapsed(running.startedAt, serverNow);
  return (
    <div className={styles.running} data-testid="analysis-running" data-phase={runPhase(running)}>
      <ThinkingLoader phases={["Preparing your profile", "AI is writing your feedback"]} phase={running.sentAt ? 1 : 0} />
      <p className={styles.panelBody} data-testid="analysis-running-note">
        {seconds >= LONG_RUN_S ? "Taking longer than usual. You can leave this page." : "This usually takes 1 to 2 minutes. You can leave this page."}
      </p>
    </div>
  );
}

/* ── The send footer: one per page (Analyze, Update analysis, Try again) ───── */

export const SendFoot = forwardRef<HTMLButtonElement, {
  button: string; onClick: () => void; loading?: boolean; compact: boolean; secondary?: boolean;
}>(function SendFoot({ button, onClick, loading, compact, secondary }, ref) {
  return (
    <div className={styles.foot} data-testid="analysis-send">
      <span className={styles.footActions}>
        <Button ref={ref} variant={secondary ? "secondary" : "primary"} size={compact ? "md" : "sm"} loading={loading} onClick={onClick} data-send="">{button}</Button>
      </span>
    </div>
  );
});

/* ── Steps ─────────────────────────────────────────────────────────────── */

export type StepRowProps = {
  step: ShownStep;
  onEdit?: (step: ShownStep) => void;
  onReview?: (step: ShownStep) => void;
  onHide?: (step: ShownStep) => void;
  onRefine?: (step: ShownStep) => void;
};

export const REFINEMENT_ACTION = "Answer AI questions";

/**
 * A sentence to finish. Default: each blank is a chip holding its hint. Pointer over the block, keyboard focus inside it, or a
 * tap on a touch screen fills every blank with its example (the student's own value in regular text, an illustration in italics);
 * leaving or tapping again goes back. Presentational: the parts arrive as props.
 */
export function TemplateBlock({ parts }: { parts: TemplatePart[] }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [tapped, setTapped] = useState(false);
  const pointer = useRef("mouse");
  const block = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const revealed = hover || focus || tapped;
  // the keyboard reveal follows the ring: whenever :focus-visible may have changed (focus, a key press), read it again
  const syncFocus = (el: HTMLElement) => setFocus(el.matches(":focus-visible"));
  // a tap latch ends with a tap anywhere outside the block (focus moving away ends it too, in onBlur)
  useEffect(() => {
    if (!tapped) return;
    const away = (e: PointerEvent) => { if (!block.current?.contains(e.target as Node)) setTapped(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [tapped]);
  return (
    <div
      ref={block}
      className={styles.example} data-testid="analysis-template" data-revealed={revealed ? "" : undefined}
      role="group" aria-labelledby={labelId} tabIndex={0}
      onPointerDown={(e) => { pointer.current = e.pointerType; }}
      onPointerEnter={(e) => { if (e.pointerType !== "touch") setHover(true); }}
      onPointerLeave={() => setHover(false)}
      onClick={() => { if (pointer.current === "touch") setTapped((value) => !value); }}
      onFocus={(e) => syncFocus(e.currentTarget)}
      onKeyDown={(e) => syncFocus(e.currentTarget)}
      onKeyUp={(e) => syncFocus(e.currentTarget)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocus(false);
        setTapped(false);
      }}
    >
      <span className={styles.templateHead}>
        <span id={labelId} className={styles.exampleLabel}>Template:</span>
        <span className={styles.templateNote} data-on={revealed ? "" : undefined} aria-hidden="true">
          {revealed ? "example" : "Hover or tap to see an example"}
        </span>
      </span>
      <p className={styles.exampleText}>
        {parts.map((part, index) => "text" in part ? <span key={index}>{part.text}</span> : (
          <span key={index} className={styles.blank} data-profile={part.from_profile ? "" : undefined}>
            <span aria-hidden="true">{revealed ? part.example : part.hint}</span>
            <span className="sr-only">{`blank: ${part.hint}, example: ${part.example}`}</span>
          </span>
        ))}
      </p>
    </div>
  );
}

export function StepRow({ step, onEdit, onReview, onHide, onRefine, level = 4 }: StepRowProps & { level?: 3 | 4 }) {
  const H = level === 3 ? "h3" : "h4";
  const size = useCompact() ? "md" : "sm";
  const target = step.section ? SECTION_TARGET[step.section] : null;
  const done = step.state !== "open";
  const title = step.state === "added" ? `${step.skill} added to Skills` : step.state === "edited" && target ? target.done : step.title;
  const refine = step.refinementId ? onRefine : undefined;
  const topicId = step.refinementDescription ? `${stepAnchor(step)}-refinement-topic` : undefined;
  const actions = (onEdit || onReview || onHide) && (
    <span className={styles.rowActions}>
      {step.kind === "skill" && onReview ? (
        <Button variant={refine ? "ghost" : "secondary"} size={size} icon={<Icon name="skill" />} onClick={() => onReview(step)}>{step.skill ? `Review ${step.skill} in Skills` : "Review Skills"}</Button>
      ) : onEdit ? (
        <Button variant={refine ? "ghost" : "secondary"} size={size} icon={<Icon name={target ? "edit" : "profile"} />} onClick={() => onEdit(step)}>{target?.action ?? "Open profile"}</Button>
      ) : null}
      {onHide && <Button variant="ghost" size={size} aria-label={`Hide suggestion: ${step.title}`} onClick={() => onHide(step)}>Hide</Button>}
    </span>
  );
  return (
    <li className={styles.row} id={stepAnchor(step)} tabIndex={-1} data-testid="analysis-step" data-kind={step.kind} data-state={step.state}>
      <span className={styles.iconTile} data-tone={done ? "success" : undefined} aria-hidden="true">
        <Icon name={done ? "check" : step.kind === "skill" ? "skill" : (target?.icon ?? "edit")} size={20} />
      </span>
      <div className={styles.rowText}>
        <H className={styles.rowTitle}>{title}</H>
        {!done && step.evidence && (
          <blockquote className={styles.quote} data-testid="analysis-evidence">
            <span className="sr-only">From your profile: </span>“{step.evidence}”
          </blockquote>
        )}
        {!done && <p className={styles.rowReason}>{step.issue ? `${step.issue} ${step.reason}` : step.reason}</p>}
        {!done && step.action && <p className={styles.rowDo} data-testid="analysis-action">{step.action}</p>}
        {!done && step.template && step.template.length > 0 && <TemplateBlock parts={step.template} />}
        {!done && !step.template && step.example && (
          <div className={styles.example} data-testid="analysis-example">
            <span className={styles.exampleLabel}>Try writing:</span>
            <p className={styles.exampleText}>{step.example}</p>
          </div>
        )}
        {!done && (refine ? (
          <div className={styles.refinementFooter} data-testid="analysis-refinement-footer">
            <div className={styles.refinementControls}>
              <Button
                className={styles.clarification}
                data-testid="analysis-clarification"
                variant="secondary"
                size={size}
                icon={<Icon name="messages" />}
                aria-describedby={topicId}
                onClick={() => refine(step)}
              >
                {REFINEMENT_ACTION}
              </Button>
              {topicId && <span id={topicId} className={styles.clarificationTopic}>{step.refinementDescription}</span>}
            </div>
            {actions}
          </div>
        ) : actions)}
      </div>
    </li>
  );
}

export function StrengthRow({ item }: { item: Strength }) {
  return (
    <li className={styles.row} data-quiet="" data-testid="analysis-strength">
      <Icon name="success" size={16} className={styles.check} />
      <span className={styles.rowText}>
        <h3 className={styles.rowTitle}>{item.title}</h3>
        {item.evidence && <p className={styles.rowReason}>{item.evidence}</p>}
      </span>
    </li>
  );
}
