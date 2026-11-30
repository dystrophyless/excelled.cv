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
 * Either may be absent; both absent = "Not enough information." Screen readers hear "Shown:" / "Missing:".
 */
export function ReadinessReadout({ analysis: a, fields }: { analysis: ProfileAnalysis; fields: Option[] }) {
  return (
    <ul className={styles.readList} aria-label="By field" data-testid="analysis-readout">
      {a.notes.map((n) => (
        <li key={n.field} className={styles.readRow} data-field={n.field}>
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
            {!n.shown && !n.missing && <span className={styles.readText} data-empty="">Not enough information.</span>}
          </span>
        </li>
      ))}
    </ul>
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

export function IncompletePanel({ count, hasSaved }: { count: number; hasSaved: boolean }) {
  const min = ANALYSIS_LIMITS.minSkills;
  return (
    <div className={styles.panelText} data-testid="analysis-incomplete">
      <p className={styles.panelTitle}>{count} of {min} saved skills. Add {Math.max(1, min - count)} you can demonstrate.</p>
      {hasSaved && <p className={styles.panelBody}>Your earlier analysis comes back then.</p>}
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
        {!done && <p className={styles.rowReason}>{step.reason}</p>}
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
        <p className={styles.rowReason}>{item.reason}</p>
      </span>
    </li>
  );
}
