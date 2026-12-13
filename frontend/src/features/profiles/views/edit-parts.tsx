import { Link } from "react-router";
import { Icon, type IconName } from "@/components/icons";
import { Alert, Button, Card, Modal, Skeleton } from "@/components/ui";
import type { ProfileFormAlert } from "../model";
import styles from "./edit-sections.module.css";
import profile from "./profiles.module.css";

/*
 * Parts of the 016 section editors (S1 menu, S3 / S5 lists, S2 / S4 / S6 forms). Composed from kit parts only:
 * a tile = Card interactive + the My profile entry shape (icon tile, title, one muted line).
 */

export type BackTo = { label: string; to: string };

/* ── Tiles ───────────────────────────────────────────────── */

type TileProps = {
  to: string;
  icon: IconName;
  title: string;
  value: string;
  /** "None added": quieter than a real value */
  quiet?: boolean;
  /** an entry of a list: the title is one line (the form shows it whole) */
  entry?: boolean;
  /** the muted line is one line too (projects); work experience keeps two so the period survives a long organisation */
  oneLine?: boolean;
  testId: string;
  dataId: string;
};

/** One link to a section or an entry: the whole card opens it. */
export function Tile({ to, icon, title, value, quiet, entry, oneLine, testId, dataId }: TileProps) {
  return (
    <li className={styles.tile}>
      <Card interactive padding="none" data-testid={testId} data-id={dataId}>
        <Link to={to} className={styles.tileLink}>
          <span className={profile.iconTile} aria-hidden="true"><Icon name={icon} size={20} /></span>
          <span className={styles.tileText}>
            <span className={styles.tileTitle} data-clamp={entry || undefined}>{title}</span>
            {value && <span className={styles.tileValue} data-one-line={oneLine || undefined} data-quiet={quiet || undefined}>{value}</span>}
          </span>
          <Icon name="chevronRight" size={16} className={styles.chevron} />
        </Link>
      </Card>
    </li>
  );
}

export function TileSkeleton() {
  return (
    <li className={styles.tile}>
      <Card padding="none">
        <div className={styles.tileLink}>
          <Skeleton width={40} height={40} radius="var(--radius-control)" />
          <span className={styles.tileText}>
            <Skeleton width="45%" height={14} />
            <Skeleton width="70%" height={12} />
          </span>
        </div>
      </Card>
    </li>
  );
}

/* ── Form: Cancel and Save directly after the fields ─────── */

export function FormActions({ cancelLabel = "Cancel", saveLabel = "Save", saving, onCancel }: {
  cancelLabel?: string;
  saveLabel?: string;
  saving?: boolean;
  onCancel: () => void;
}) {
  return (
    <div className={styles.actions} data-testid="form-actions">
      <Button variant="secondary" disabled={saving} onClick={onCancel} data-testid="form-cancel">{cancelLabel}</Button>
      <Button type="submit" loading={saving} data-testid="form-save">{saveLabel}</Button>
    </div>
  );
}

/** Skeleton of a form card: n fields. */
export function FieldsSkeleton({ fields }: { fields: number }) {
  return (
    <div className={styles.formStack}>
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className={styles.fieldSkeleton}>
          <Skeleton width={96} height={14} />
          <Skeleton height={40} />
        </div>
      ))}
    </div>
  );
}

/* ── Messages shown right above Cancel and Save ──────────── */

export type EntryAlert = ProfileFormAlert | "gone" | "limit";

/** What happened to the save the student just pressed. `noun` = "section" | "project" | "entry" (only used for the entry cases). */
export function SaveAlert({ alert, onLoadLatest, conflictText, goneTitle, goneText, limitTitle }: {
  alert?: EntryAlert;
  /** Without it the conflict has no "Load latest version" button (a new entry has nothing to load) */
  onLoadLatest?: () => void;
  conflictText?: string;
  goneTitle?: string;
  goneText?: string;
  limitTitle?: string;
}) {
  if (!alert) return null;
  if (alert === "save-error") {
    return (
      <Alert tone="error" title="Couldn't save" data-testid="save-error">
        Check your connection and try again. Nothing you typed is lost.
      </Alert>
    );
  }
  if (alert === "conflict") {
    return (
      <Alert tone="warning" title="Your profile was changed elsewhere" data-testid="conflict-alert">
        <span className={styles.alertBody}>
          {conflictText ?? "Nothing was saved. Save again to keep what you typed, or load the latest version."}
          {onLoadLatest && (
            <span>
              <Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={onLoadLatest}>Load latest version</Button>
            </span>
          )}
        </span>
      </Alert>
    );
  }
  if (alert === "gone") {
    return <Alert tone="warning" title={goneTitle} data-testid="gone-alert">{goneText}</Alert>;
  }
  return (
    <Alert tone="warning" title={limitTitle} data-testid="limit-alert">
      Remove one to save this one. What you typed stays here until you leave.
    </Alert>
  );
}

/* ── Remove an entry: confirmed, then gone at once ───────── */

export function RemoveDialog({ open, title, description, confirmLabel, removing, onKeep, onConfirm }: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  removing?: boolean;
  onKeep: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onKeep}
      title={title}
      description={description}
      busy={removing}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={removing} onClick={onKeep} data-autofocus data-testid="keep-entry">Keep it</Button>
          <Button variant="destructive" size="sm" loading={removing} onClick={onConfirm} data-testid="confirm-remove">{confirmLabel}</Button>
        </>
      }
      data-testid="remove-dialog"
    />
  );
}
