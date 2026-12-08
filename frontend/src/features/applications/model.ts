import type { ApplicationStatus } from "@/components/domain";

/*
 * 012 — applications. View-models in the SPA's camelCase; shapes follow contracts/applications-api.md.
 * Shared by both sides: the student's Applications page (this folder) and the employer's applicants (features/applicants).
 * Pure helpers only: no fetching, no URL. Times arrive as ISO strings with an offset and are shown in the viewer's time zone.
 */

/** The stage the server stores. The student reads "new" as "Applied"; the employer reads it as "New". */
export type Stage = "new" | "shortlisted" | "interview" | "offer" | "hired" | "rejected" | "withdrawn";

/** What the vacancy accepts right now (the application keeps its own stage whatever this says, FR-008). */
export type VacancyState = "accepting" | "paused" | "closed";

export type Interview = {
  /** ISO date-time with an offset */
  at: string;
  /** a link or a place, up to 300 characters */
  location: string;
  note: string | null;
};

export type SentCv = { fileName: string; sizeBytes: number };

/** GET /api/student/applications → items[] (ApplicationOut) */
export type StudentApplication = {
  id: string;
  version: number;
  stage: Stage;
  appliedAt: string;
  stageChangedAt: string;
  withdrawnAt: string | null;
  note: string | null;
  cv: SentCv;
  /** present only while stage = interview */
  interview: Interview | null;
  opportunity: { id: string; title: string; company: string; state: VacancyState };
};

export const NOTE_MAX = 500;

/** Student wording of a stage → the one StatusTag key. */
export const studentStatus = (stage: Stage): ApplicationStatus => (stage === "new" ? "applied" : stage);

/** Stages a student may still withdraw from (hired / not selected / withdrawn are final for them). */
export const WITHDRAWABLE: Stage[] = ["new", "shortlisted", "interview", "offer"];

export type Group = "active" | "interview" | "offer" | "closed";
export const GROUPS: { value: Group; label: string; stages: Stage[]; empty: { title: string; description: string } }[] = [
  { value: "active", label: "Active", stages: ["new", "shortlisted", "interview"], empty: { title: "Nothing in progress", description: "Applications you sent and are waiting on show here." } },
  { value: "interview", label: "Interviews", stages: ["interview"], empty: { title: "No interviews yet", description: "When an employer invites you, the date, time and link show up here." } },
  { value: "offer", label: "Offers", stages: ["offer", "hired"], empty: { title: "No offers yet", description: "Offers and hires show up here." } },
  { value: "closed", label: "Closed", stages: ["rejected", "withdrawn"], empty: { title: "Nothing closed", description: "Applications that ended, or that you withdrew, show up here." } },
];

export const VACANCY_STATE_TEXT: Record<Exclude<VacancyState, "accepting">, string> = {
  paused: "Not accepting applications right now",
  closed: "This vacancy is closed",
};

/* ── Dates (viewer's local time, no libraries) ───────────── */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const two = (n: number) => String(n).padStart(2, "0");

/** "2026-12-08T09:12:00Z" → "8 Dec" */
export function dayOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** → "Thu, 10 Dec · 15:00" (24 h) */
export function whenOf(iso: string): string {
  const d = new Date(iso);
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} · ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export const isUrl = (text: string) => /^https?:\/\//i.test(text.trim());

export const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
