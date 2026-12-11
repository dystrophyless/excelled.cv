import { api, apiFile } from "@/lib/api";
import type { Stage } from "@/features/applications/model";
import { toCandidateMatch, type ApiCandidateMatch } from "@/features/candidates/api";
import type { StudentExperience } from "@/features/profiles/experience";
import type { CandidateContacts } from "@/features/candidates/model";
import type { Applicant, ApplicantItem, ApplicantProfile, StageCounts } from "./model";

/* Typed calls for specs/012-applications/contracts/applications-api.md (employer side) + the API -> view-model mapping. */

type ApiInterview = { at: string; location: string; note: string | null };

export type ApiApplicantRow =
  | {
      id: number; version: number; stage: Exclude<Stage, "withdrawn">; full_name: string; university: string; degree: string; major: string;
      study_year: number | null; graduated: boolean; city: string | null; applied_at: string; stage_changed_at: string;
      interview_at: string | null; match: ApiCandidateMatch | null;
    }
  | { id: number; stage: "withdrawn"; full_name: string; applied_at: string; withdrawn_at: string };

export type ApiApplicantsPage = { items: ApiApplicantRow[]; next_cursor: string | null };
export type ApiSummary = { counts: StageCounts; total: number };

export type ApiApplicant = {
  id: number; version: number; stage: Exclude<Stage, "withdrawn">; full_name: string; university: string; degree: string; major: string;
  study_year: number | null; graduated: boolean; city: string | null; applied_at: string; stage_changed_at: string; match: ApiCandidateMatch | null;
  profile_id: number; vacancy: { id: number; title: string }; gpa: string | null; about: string | null;
  looking_for_fields: string[]; position_types: string[];
  projects: { title: string; description: string | null; url: string | null }[];
  experiences: StudentExperience[];
  languages: { language: string; level: string }[];
  skills: { name: string }[]; email: string;
  contacts: { phone: string | null; whatsapp: string | null; telegram: string | null; linkedin_url: string | null; github_url: string | null; website_url: string | null };
  note: string | null; interview: ApiInterview | null;
  cv: { file_name: string; size_bytes: number; copied_at: string };
};
export type ApiApplicantAny = ApiApplicant | { id: number; stage: "withdrawn"; full_name: string; applied_at: string; withdrawn_at: string };

/** A page of the stage list is private to the account and the vacancy: `["applicants", accountId, vacancyId, kind, …]`. */
export const applicantsBase = (accountId: number | undefined, vacancyId: string) => ["applicants", accountId ?? null, vacancyId] as const;
export const summaryKey = (accountId: number | undefined, vacancyId: string) => [...applicantsBase(accountId, vacancyId), "summary"] as const;
export const listKey = (accountId: number | undefined, vacancyId: string, stage: Stage) => [...applicantsBase(accountId, vacancyId), "list", stage] as const;
export const applicantKey = (accountId: number | undefined, vacancyId: string, id: string) => [...applicantsBase(accountId, vacancyId), "detail", id] as const;

const toInterview = (i: ApiInterview) => ({ at: i.at, location: i.location, note: i.note });

export function toItem(r: ApiApplicantRow): ApplicantItem {
  if (r.stage === "withdrawn") {
    return {
      id: String(r.id), version: 0, stage: "withdrawn", fullName: r.full_name, university: "", degree: "", major: "", studyYear: null, graduated: false, city: null,
      appliedAt: r.applied_at, stageChangedAt: r.withdrawn_at, withdrawnAt: r.withdrawn_at, interview: null, match: null,
    };
  }
  return {
    id: String(r.id), version: r.version, stage: r.stage, fullName: r.full_name, university: r.university, degree: r.degree, major: r.major,
    studyYear: r.study_year, graduated: r.graduated, city: r.city, appliedAt: r.applied_at, stageChangedAt: r.stage_changed_at, withdrawnAt: null,
    // the list sends the date only: the row shows it as its date line
    interview: r.interview_at ? { at: r.interview_at, location: "", note: null } : null,
    match: r.match && r.match.percent !== null ? toCandidateMatch(r.match) : null,
  };
}

export function toApplicant(a: ApiApplicantAny): Applicant {
  if (a.stage === "withdrawn") return { id: String(a.id), stage: "withdrawn", fullName: a.full_name, appliedAt: a.applied_at, withdrawnAt: a.withdrawn_at };
  const contacts: CandidateContacts = {
    phone: a.contacts.phone, whatsapp: a.contacts.whatsapp, telegram: a.contacts.telegram,
    linkedinUrl: a.contacts.linkedin_url, githubUrl: a.contacts.github_url, websiteUrl: a.contacts.website_url,
  };
  const out: ApplicantProfile = {
    id: String(a.id), version: a.version, stage: a.stage, fullName: a.full_name, university: a.university, degree: a.degree, major: a.major,
    studyYear: a.study_year, graduated: a.graduated, gpa: a.gpa, city: a.city, about: a.about, lookingForFields: a.looking_for_fields,
    positionTypes: a.position_types, projects: a.projects, experiences: a.experiences, languages: a.languages, skills: a.skills.map((s) => s.name), email: a.email, contacts,
    match: a.match && a.match.percent !== null ? toCandidateMatch(a.match) : null,
    vacancy: { id: String(a.vacancy.id), title: a.vacancy.title },
    appliedAt: a.applied_at, stageChangedAt: a.stage_changed_at, note: a.note, interview: a.interview ? toInterview(a.interview) : null,
    cv: { fileName: a.cv.file_name, sizeBytes: a.cv.size_bytes, copiedAt: a.cv.copied_at },
  };
  return out;
}

const root = (vacancyId: string) => `/api/company/vacancies/${encodeURIComponent(vacancyId)}/applicants`;

export const getSummary = (vacancyId: string, signal?: AbortSignal) => api<ApiSummary>(`${root(vacancyId)}/summary`, { signal });

export async function getApplicants(
  vacancyId: string, { stage, cursor, limit }: { stage: Stage; cursor?: string; limit: number }, signal?: AbortSignal,
): Promise<{ items: ApplicantItem[]; nextCursor: string | null }> {
  const params = new URLSearchParams({ stage, limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  const page = await api<ApiApplicantsPage>(`${root(vacancyId)}?${params}`, { signal });
  return { items: page.items.map(toItem), nextCursor: page.next_cursor };
}

export async function getApplicant(vacancyId: string, id: string, signal?: AbortSignal): Promise<Applicant> {
  return toApplicant(await api<ApiApplicantAny>(`${root(vacancyId)}/${encodeURIComponent(id)}`, { signal }));
}

/** The CV copy that was sent, and the name the server stored it under. */
export const downloadApplicantCv = (vacancyId: string, id: string, signal?: AbortSignal) =>
  apiFile(`${root(vacancyId)}/${encodeURIComponent(id)}/cv`, { signal });

export type StageChange = { version: number; stage: Stage; interview?: { at: string; location: string; note: string } };

/** PUT …/stage. `interview.at` is an ISO instant with an explicit offset. Returns the new ApplicantOut (or the reduced one). */
export async function putStage(vacancyId: string, id: string, change: StageChange): Promise<Applicant> {
  const { interview, ...rest } = change;
  const json = interview ? { ...rest, interview: { at: interview.at, location: interview.location, note: interview.note || null } } : rest;
  return toApplicant(await api<ApiApplicantAny>(`${root(vacancyId)}/${encodeURIComponent(id)}/stage`, { method: "PUT", json }));
}
