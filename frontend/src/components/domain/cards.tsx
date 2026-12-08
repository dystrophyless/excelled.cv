import type { ReactNode } from "react";
import { Link } from "react-router";
import { Icon, type IconName } from "@/components/icons";
import { Avatar, Card, Tag, Tray, type TagTone } from "@/components/ui";
import { MatchPercent, MatchScore, SkillMatchRow, type VacancySkill } from "./match";
import styles from "./domain.module.css";

/* ── Application statuses (both sides) ───────────────────── */

export type ApplicationStatus = "applied" | "viewed" | "shortlisted" | "interview" | "offer" | "hired" | "rejected" | "withdrawn";

export const APPLICATION_STATUS: Record<ApplicationStatus, { label: string; tone: TagTone }> = {
  applied: { label: "Applied", tone: "neutral" },
  viewed: { label: "Viewed", tone: "accent" },
  shortlisted: { label: "Shortlisted", tone: "violet" },
  interview: { label: "Interview", tone: "warning" },
  offer: { label: "Offer", tone: "success" },
  hired: { label: "Hired", tone: "success" },
  rejected: { label: "Not selected", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

/**
 * The one way to show an application status. Rejections stay neutral ("Not selected") — never red.
 * `label` replaces the wording for the other side of the table: the employer reads the first stage ("applied") as "New".
 */
export function StatusTag({ status, label }: { status: ApplicationStatus; label?: string }) {
  const s = APPLICATION_STATUS[status];
  return <Tag tone={s.tone} data-testid="status-tag" data-status={status}>{label ?? s.label}</Tag>;
}

/* ── Facts ──────────────────────────────────────────────── */

export type Fact = { icon: IconName; label: ReactNode };

/** Vacancy / profile facts with icons. inline: meta line in cards · list: detail-page aside. */
export function FactList({ facts, layout = "inline", trailing }: { facts: Fact[]; layout?: "inline" | "list"; trailing?: ReactNode }) {
  return (
    <ul className={styles.facts} data-layout={layout}>
      {facts.map((f, i) => (
        <li key={i}>
          <Icon name={f.icon} size={layout === "list" ? 16 : 14} />
          {f.label}
        </li>
      ))}
      {trailing}
    </ul>
  );
}

/* ── Vacancy card ────────────────────────────────────────── */

/**
 * Tone of a type tag, one rule everywhere a type is shown: Internship accent · Research violet · Full-time / Part-time neutral.
 * Takes the catalog value (`research`) or its label (`Research`).
 */
export function vacancyTypeTone(type: string | null | undefined): TagTone {
  const key = (type ?? "").toLowerCase();
  return key === "internship" ? "accent" : key === "research" ? "violet" : "neutral";
}

export type VacancySummary = {
  id: string;
  title: string;
  company: string;
  type: "Internship" | "Full-time" | "Part-time" | "Research";
  location: string;
  format: "On-site" | "Hybrid" | "Remote";
  duration?: string;
  salary?: string;
  postedAgo: string;
  /** Backend · Frontend · Data · QA · Design … */
  field?: string;
  skills: VacancySkill[];
  /** Viewer's match; absent for guests */
  match?: number;
};

export type VacancyCardProps = {
  vacancy: VacancySummary;
  /** Skills of the viewer, to colour the chips; omit for guests */
  have?: string[];
  to: string;
  /** Router state the title link carries to the page it opens (e.g. the list's query, for Back) */
  linkState?: unknown;
  /** Right side of the tray footer: Save / Apply buttons */
  actions?: ReactNode;
  /** Apply-by line on the tray footer ("Apply by 15 Dec"); `soon` = calm emphasis for the last 7 days ("Closes in 3 days") */
  deadline?: { label: string; soon?: boolean };
  /** Under the skills: the match summary ("3 of 4 required skills on your profile") */
  insight?: ReactNode;
  /** Shown in the footer where the score would be, when there is none ("Not enough data to match") */
  matchNote?: string;
};

/**
 * The vacancy as a tray + card: identity and facts in the card, match + actions on the tray.
 * The title is the link; the whole card is clickable through it.
 */
export function VacancyCard({ vacancy: v, have, to, linkState, actions, deadline, insight, matchNote }: VacancyCardProps) {
  const deadlineEl = deadline && (
    <span className={styles.deadline} data-soon={deadline.soon || undefined} data-testid="vacancy-deadline">
      <Icon name={deadline.soon ? "interview" : "deadline"} size={14} />
      {deadline.label}
    </span>
  );
  return (
    <Tray
      className={styles.clickable}
      data-testid="vacancy-card"
      data-id={v.id}
      footer={
        (v.match !== undefined || matchNote || actions || deadline) && (
          <>
            {v.match !== undefined || matchNote || deadline ? (
              <div className={styles.footMeta}>
                {v.match !== undefined ? <MatchPercent percent={v.match} /> : matchNote && <span className={styles.matchNote} data-testid="match-note">{matchNote}</span>}
                {v.match !== undefined && deadlineEl && <span className={styles.footDot} aria-hidden="true">·</span>}
                {deadlineEl}
              </div>
            ) : (
              <span>{v.postedAgo}</span>
            )}
            {actions ? <div className={styles.footActions}>{actions}</div> : deadline ? <span>{v.postedAgo}</span> : null}
          </>
        )
      }
    >
      <div className={styles.vacancyHead}>
        <Avatar name={v.company} shape="square" />
        <div className={styles.vacancyMain}>
          <div className={styles.titleRow}>
            <h3 className={styles.title}>
              <Link to={to} state={linkState} className={styles.titleLink}>{v.title}</Link>
            </h3>
            <Tag tone={vacancyTypeTone(v.type)}>{v.type}</Tag>
          </div>
          <span className={styles.company}>{v.company}</span>
        </div>
      </div>
      <div className={styles.cardBody}>
        <FactList
          facts={[
            { icon: v.format === "Remote" ? "remote" : "location", label: v.format === "Remote" ? "Remote" : `${v.location} · ${v.format}` },
            ...(v.duration ? [{ icon: "duration" as const, label: v.duration }] : []),
            ...(v.salary ? [{ icon: "salary" as const, label: v.salary }] : []),
          ]}
        />
        <SkillMatchRow skills={v.skills} have={have} />
        {insight && <div className={styles.insight}>{insight}</div>}
      </div>
    </Tray>
  );
}

/* ── Candidate card (employer pipeline) ───────────────────── */

export type CandidateSummary = {
  id: string;
  name: string;
  university: string;
  year: string;
  match: number;
  skills: string[];
  appliedAgo: string;
  status: ApplicationStatus;
};

/**
 * Compact candidate card for pipeline columns (which are already gray trays — so this is a plain
 * white Card, never a Tray). Name is the link; match + "⋯" actions on the bottom row.
 */
export function CandidateCard({ candidate: c, to, actions }: { candidate: CandidateSummary; to: string; actions?: ReactNode }) {
  return (
    <Card padding="sm" className={`${styles.clickable} ${styles.candidate}`} data-testid="candidate-card">
      <div className={`${styles.vacancyHead} ${styles.candidateHead}`}>
        <Avatar name={c.name} size="sm" />
        <div className={styles.vacancyMain}>
          <h3 className={`${styles.title} ${styles.candidateName}`}>
            <Link to={to} className={styles.titleLink}>{c.name}</Link>
          </h3>
          <span className={styles.company}>{c.university} · {c.year}</span>
        </div>
      </div>
      <div className={styles.candidateFoot}>
        <MatchScore score={c.match} compact />
        {actions ?? <span className={styles.company}>{c.appliedAgo}</span>}
      </div>
    </Card>
  );
}
