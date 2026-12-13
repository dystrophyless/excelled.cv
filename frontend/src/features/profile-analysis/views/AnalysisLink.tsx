import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { Button, Tag, TextLink } from "@/components/ui";
import styles from "./analysis.module.css";

export type AnalysisLinkProps = {
  /** /app/profile/analysis, or /app/profile/analysis?start=1 while no analysis exists (the first one starts at once) */
  to: string;
  /** The stored analysis is out of date: the only status shown on My profile */
  changed?: boolean;
  onGoTo: (to: string) => void;
};

/** The entry's label. */
export const ENTRY_LABEL = "Profile analysis";

/**
 * S1 — the way to the analysis from My profile. Desktop: the one secondary button in the header (the general "Edit profile" button is gone, 016). Below 1024: a short owner-only
 * text link under the page title.
 */
export function AnalysisHeaderAction({ to, changed, onGoTo, children }: AnalysisLinkProps & { children?: ReactNode }) {
  return (
    <div className={styles.headerButtons}>
      <span className={styles.profileActions} data-testid="analysis-entry" data-changed={changed || undefined}>
        {changed && <Tag tone="warning">Profile changed</Tag>}
        <Button variant="secondary" size="sm" icon={<Icon name="analysis" />} onClick={() => onGoTo(to)}>{ENTRY_LABEL}</Button>
      </span>
      {children}
    </div>
  );
}

export function AnalysisMobileLink({ to, changed }: AnalysisLinkProps) {
  return (
    <span className={styles.profileLink} data-testid="analysis-entry" data-changed={changed || undefined}>
      <TextLink to={to} state={to.includes("start=1") ? { fromEntry: true } : undefined} className={styles.entryLink}>{ENTRY_LABEL}</TextLink>
      {changed && <Tag tone="warning">Profile changed</Tag>}
    </span>
  );
}
