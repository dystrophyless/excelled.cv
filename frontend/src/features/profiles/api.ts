import { api, ApiError } from "@/lib/api";
import type { FieldGroup } from "@/lib/field-groups";
import { currenciesOrKnown, type CurrencyOption } from "@/lib/money";
import type { CompanyProfile, CompanyValues, Option, OwnStudentProfile, ProfileCatalog, StudentValues } from "./model";
import type { StudentExperience } from "./experience";
import type { FormSectionId } from "./sections";
import { toExperienceIn } from "./experience";
import { toSectionIn, toStudentIn } from "./model";

/* Typed calls for specs/003-profiles/contracts/profiles-api.md + pure API <-> view-model mapping. */

export type ApiContacts = {
  phone: string | null;
  whatsapp: string | null;
  telegram: string | null;
  linkedin_url: string | null;
  github_url: string | null;
  website_url: string | null;
};

export type ApiExperience = {
  role: string;
  organisation: string;
  kind: StudentExperience["kind"];
  /** "YYYY-MM" */
  start: string;
  /** "YYYY-MM"; null = present */
  end: string | null;
  description: string | null;
};

/** 016: the entries of the student's own profile carry their database id (candidate and applicant answers do not). */
export type ApiOwnProject = { id: number; title: string; description: string | null; url: string | null };
export type ApiOwnExperience = ApiExperience & { id: number };

export type ApiStudentProfile = {
  full_name: string;
  university: string;
  degree: string;
  major: string;
  study_year: number | null;
  graduated: boolean;
  gpa: string | null;
  looking_for_fields: string[];
  position_types: string[];
  city: string | null;
  about: string | null;
  contacts: ApiContacts;
  projects: ApiOwnProject[];
  languages: { language: string; level: string }[];
  /** 015: absent in an answer from an older server (research R3) */
  experiences?: ApiOwnExperience[];
  version: number;
  created_at: string;
  updated_at: string;
  /** 011; absent in older answers (visible, nothing to tell) */
  visible_to_employers?: boolean;
  visibility_changed_at?: string | null;
  visibility_notice?: boolean;
};

/** 011: the answer of both visibility routes (contracts/candidates-api.md): a partial object, merged into the cached profile. */
export type ApiVisibility = { visible_to_employers: boolean; visibility_changed_at: string | null; visibility_notice: boolean };

export type StudentProfileIn = ReturnType<typeof toStudentIn>;

export type ApiCompanyProfile = {
  name: string;
  industry: string;
  size: string;
  website: string | null;
  city: string | null;
  description: string | null;
  version: number;
  created_at: string;
  updated_at: string;
};

export type CompanyProfileIn = {
  name: string;
  industry: string;
  size: string;
  website: string | null;
  city: string | null;
  description: string | null;
};

type ApiOption = Option;
export type ApiProfileCatalog = {
  cities: ApiOption[];
  industries: ApiOption[];
  company_sizes: ApiOption[];
  degrees: (ApiOption & { max_year: number })[];
  fields: (ApiOption & { description: string; group?: FieldGroup })[];
  types: ApiOption[];
  language_levels: ApiOption[];
  formats?: ApiOption[];
  currencies?: CurrencyOption[];
};

/** One FastAPI 422 item (default validation shape). */
export type ValidationItem = { loc: (string | number)[]; msg: string; type: string };

export const studentProfileKey = (accountId: number | undefined) => ["me", accountId ?? null, "student-profile"] as const;
export const companyProfileKey = (accountId: number | undefined) => ["me", accountId ?? null, "company-profile"] as const;
/** Not 002's ["catalog"]: that key caches the vacancy-form shape of the same response. */
export const profileCatalogKey = ["profile-catalog"] as const;

export const toStudentProfile = (p: ApiStudentProfile): OwnStudentProfile => ({
  fullName: p.full_name,
  university: p.university,
  degree: p.degree,
  major: p.major,
  studyYear: p.study_year,
  graduated: p.graduated,
  gpa: p.gpa,
  lookingForFields: p.looking_for_fields,
  positionTypes: p.position_types,
  city: p.city,
  about: p.about,
  contacts: {
    phone: p.contacts.phone,
    whatsapp: p.contacts.whatsapp,
    telegram: p.contacts.telegram,
    linkedinUrl: p.contacts.linkedin_url,
    githubUrl: p.contacts.github_url,
    websiteUrl: p.contacts.website_url,
  },
  projects: p.projects.map((x) => ({ id: x.id, title: x.title, description: x.description, url: x.url })),
  languages: p.languages.map((x) => ({ language: x.language, level: x.level })),
  experiences: (p.experiences ?? []).map((x) => ({ id: x.id, role: x.role, organisation: x.organisation, kind: x.kind, start: x.start, end: x.end, description: x.description })),
  experiencesLoaded: p.experiences !== undefined,
  version: p.version,
  updatedAt: p.updated_at,
  visibleToEmployers: p.visible_to_employers ?? true,
  visibilityChangedAt: p.visibility_changed_at ?? null,
  visibilityNotice: p.visibility_notice ?? false,
});

export const toCompanyProfile = (p: ApiCompanyProfile): CompanyProfile => ({
  name: p.name,
  industry: p.industry,
  size: p.size,
  website: p.website,
  city: p.city,
  description: p.description,
  version: p.version,
  updatedAt: p.updated_at,
});

const orNull = (s: string) => s.trim() || null;

/** Form values → `CompanyProfileIn`. The API adds https:// to a bare website. */
export const toCompanyIn = (v: CompanyValues): CompanyProfileIn => ({
  name: v.name.trim(),
  industry: v.industry,
  size: v.size,
  website: orNull(v.website),
  city: v.city || null,
  description: orNull(v.description),
});

export const toProfileCatalog = (c: ApiProfileCatalog): ProfileCatalog => ({
  cities: c.cities,
  industries: c.industries,
  companySizes: c.company_sizes,
  degrees: c.degrees.map((d) => ({ value: d.value, label: d.label, maxYear: d.max_year })),
  fields: c.fields.map((f) => ({ value: f.value, label: f.label, description: f.description, group: f.group })),
  types: c.types,
  languageLevels: c.language_levels,
  formats: c.formats ?? [],
  currencies: currenciesOrKnown(c.currencies),
});

export const EMPTY_PROFILE_CATALOG: ProfileCatalog = {
  cities: [], industries: [], companySizes: [], degrees: [], fields: [], types: [], languageLevels: [],
};

const STUDENT = "/api/student/profile";
const COMPANY = "/api/company/profile";

export const profileCatalog = async (): Promise<ProfileCatalog> => toProfileCatalog(await api<ApiProfileCatalog>("/api/catalog"));

export const getStudent = async (signal?: AbortSignal): Promise<OwnStudentProfile> => toStudentProfile(await api<ApiStudentProfile>(STUDENT, { signal }));

export const createStudent = async (values: StudentValues): Promise<OwnStudentProfile> =>
  // the last onboarding step shows the visibility line above the submit (011 S5): the profile is created told
  toStudentProfile(await api<ApiStudentProfile>(STUDENT, { method: "POST", json: { ...toStudentIn(values), visibility_line_shown: true } }));

export const setVisibility = (visible: boolean): Promise<ApiVisibility> =>
  api<ApiVisibility>(`${STUDENT}/visibility`, { method: "PUT", json: { visible } });

/** "OK" in the notice: marks it seen, changes nothing else. */
export const markVisibilityNoticeSeen = (): Promise<ApiVisibility> => api<ApiVisibility>(`${STUDENT}/visibility/notice`, { method: "POST" });

/** The current profile a 409 `version_conflict` carries (`detail.profile`), in the SPA's shape. */
export const profileFromConflict = (error: unknown): OwnStudentProfile | undefined => {
  if (!(error instanceof ApiError) || error.code !== "version_conflict") return undefined;
  const current = error.detail?.profile as ApiStudentProfile | undefined;
  return current ? toStudentProfile(current) : undefined;
};

/**
 * 016: one section's PUT (contracts/profile-sections-api.md). The body holds the section's keys, `version` and `account_id` (the account
 * the form was opened for; a different signed-in account is a 409 `account_changed`).
 */
export const saveStudentSection = async (section: FormSectionId, values: StudentValues, version: number, accountId: number): Promise<OwnStudentProfile> =>
  toStudentProfile(await api<ApiStudentProfile>(`${STUDENT}/sections/${section}`, {
    method: "PUT",
    json: { ...toSectionIn(section, values), version, account_id: accountId },
  }));

/** The entries' calls (US2 pages): POST adds last, PUT changes in place, DELETE takes `version` and `account_id` in the query. */
export type EntryKind = "projects" | "experience";
const ENTRY_PATH: Record<EntryKind, string> = { projects: `${STUDENT}/projects`, experience: `${STUDENT}/experiences` };
type EntryBody = ReturnType<typeof toExperienceIn> | { title: string; description: string | null; url: string | null };

export const addStudentEntry = async (kind: EntryKind, body: EntryBody, version: number, accountId: number): Promise<OwnStudentProfile> =>
  toStudentProfile(await api<ApiStudentProfile>(ENTRY_PATH[kind], { method: "POST", json: { ...body, version, account_id: accountId } }));

export const changeStudentEntry = async (kind: EntryKind, id: number, body: EntryBody, version: number, accountId: number): Promise<OwnStudentProfile> =>
  toStudentProfile(await api<ApiStudentProfile>(`${ENTRY_PATH[kind]}/${id}`, { method: "PUT", json: { ...body, version, account_id: accountId } }));

export const removeStudentEntry = async (kind: EntryKind, id: number, version: number, accountId: number): Promise<OwnStudentProfile> =>
  toStudentProfile(await api<ApiStudentProfile>(`${ENTRY_PATH[kind]}/${id}?version=${version}&account_id=${accountId}`, { method: "DELETE" }));

export const getCompany = async (): Promise<CompanyProfile> => toCompanyProfile(await api<ApiCompanyProfile>(COMPANY));

export const createCompany = async (values: CompanyValues): Promise<CompanyProfile> =>
  toCompanyProfile(await api<ApiCompanyProfile>(COMPANY, { method: "POST", json: toCompanyIn(values) }));

export const updateCompany = async (values: CompanyValues, version: number): Promise<CompanyProfile> =>
  toCompanyProfile(await api<ApiCompanyProfile>(COMPANY, { method: "PUT", json: { ...toCompanyIn(values), version } }));
