/*
 * 007-cv-skills: types, limits, the client-side checks of the skill names and the exact copy of the Skills page.
 * Shapes follow specs/007-cv-skills/contracts/skills-api.md (camelCase here). The server checks again (FR-016).
 */

export const SKILL_LIMITS = { maxSkills: 100, maxLength: 40, maxPages: 10, dailyAnalyses: 5 } as const;

/** How the last analysis ended (`analysis.last.outcome` of the API). */
export type SkillsOutcome = "found" | "nothing_found" | "protected" | "unreadable" | "too_long" | "cv_changed" | "unavailable" | "failed";

export type SkillsCv = { id: string; fileName: string; sizeBytes: number; uploadedAt: string };

export type SkillsAnalysis = {
  /** false: no key is configured, analysis cannot start (503 analysis_unavailable) */
  available: boolean;
  /**
   * An analysis is running (API: `running`). `startedAt` drives the elapsed time, also after a reload; `sentAt` is null while
   * the file is still being checked and set once it is with the AI service.
   */
  running: { startedAt: string; sentAt: string | null } | null;
  /** How the last analysis of the current CV ended; null when there is none to show */
  last: { outcome: SkillsOutcome; finishedAt: string } | null;
  /** Analyses left in the 24 h window (of 5) */
  remaining: number;
  /** When one is available again; set when `remaining` is 0, ISO */
  resetsAt: string | null;
};

export type SkillsLoadState = "loading" | "error" | "ready" | "session-ended";

/** Why a typed skill was not added (422 skills_invalid `reason`; `empty` is a server code the form never sends). */
export type SkillReason = "empty" | "too_long" | "duplicate" | "too_many";
export type SkillAddError = { reason: SkillReason; name: string };

/** What went wrong with a request, shown beside the control that caused it. */
export type SkillsError = "save-failed" | "dismiss-failed";

/** The state changed in another tab (409 skills_changed); explains why the last action was not applied. */
export type SkillsNotice = "changed";

/** The server's `normalize` (research R8): control / format / surrogate characters removed, then NFC, whitespace collapsed, trimmed. */
const collapse = (s: string) => s.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, "").normalize("NFC").replace(/\s+/g, " ").trim();
/** Length in code points, as the server counts it (not UTF-16 units). */
export const skillLength = (s: string) => [...s].length;
const key = (s: string) => collapse(s).toLowerCase();

/** The client's copy of the server's rule: names are trimmed and inner whitespace is collapsed first. */
export const cleanSkill = collapse;
export const sameSkill = (a: string, b: string) => key(a) === key(b);
export const hasSkill = (list: readonly string[], name: string) => list.some((s) => sameSkill(s, name));

/** Checks one name against the list it would join; null when it may be added. */
export function checkSkill(raw: string, list: readonly string[], limits = SKILL_LIMITS): SkillAddError | null {
  const name = collapse(raw);
  if (!name) return { reason: "empty", name };
  if (skillLength(name) > limits.maxLength) return { reason: "too_long", name };
  if (hasSkill(list, name)) return { reason: "duplicate", name: list.find((x) => sameSkill(x, name)) ?? name };
  if (list.length >= limits.maxSkills) return { reason: "too_many", name };
  return null;
}

/** Exact copy of every refusal (ui-spec §2 copy table). */
export function skillAddErrorText(e: SkillAddError, limits = SKILL_LIMITS): string {
  switch (e.reason) {
    case "empty": return "Enter a skill name.";
    case "too_long": return `Use ${limits.maxLength} characters or fewer. This name has ${skillLength(e.name)}.`;
    case "duplicate": return `${e.name} is already in your list.`;
    case "too_many": return `A profile holds up to ${limits.maxSkills} skills. Remove one to add another.`;
  }
}

/** The one-line notice beside "Find skills" (FR-002). Always visible, never collapsed. */
export const FIND_NOTICE = "Your CV will be sent to an external AI service to find your skills. By selecting Find skills, you agree.";

/** Outcome alerts: tone, title, body, and the next step (a link to the CV block on the profile when it helps). */
export type OutcomeCopy = { tone: "info" | "warning" | "error"; title: string; body: string };

export function outcomeCopy(outcome: Exclude<SkillsOutcome, "found">, limits = SKILL_LIMITS): OutcomeCopy {
  switch (outcome) {
    case "nothing_found":
      return { tone: "info", title: "No skills found in your CV", body: "That isn't an error: some CVs name few skills. You can add yours yourself." };
    case "protected":
      return { tone: "warning", title: "Your CV is password-protected", body: "It can't be read. Remove the password and upload the file again." };
    case "unreadable":
      return { tone: "warning", title: "Couldn't read your CV", body: "The file has no readable text, or it is damaged. Upload a different PDF." };
    case "too_long":
      return { tone: "warning", title: `Your CV has more than ${limits.maxPages} pages`, body: "Upload a shorter version." };
    case "cv_changed":
      return { tone: "warning", title: "Your CV changed while it was being read", body: "The result was discarded. Select Find skills to read the current CV." };
    case "unavailable":
      return { tone: "error", title: "Couldn't reach the AI service", body: "Nothing was changed. Try again later, or add skills yourself." };
    case "failed":
      return { tone: "error", title: "Couldn't find skills", body: "Something went wrong and nothing was changed. Select Find skills to try again." };
  }
}

export const NOT_AVAILABLE_COPY = { title: "Finding skills isn't available right now", body: "You can still add skills yourself." };

export const SKILLS_NOTICE_TEXT: Record<SkillsNotice, { title: string; body: string }> = {
  changed: {
    title: "Your skills were changed in another tab",
    body: "You are now seeing the current list. Your edits weren't saved, so nothing was overwritten.",
  },
};

/** "26 Nov, 09:40" for the daily limit (24 h clock, content.md → Dates). */
export function formatWhen(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Almaty" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Almaty" });
  return `${day}, ${time}`;
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
