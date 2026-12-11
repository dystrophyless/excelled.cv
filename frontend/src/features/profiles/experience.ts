/*
 * 015 Work experience: types, labels, ordering, period text and the client-side validation that mirrors the API
 * (contracts/profile-api.md). Pure functions, no React. The form keeps month and year as two strings each ("06", "2026");
 * the wire shape is "YYYY-MM".
 */

export type ExperienceKind = "job" | "internship" | "part_time" | "volunteering" | "freelance";

export const EXPERIENCE_KINDS: { value: ExperienceKind; label: string }[] = [
  { value: "job", label: "Job" },
  { value: "internship", label: "Internship" },
  { value: "part_time", label: "Part-time job" },
  { value: "volunteering", label: "Volunteering" },
  { value: "freelance", label: "Freelance" },
];
export const experienceKindLabel = (kind: string) => EXPERIENCE_KINDS.find((k) => k.value === kind)?.label ?? "";

/** GET / PUT shape (ExperienceOut): months as "YYYY-MM", `end: null` = present. Always in canonical order from the server. */
export type StudentExperience = {
  role: string;
  organisation: string;
  kind: ExperienceKind;
  start: string;
  end: string | null;
  description: string | null;
};

/** One entry of the edit form. `id` is a client-only React key (never sent). */
export type ExperienceValues = {
  id: string;
  role: string;
  organisation: string;
  /** "" = not chosen */
  kind: ExperienceKind | "";
  /** "01" … "12", "" = not chosen */
  startMonth: string;
  /** "2026", "" = not chosen */
  startYear: string;
  endMonth: string;
  endYear: string;
  /** "I currently work here": the end is "present" and its fields are ignored */
  current: boolean;
  description: string;
};
export type ExperiencePart = "role" | "organisation" | "kind" | "start" | "end" | "description";

export const EXPERIENCE_LIMITS = { role: 80, organisation: 120, description: 1500 } as const;
export const MAX_EXPERIENCES = 10;

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const MONTH_OPTIONS = MONTH_LONG.map((label, i) => ({ value: String(i + 1).padStart(2, "0"), label }));

/** The browser's current month, "YYYY-MM" (the SPA offers nothing later; the API allows one more day-zone of slack). */
export const currentMonth = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

/** This year back 15 years, newest first: the year list of the pickers. */
export const yearOptions = (now = new Date()) =>
  Array.from({ length: 16 }, (_, i) => String(now.getFullYear() - i)).map((y) => ({ value: y, label: y }));

/** "2026-06" → "Jun 2026" */
export const formatMonth = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTH_SHORT[m - 1]} ${y}`;
};

/** "Jun 2026 – Aug 2026" · "Sep 2025 – present" · one month: "Jun 2026" */
export function formatPeriod(start: string, end: string | null): string {
  if (end === null) return `${formatMonth(start)} – present`;
  return end === start ? formatMonth(start) : `${formatMonth(start)} – ${formatMonth(end)}`;
}

/** The one order everywhere (FR-003): present first, then end date newest first, then start date newest first; ties keep their order. */
export function sortExperiences<T extends { start: string; end: string | null }>(list: T[]): T[] {
  return list
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const ap = a.e.end === null, bp = b.e.end === null;
      if (ap !== bp) return ap ? -1 : 1;
      if (!ap && a.e.end !== b.e.end) return a.e.end! < b.e.end! ? 1 : -1;
      if (a.e.start !== b.e.start) return a.e.start < b.e.start ? 1 : -1;
      return a.i - b.i;
    })
    .map((x) => x.e);
}

/* ── form ↔ wire ─────────────────────────────────────────── */

const ym = (year: string, month: string) => (year && month ? `${year}-${month}` : "");
const split = (v: string | null) => (v ? v.split("-") : ["", ""]);

export function toExperienceValues(e: StudentExperience, id: string): ExperienceValues {
  const [sy, sm] = split(e.start);
  const [ey, em] = split(e.end);
  return {
    id, role: e.role, organisation: e.organisation, kind: e.kind, startMonth: sm, startYear: sy, endMonth: em, endYear: ey,
    current: e.end === null, description: e.description ?? "",
  };
}

/** Form values → `ExperienceIn`. Only called on validated values. */
export const toExperienceIn = (v: ExperienceValues) => ({
  role: v.role.trim(),
  organisation: v.organisation.trim(),
  kind: v.kind,
  start: ym(v.startYear, v.startMonth),
  end: v.current ? null : ym(v.endYear, v.endMonth),
  description: v.description.trim() || null,
});

/* ── validation ──────────────────────────────────────────── */

type Errors = Partial<Record<ExperiencePart, string>>;

/** Client-side mirror of FR-001 / FR-002; keys in form order, so the first one is the first control to focus. */
export function validateExperience(v: ExperienceValues, now = currentMonth()): Errors {
  const e: Errors = {};
  const role = v.role.trim();
  if (!role) e.role = "Enter your role";
  else if (role.length < 2) e.role = "Enter at least 2 characters";
  else if (role.length > EXPERIENCE_LIMITS.role) e.role = `Use ${EXPERIENCE_LIMITS.role} characters or fewer`;

  const org = v.organisation.trim();
  if (!org) e.organisation = "Enter the organisation";
  else if (org.length < 2) e.organisation = "Enter at least 2 characters";
  else if (org.length > EXPERIENCE_LIMITS.organisation) e.organisation = `Use ${EXPERIENCE_LIMITS.organisation} characters or fewer`;

  if (!v.kind) e.kind = "Choose a kind";

  const start = ym(v.startYear, v.startMonth);
  if (!start) e.start = "Choose a start month and year";
  else if (start > now) e.start = "Choose a month that isn't in the future";

  if (!v.current) {
    const end = ym(v.endYear, v.endMonth);
    if (!end) e.end = "Choose an end month and year";
    else if (end > now) e.end = "Choose a month that isn't in the future";
    else if (start && end < start) e.end = "The end is before the start. Choose a later month";
  }

  if (v.description.trim().length > EXPERIENCE_LIMITS.description) e.description = `Use ${EXPERIENCE_LIMITS.description} characters or fewer`;
  return e;
}

/** 422 `loc` tail → form part: ["experiences", 1, "end"] */
export const EXPERIENCE_PARTS: readonly ExperiencePart[] = ["role", "organisation", "kind", "start", "end", "description"];
