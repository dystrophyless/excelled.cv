import { api, apiFile } from "@/lib/api";
import type { StudentExperience } from "@/features/profiles/experience";
import type { CandidateContacts, CandidateCv, CandidateItem, CandidateMatch, CandidateProfile, CandidatesVacancy, SkillSplit } from "./model";

/* Typed call for specs/011-candidate-matching/contracts/candidates-api.md (GET /api/company/vacancies/{id}/candidates) + the mapping to the view-model. */

export const PAGE_SIZE = 20;
export const ENTRY_SIZE = 3;

type ApiSplit = { have: string[]; lack: string[] };
/** 010's match object; 011 always sends `status: "scored"` and `reason: null`. */
export type ApiCandidateMatch = {
  status: string;
  percent: number | null;
  field_match: boolean | null;
  required: ApiSplit | null;
  nice: ApiSplit | null;
  reason: string | null;
};
export type ApiCandidateItem = {
  profile_id: number;
  full_name: string;
  degree: string;
  major: string;
  university: string;
  study_year: number | null;
  graduated: boolean;
  city: string | null;
  match: ApiCandidateMatch;
};
export type ApiCandidates = {
  state: "candidates" | "no_candidates" | "not_enough_data" | "not_open";
  vacancy: { id: number; title: string; status: CandidatesVacancy["status"]; closed_by: CandidatesVacancy["closedBy"] };
  total: number | null;
  items: ApiCandidateItem[];
  next_cursor: string | null;
};

/** One page in the SPA's shape. */
export type CandidatesPage = {
  state: ApiCandidates["state"];
  vacancy: CandidatesVacancy;
  total: number | null;
  items: CandidateItem[];
  nextCursor: string | null;
};

/** 010 sends an empty group as `{have: [], lack: []}`; here an empty group means "the vacancy lists none" (null). */
const split = (s: ApiSplit | null): SkillSplit | null => (s && (s.have.length > 0 || s.lack.length > 0) ? { have: s.have, lack: s.lack } : null);

export const toCandidateMatch = (m: ApiCandidateMatch): CandidateMatch => ({
  percent: m.percent ?? 0,
  fieldMatch: m.field_match === true,
  required: split(m.required),
  nice: split(m.nice),
});

export const toCandidateItem = (c: ApiCandidateItem): CandidateItem => ({
  profileId: String(c.profile_id),
  fullName: c.full_name,
  degree: c.degree,
  major: c.major,
  university: c.university,
  studyYear: c.study_year,
  graduated: c.graduated,
  city: c.city,
  match: toCandidateMatch(c.match),
});

export const toCandidatesPage = (p: ApiCandidates): CandidatesPage => ({
  state: p.state,
  vacancy: { id: String(p.vacancy.id), title: p.vacancy.title, status: p.vacancy.status, closedBy: p.vacancy.closed_by },
  total: p.total,
  // a vacancy that is not open carries no candidate data, whatever the answer holds
  items: p.state === "not_open" ? [] : p.items.map(toCandidateItem),
  nextCursor: p.state === "not_open" ? null : p.next_cursor,
});

/**
 * Private to the account and the vacancy (research R10): `["candidates", accountId, vacancyId, kind, …]`. The same prefix is
 * shared by the list, the vacancy-page entry and (S2) the opened candidate, so one call drops them all.
 */
export const candidatesBase = (accountId: number | undefined, vacancyId: string) => ["candidates", accountId ?? null, vacancyId] as const;
export const candidatesListKey = (accountId: number | undefined, vacancyId: string) => [...candidatesBase(accountId, vacancyId), "list"] as const;
export const candidatesEntryKey = (accountId: number | undefined, vacancyId: string) => [...candidatesBase(accountId, vacancyId), "entry"] as const;

export async function getCandidates(vacancyId: string, { cursor, limit }: { cursor?: string; limit: number }, signal?: AbortSignal): Promise<CandidatesPage> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  return toCandidatesPage(await api<ApiCandidates>(`/api/company/vacancies/${encodeURIComponent(vacancyId)}/candidates?${params}`, { signal }));
}

/* ── S2: one candidate (GET …/candidates/{profile_id}) and the CV (GET …/cv) ── */

export type ApiCandidate = {
  profile_id: number;
  vacancy: { id: number; title: string };
  match: ApiCandidateMatch;
  full_name: string; university: string; degree: string; major: string; study_year: number | null; graduated: boolean;
  gpa: string | null; city: string | null; about: string | null;
  looking_for_fields: string[]; position_types: string[];
  projects: { title: string; description: string | null; url: string | null }[];
  experiences: StudentExperience[];
  languages: { language: string; level: string }[];
  skills: { name: string }[];
  email: string;
  contacts: { phone: string | null; whatsapp: string | null; telegram: string | null; linkedin_url: string | null; github_url: string | null; website_url: string | null };
  cv: { file_name: string; size_bytes: number; uploaded_at: string } | null;
};

export const candidateKey = (accountId: number | undefined, vacancyId: string, profileId: string) => [...candidatesBase(accountId, vacancyId), "profile", profileId] as const;

export function toCandidateProfile(c: ApiCandidate): CandidateProfile {
  const contacts: CandidateContacts = {
    phone: c.contacts.phone, whatsapp: c.contacts.whatsapp, telegram: c.contacts.telegram,
    linkedinUrl: c.contacts.linkedin_url, githubUrl: c.contacts.github_url, websiteUrl: c.contacts.website_url,
  };
  const cv: CandidateCv | null = c.cv ? { fileName: c.cv.file_name, sizeBytes: c.cv.size_bytes, uploadedAt: c.cv.uploaded_at } : null;
  return {
    profileId: String(c.profile_id), fullName: c.full_name, university: c.university, degree: c.degree, major: c.major,
    studyYear: c.study_year, graduated: c.graduated, gpa: c.gpa, city: c.city, about: c.about,
    lookingForFields: c.looking_for_fields, positionTypes: c.position_types, projects: c.projects, experiences: c.experiences, languages: c.languages,
    skills: c.skills.map((s) => s.name), email: c.email, contacts, cv, match: toCandidateMatch(c.match),
    vacancy: { id: String(c.vacancy.id), title: c.vacancy.title },
  };
}

const candidateApiPath = (vacancyId: string, profileId: string) => `/api/company/vacancies/${encodeURIComponent(vacancyId)}/candidates/${encodeURIComponent(profileId)}`;

export async function getCandidate(vacancyId: string, profileId: string, signal?: AbortSignal): Promise<CandidateProfile> {
  return toCandidateProfile(await api<ApiCandidate>(candidateApiPath(vacancyId, profileId), { signal }));
}

/** The PDF and the name the server stored it under (Content-Disposition). */
export const downloadCandidateCv = (vacancyId: string, profileId: string, signal?: AbortSignal) =>
  apiFile(`${candidateApiPath(vacancyId, profileId)}/cv`, { signal });
