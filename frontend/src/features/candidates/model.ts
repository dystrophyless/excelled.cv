import { degreeShort, ordinal, type Option, type StudentProfile } from "@/features/profiles/model";
import type { StudentExperience } from "@/features/profiles/experience";

/*
 * 011 — recommended candidates (employer side). Shapes follow contracts/candidates-api.md, in the SPA's camelCase.
 * A candidate exists only relative to one open vacancy: the match is that vacancy's match (010's formula, same number the
 * student sees). The employer-side copy is "candidate match", never the student's "your match".
 */

export type SkillSplit = { have: string[]; lack: string[] };

export type CandidateMatch = {
  /** 25..100 */
  percent: number;
  /** the vacancy's field is one the student looks for */
  fieldMatch: boolean;
  /** null = the vacancy lists no required skills */
  required: SkillSplit | null;
  nice: SkillSplit | null;
};

/** One row of the ranked list (GET /api/company/vacancies/{id}/candidates → items[]) */
export type CandidateItem = {
  profileId: string;
  fullName: string;
  degree: string;
  major: string;
  university: string;
  studyYear: number | null;
  graduated: boolean;
  /** catalog value or null */
  city: string | null;
  match: CandidateMatch;
};

export type CandidatesVacancy = {
  id: string;
  title: string;
  status: "draft" | "open" | "paused" | "closed";
  closedBy: "employer" | "deadline" | null;
};

/** The list's states (contract `state` plus the two the client adds: loading and error) */
export type CandidatesState = "loading" | "ready" | "no-candidates" | "not-enough-data" | "not-open" | "error";

export type CandidateContacts = {
  phone: string | null;
  whatsapp: string | null;
  telegram: string | null;
  linkedinUrl: string | null;
  githubUrl: string | null;
  websiteUrl: string | null;
};

export type CandidateCv = { fileName: string; sizeBytes: number; uploadedAt: string };

/** GET …/candidates/{profile_id} → CandidateOut (explicit fields only, no analysis, suggestions or AI text) */
export type CandidateProfile = {
  profileId: string;
  fullName: string;
  university: string;
  degree: string;
  major: string;
  studyYear: number | null;
  graduated: boolean;
  gpa: string | null;
  city: string | null;
  about: string | null;
  lookingForFields: string[];
  positionTypes: string[];
  projects: { title: string; description: string | null; url: string | null }[];
  /** 015: canonical order, present first; empty = the section is not drawn */
  experiences: StudentExperience[];
  languages: { language: string; level: string }[];
  /** saved skills, in the student's order */
  skills: string[];
  email: string;
  contacts: CandidateContacts;
  cv: CandidateCv | null;
  match: CandidateMatch;
  vacancy: { id: string; title: string };
};

export type CandidateState = "loading" | "ready" | "not-available" | "error";

/** Row summary: "3 of 4 required skills", or for a vacancy without Required skills "No required skills listed · 1 of 2 nice to have". */
export function skillsSummary(m: CandidateMatch): string {
  if (m.required) {
    const total = m.required.have.length + m.required.lack.length;
    return `${m.required.have.length} of ${total} required skills`;
  }
  const n = m.nice;
  const total = n ? n.have.length + n.lack.length : 0;
  return `No required skills listed · ${n?.have.length ?? 0} of ${total} nice to have`;
}

/** "Information Systems · Bachelor's, 3rd year" — the same line the student's own profile shows */
export function studyLine(c: Pick<CandidateItem, "major" | "degree" | "studyYear" | "graduated">, degrees: Option[]): string {
  return `${c.major} · ${degreeShort(c.degree, degrees)}, ${c.graduated || !c.studyYear ? "graduated" : `${ordinal(c.studyYear)} year`}`;
}

/** Percent grading, as in the Matches index: the top carries the weight, the tail recedes. */
export const tier = (percent: number) => (percent >= 75 ? "high" : percent >= 50 ? "mid" : "low");

/** The candidate as the student's own profile shape, so the shared profile blocks (education, projects, contacts…) render as-is. */
export function asStudentProfile(c: CandidateProfile): StudentProfile {
  return {
    fullName: c.fullName, university: c.university, degree: c.degree, major: c.major, studyYear: c.studyYear, graduated: c.graduated,
    gpa: c.gpa, lookingForFields: c.lookingForFields, positionTypes: c.positionTypes, city: c.city, about: c.about,
    contacts: c.contacts, projects: c.projects, experiences: c.experiences, languages: c.languages, version: 0, updatedAt: "",
  };
}

export const fileSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
