import { forwardRef } from "react";
import { Icon } from "@/components/icons";
import { Button, ThinkingLoader } from "@/components/ui";
import type { Option } from "@/features/profiles/model";
import { useCompact } from "@/features/skills/views/parts";
import { useElapsed } from "@/features/skills/views/waiting";
import {
  ANALYSIS_LIMITS, SECTION_TARGET, runPhase, stepAnchor,
  type AnalysisRun, type ProfileAnalysis, type ShownStep, type Strength,
} from "../model";
import styles from "./analysis.module.css";

/* Pieces of S2. Presentational: data and callbacks come in as props. */

export const labelOf = (fields: Option[], value: string) => fields.find((f) => f.value === value)?.label ?? value;

export function joinAnd(items: string[]) {
  if (items.length <= 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Per field: what the profile already shows (success check) and what is missing (neutral minus), each on its own line.
 * Either may be absent. Both absent (the model gave no note): a fixed line, never a claim about the profile, and Edit projects:
 * one under the line for a single blank field; with 2 or more blank fields each row keeps the short line and one shared
 * action follows the list (round 13). Screen readers hear "Shown:" / "Missing:".
 */
export function ReadinessReadout({ analysis: a, fields, onEditProjects }: {
  analysis: ProfileAnalysis; fields: Option[]; onEditProjects: (source: string) => void;
}) {
  const size = useCompact() ? "md" : "sm";
  const blank = a.notes.filter((n) => !n.shown && !n.missing);
  const grouped = blank.length >= 2;
  const action = (source: string, label: string) => (
    <Button variant="secondary" size={size} icon={<Icon name="edit" />} className={styles.readAction} aria-label={label} onClick={() => onEditProjects(source)}>Edit projects</Button>
  );
  return (
    <>
      <ul className={styles.readList} aria-label="By field" data-testid="analysis-readout">
        {a.notes.map((n) => (
          <li key={n.field} id={`note-${n.field}`} tabIndex={-1} className={styles.readRow} data-field={n.field}>
            <span className={styles.readField}>{labelOf(fields, n.field)}</span>
            <span className={styles.readParts}>
              {n.shown && (
                <span className={styles.readPart} data-kind="shown">
                  <Icon name="success" size={14} className={styles.partIcon} />
                  <span><span className="sr-only">Shown: </span>{n.shown}</span>
                </span>
              )}
              {n.missing && (
                <span className={styles.readPart} data-kind="missing">
                  <Icon name="gap" size={14} className={styles.partIcon} />
                  <span><span className="sr-only">Missing: </span>{n.missing}</span>
                </span>
              )}
              {!n.shown && !n.missing && (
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
export function IncompletePanel({ count, projectsCount, hasSaved, onAddSkills, onAddProject, compact }: {
  count: number; projectsCount: number; hasSaved: boolean; onAddSkills: () => void; onAddProject: () => void; compact: boolean;
}) {
  const min = ANALYSIS_LIMITS.minSkills;
  const minProjects = ANALYSIS_LIMITS.minProjects;
  const skillsDone = count >= min;
  const projectDone = projectsCount >= minProjects;
  const rows = [
    {
      key: "skills", done: skillsDone, label: `At least ${min} saved skills`,
      status: skillsDone ? `${count} saved` : `${count} of ${min} saved`,
      button: "Add skills", icon: "add" as const, onClick: onAddSkills,
    },
    {
      key: "project", done: projectDone, label: `At least ${minProjects} project`,
      status: projectDone ? `${projectsCount} added` : "No projects added",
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
              <Button variant={r.key === firstOpen ? "primary" : "secondary"} size={size} icon={<Icon name={r.icon} />} onClick={r.onClick} className={styles.reqButton}>{r.button}</Button>
            )}
          </li>
        ))}
      </ul>
      {hasSaved && <p className={styles.panelBody}>{later}</p>}
    </div>
  );
}

export function RunningPanel({ running, serverNow }: { running: NonNullable<AnalysisRun["running"]>; serverNow: string }) {
  const seconds = useElapsed(running.startedAt, serverNow);
  return (
    <div className={styles.running} data-testid="analysis-running" data-phase={runPhase(running)}>
      <ThinkingLoader phases={["Preparing your profile", "AI is writing your feedback"]} phase={running.sentAt ? 1 : 0} />
      {seconds >= 15 && <p className={styles.panelBody}>Taking longer than usual. You can leave this page.</p>}
    </div>
  );
}

/* ── The send footer: one per page (Analyze, Update analysis, Try again) ───── */

export const SendFoot = forwardRef<HTMLButtonElement, {
  button: string; onClick: () => void; loading?: boolean; compact: boolean;
}>(function SendFoot({ button, onClick, loading, compact }, ref) {
  return (
    <div className={styles.foot} data-testid="analysis-send">
      <span className={styles.footActions}>
        <Button ref={ref} size={compact ? "md" : "sm"} loading={loading} onClick={onClick} data-send="">{button}</Button>
      </span>
    </div>
  );
});

/* ── Steps ─────────────────────────────────────────────────────────────── */

export type StepRowProps = {
  step: ShownStep;
  onEdit: (step: ShownStep) => void;
  onReview: (step: ShownStep) => void;
  onHide: (step: ShownStep) => void;
};

export function StepRow({ step, onEdit, onReview, onHide, level = 4 }: StepRowProps & { level?: 3 | 4 }) {
  const H = level === 3 ? "h3" : "h4";
  const size = useCompact() ? "md" : "sm";
  const target = step.section ? SECTION_TARGET[step.section] : null;
  const done = step.state !== "open";
  const title = step.state === "added" ? `${step.skill} added to Skills` : step.state === "edited" && target ? target.done : step.title;
  return (
    <li className={styles.row} id={stepAnchor(step)} tabIndex={-1} data-testid="analysis-step" data-kind={step.kind} data-state={step.state}>
      <span className={styles.iconTile} data-tone={done ? "success" : undefined} aria-hidden="true">
        <Icon name={done ? "check" : step.kind === "skill" ? "skill" : (target?.icon ?? "edit")} size={20} />
      </span>
      <span className={styles.rowText}>
        <H className={styles.rowTitle}>{title}</H>
        {!done && step.evidence && (
          <blockquote className={styles.quote} data-testid="analysis-evidence">
            <span className="sr-only">From your profile: </span>“{step.evidence}”
          </blockquote>
        )}
        {!done && <p className={styles.rowReason}>{step.issue ? `${step.issue} ${step.reason}` : step.reason}</p>}
        {!done && step.action && <p className={styles.rowDo} data-testid="analysis-action">{step.action}</p>}
        {!done && step.example && (
          <div className={styles.example} data-testid="analysis-example">
            <span className={styles.exampleLabel}>Try writing:</span>
            <p className={styles.exampleText}>{step.example}</p>
          </div>
        )}
        {!done && (
          <span className={styles.rowActions}>
            {step.kind === "skill" ? (
              <Button variant="secondary" size={size} icon={<Icon name="skill" />} onClick={() => onReview(step)}>Review {step.skill} in Skills</Button>
            ) : target ? (
              <Button variant="secondary" size={size} icon={<Icon name="edit" />} onClick={() => onEdit(step)}>{target.action}</Button>
            ) : null}
            <Button variant="ghost" size={size} aria-label={`Hide suggestion: ${step.title}`} onClick={() => onHide(step)}>Hide</Button>
          </span>
        )}
      </span>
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
