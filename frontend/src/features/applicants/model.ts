import type { Interview, Stage } from "@/features/applications/model";
import type { CandidateMatch, CandidateProfile } from "@/features/candidates/model";
import type { VacancyStatus } from "@/features/company-vacancies/model";

/*
 * 012 — the employer's applicants of one vacancy. Shapes follow contracts/applications-api.md in the SPA's camelCase.
 * Stage wording differs by side: the employer reads "new" as "New", the student as "Applied".
 */

/** Page sizes of the stage list: the first page is short so Candidates stays in reach; "Show more" adds 20 at a time. */
export const FIRST_PAGE = 5;
export const NEXT_PAGE = 20;

export const STAGES: Stage[] = ["new", "shortlisted", "interview", "offer", "hired", "rejected", "withdrawn"];

export const STAGE_LABEL: Record<Stage, string> = {
  new: "New", shortlisted: "Shortlisted", interview: "Interview", offer: "Offer", hired: "Hired", rejected: "Not selected", withdrawn: "Withdrawn",
};

export type StageCounts = Record<Stage, number>;
export const totalOf = (c: StageCounts) => STAGES.reduce((n, s) => n + c[s], 0);

/** One row of the stage list (GET …/applicants?stage=). A withdrawn row carries no match and no studies. */
export type ApplicantItem = {
  id: string;
  version: number;
  stage: Stage;
  fullName: string;
  university: string;
  degree: string;
  major: string;
  studyYear: number | null;
  graduated: boolean;
  city: string | null;
  appliedAt: string;
  stageChangedAt: string;
  withdrawnAt: string | null;
  interview: Interview | null;
  /** null for a withdrawn applicant, or when the vacancy lists no skills */
  match: CandidateMatch | null;
};

export type SentCvCopy = { fileName: string; sizeBytes: number; copiedAt: string };

/** GET …/applicants/{id} → ApplicantOut: the 011 candidate fields plus the application. `cv` is the copy sent, never the profile's. */
export type ApplicantProfile = Omit<CandidateProfile, "cv" | "profileId" | "match"> & {
  id: string;
  /** null when the vacancy lists no skills (nothing to compare): the page renders without a percent */
  match: CandidateMatch | null;
  version: number;
  stage: Exclude<Stage, "withdrawn">;
  appliedAt: string;
  stageChangedAt: string;
  note: string | null;
  interview: Interview | null;
  cv: SentCvCopy;
};

/** The reduced shape of a withdrawn application: name and dates only, no contacts, CV or note. */
/** (the server sends no version for it) */
export type WithdrawnApplicant = { id: string; version?: number; stage: "withdrawn"; fullName: string; appliedAt: string; withdrawnAt: string };

export type Applicant = ApplicantProfile | WithdrawnApplicant;
export const isWithdrawn = (a: Applicant): a is WithdrawnApplicant => a.stage === "withdrawn";

export type ApplicantState = "loading" | "ready" | "not-available" | "error";

/** The one forward step offered as the primary action. Hired and Not selected end the line; corrections go through "⋯". */
export const NEXT_STEP: Partial<Record<Stage, { to: Stage; label: string }>> = {
  new: { to: "shortlisted", label: "Shortlist" },
  shortlisted: { to: "interview", label: "Invite to interview" },
  interview: { to: "offer", label: "Make offer" },
  offer: { to: "hired", label: "Mark as hired" },
};

/** Stages that email the student when the applicant is moved there (FR-015). The toast says so: it cannot be undone. */
export const EMAILS: Stage[] = ["interview", "offer", "hired", "rejected"];

/** What the interview dialog hands back; the page turns date + time into an ISO instant with the viewer's offset. */
export type InterviewInput = { date: string; time: string; location: string; note: string };

export const LOCATION_MAX = 300;

export function validateInterview(v: InterviewInput, today: string): Partial<Record<keyof InterviewInput, string>> {
  const errors: Partial<Record<keyof InterviewInput, string>> = {};
  if (!v.date) errors.date = "Choose a date";
  else if (v.date < today) errors.date = "Choose today or a later date";
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(v.time.trim())) errors.time = "Enter a time like 14:00";
  if (!v.location.trim()) errors.location = "Add a link or a place";
  else if (v.location.trim().length > LOCATION_MAX) errors.location = `Use up to ${LOCATION_MAX} characters`;
  return errors;
}

export const EMPTY_BY_VACANCY: Record<VacancyStatus, { title: string; description: string }> = {
  draft: { title: "No applicants yet", description: "Publish the vacancy and students can start applying." },
  open: { title: "No applicants yet", description: "When students apply, they appear here." },
  paused: { title: "No applicants yet", description: "New applications are paused. Resume the vacancy to receive them." },
  closed: { title: "No applicants yet", description: "Reopen the vacancy with a new deadline to receive applications." },
};

export const EMPTY_BY_STAGE: Record<Stage, { title: string; description: string }> = {
  new: { title: "No new applicants", description: "New applications show up here until you move them on." },
  shortlisted: { title: "No one shortlisted", description: "Shortlist applicants to keep the promising ones together." },
  interview: { title: "No interviews yet", description: "Invite an applicant to interview and they appear here with the date." },
  offer: { title: "No offers yet", description: "Applicants you make an offer to appear here." },
  hired: { title: "No one hired yet", description: "Applicants you mark as hired appear here." },
  rejected: { title: "No one marked Not selected", description: "Applicants you decide against appear here, and stay reachable." },
  withdrawn: { title: "No withdrawn applications", description: "Students who take back their application appear here." },
};

/** The viewer's own calendar date (YYYY-MM-DD): the interview is typed in the viewer's zone, so its earliest date is today there. */
export function localDate(now: Date = new Date()): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Date (YYYY-MM-DD) and time (H:MM, 24 h) typed in the viewer's zone → ISO date-time with that zone's offset ("2026-12-10T15:00:00+05:00"). */
export function interviewInstant(date: string, time: string): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.trim().split(":").map(Number);
  const local = new Date(y, mo - 1, d, h, mi);
  const two = (n: number) => String(n).padStart(2, "0");
  const offset = -local.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  return `${local.getFullYear()}-${two(local.getMonth() + 1)}-${two(local.getDate())}T${two(local.getHours())}:${two(local.getMinutes())}:00${sign}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
}
