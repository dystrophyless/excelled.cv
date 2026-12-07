import { Icon } from "@/components/icons";
import styles from "./domain.module.css";

/*
 * Matching vocabulary (design-system/ia.md § Matching):
 * score 0–100 → Strong ≥ 75 · Good 50–74 · Partial < 50, shown with affect's 3-bar signal.
 * Skills have no levels; vacancy skills are Required or Nice to have.
 */

export type MatchLevel = 1 | 2 | 3;

export function matchLevel(score: number): MatchLevel {
  return score >= 75 ? 3 : score >= 50 ? 2 : 1;
}

export const MATCH_LABEL: Record<MatchLevel, string> = { 3: "Strong match", 2: "Good match", 1: "Partial match" };

export type MatchScoreProps = {
  score: number;
  /** sm: inline in cards and footers · lg: big number on detail pages */
  size?: "sm" | "lg";
  /** Hide the "Strong match" words (e.g. in table cells) */
  compact?: boolean;
  className?: string;
};

/** The 3-bar signal alone (decorative): bars filled and coloured by level, 1 amber · 2 accent · 3 success. */
export function MatchBars({ score }: { score: number }) {
  const level = matchLevel(score);
  return (
    <span className={styles.bars} data-level={level} aria-hidden="true">
      {[1, 2, 3].map((n) => (
        <span key={n} data-on={n <= level || undefined} />
      ))}
    </span>
  );
}

export function MatchScore({ score, size = "sm", compact, className }: MatchScoreProps) {
  const level = matchLevel(score);
  return (
    <span
      className={[styles.score, className].filter(Boolean).join(" ")}
      data-level={level}
      data-size={size}
      data-testid="match-score"
      data-score={score}
    >
      <MatchBars score={score} />
      <span className={styles.pct}>{score}%</span>
      {compact ? <span className="sr-only">{MATCH_LABEL[level]}</span> : <span>{MATCH_LABEL[level]}</span>}
    </span>
  );
}

export type VacancySkill = { name: string; required: boolean };

export type SkillChipProps = {
  name: string;
  /** matched: the person has it · missing: they don't · neutral: just a skill (profile lists) */
  state?: "matched" | "missing" | "neutral";
  nice?: boolean;
};

export function SkillChip({ name, state = "neutral", nice }: SkillChipProps) {
  return (
    <span className={styles.skill} data-state={state} data-nice={nice || undefined}>
      {state === "matched" && <Icon name="check" size={12} />}
      {name}
      {state === "missing" && <span className="sr-only"> (missing)</span>}
    </span>
  );
}

/** Compact row of a vacancy's skills against the viewer's skills — for cards. Required first. Without `have` (guests) chips are neutral. */
export function SkillMatchRow({ skills, have, max = 6 }: { skills: VacancySkill[]; have?: string[]; max?: number }) {
  const owned = new Set((have ?? []).map((s) => s.toLowerCase()));
  const ordered = [...skills].sort((a, b) => Number(b.required) - Number(a.required));
  const shown = ordered.slice(0, max);
  if (!ordered.length) return null; // an empty labelled row is invalid ARIA (a role with no meaning)
  return (
    <div className={styles.skills} aria-label="Skills">
      {shown.map((s) => (
        <SkillChip key={s.name} name={s.name} state={!have ? "neutral" : owned.has(s.name.toLowerCase()) ? "matched" : "missing"} nice={!s.required} />
      ))}
      {ordered.length > max && <SkillChip name={`+${ordered.length - max}`} />}
    </div>
  );
}

/**
 * Full breakdown for a detail page: Required x of y · Nice to have x of y · the most useful missing skill.
 * "x of y" shows only when x > 0 (nothing matched = no count, so a bare number never reads as a score).
 * Without `have` (no profile skills to compare) it is the plain requirements list: neutral chips, no counts, no tip.
 */
export function SkillBreakdown({ skills, have, subject = "you" }: { skills: VacancySkill[]; have?: string[]; subject?: "you" | "candidate" }) {
  const owned = new Set((have ?? []).map((s) => s.toLowerCase()));
  const required = skills.filter((s) => s.required);
  const nice = skills.filter((s) => !s.required);
  const count = (list: VacancySkill[]) => list.filter((s) => owned.has(s.name.toLowerCase())).length;
  const firstMissing = have
    ? (required.find((s) => !owned.has(s.name.toLowerCase())) ?? nice.find((s) => !owned.has(s.name.toLowerCase())))
    : undefined;

  const group = (title: string, list: VacancySkill[]) =>
    list.length > 0 && (
      <div className={styles.group}>
        <div className={styles.groupHead}>
          <span>{title}</span>
          {have && count(list) > 0 && <span><strong>{count(list)}</strong> of {list.length}</span>}
        </div>
        <div className={styles.skills}>
          {list.map((s) => (
            <SkillChip key={s.name} name={s.name} state={!have ? "neutral" : owned.has(s.name.toLowerCase()) ? "matched" : "missing"} nice={!s.required} />
          ))}
        </div>
      </div>
    );

  return (
    <div className={styles.breakdown} data-testid="skill-breakdown">
      {group("Required", required)}
      {group("Nice to have", nice)}
      {firstMissing && subject === "you" && (
        <p className={styles.tip}>
          <Icon name="recommendation" size={16} />
          <span>Add <strong>{firstMissing.name}</strong> to your profile if you know it — it raises your match the most.</span>
        </p>
      )}
    </div>
  );
}

/** "+ Docker" — a suggested skill the person can add with one click. */
export function SkillSuggestion({ name, onAdd }: { name: string; onAdd: () => void }) {
  return (
    <button type="button" className={styles.suggest} onClick={onAdd} aria-label={`Add ${name}`}>
      <Icon name="add" size={12} />
      {name}
    </button>
  );
}

/* ── One signal: the percent (010) ───────────────────── */

/** "82% match": the one number, no level words. What it is based on is said next to it (card summary, details caption). */
export function MatchPercent({ percent, size = "sm", label = "match", className }: { percent: number; size?: "sm" | "lg"; /** "match" for the student, "candidate match" on the employer side (011) */ label?: string; className?: string }) {
  return (
    <span className={[styles.percent, className].filter(Boolean).join(" ")} data-size={size} data-testid="match-percent" data-score={percent}>
      <span className={styles.pct}>{percent}%</span> {label}
    </span>
  );
}

export type SkillSplitView = { have: string[]; lack: string[] };

/**
 * Required and Nice to have, each split in words into "On your profile" / "Not on your profile" with an "x of N" count (also 0 of N).
 * A group the opportunity does not have says so in one line instead of disappearing.
 */
export function MatchBreakdown({ required, nice, subject = "you" }: { required: SkillSplitView | null; nice: SkillSplitView | null; /** "candidate" = employer copy (011): "On the candidate's profile" */ subject?: "you" | "candidate" }) {
  const onProfile = subject === "candidate" ? "On the candidate's profile" : "On your profile";
  const notOnProfile = subject === "candidate" ? "Not on the candidate's profile" : "Not on your profile";
  const group = (title: string, split: SkillSplitView | null, none: string, isNice?: boolean) => {
    const total = split ? split.have.length + split.lack.length : 0;
    return (
      <div className={styles.group} data-testid={isNice ? "breakdown-nice" : "breakdown-required"}>
        <div className={styles.groupHead}>
          <span>{title}</span>
          {total > 0 && split && <span><strong>{split.have.length}</strong> of {total}</span>}
        </div>
        {total === 0 ? (
          <p className={styles.none}>{none}</p>
        ) : (
          split && (
            <div className={styles.splits}>
              {split.have.length > 0 && (
                <div className={styles.split}>
                  <span className={styles.splitLabel}>{onProfile}</span>
                  <div className={styles.skills}>{split.have.map((n) => <SkillChip key={n} name={n} state="matched" nice={isNice} />)}</div>
                </div>
              )}
              {split.lack.length > 0 && (
                <div className={styles.split}>
                  <span className={styles.splitLabel}>{notOnProfile}</span>
                  <div className={styles.skills}>{split.lack.map((n) => <SkillChip key={n} name={n} state="missing" nice={isNice} />)}</div>
                </div>
              )}
            </div>
          )
        )}
      </div>
    );
  };
  return (
    <div className={styles.breakdown} data-testid="match-breakdown">
      {group("Required", required, "No required skills listed")}
      {group("Nice to have", nice, "No nice-to-have skills listed", true)}
    </div>
  );
}
