import { api } from "@/lib/api";
import type { Salary } from "@/lib/money";
import { kzDate } from "@/features/company-vacancies/api";
import type { Stage, VacancyState } from "@/features/applications/model";
import {
  toSearchParams, type OpportunityCompanyDetail, type OpportunityDetail, type OpportunityItem, type OpportunityMatch, type OpportunityPage, type OpportunityQuery,
} from "./model";

/* Typed calls for specs/004-student-opportunities/contracts/opportunities-api.md + pure API -> view-model mapping. */

export type ApiSkillSplit = { have: string[]; lack: string[] };

/** The match object of specs/010-opportunity-matching/contracts/matching-api.md (shared by the catalogue, details and Matches). */
export type ApiMatch = {
  status: "scored" | "not_enough_data" | "no_skills";
  percent: number | null;
  field_match: boolean | null;
  required: ApiSkillSplit | null;
  nice: ApiSkillSplit | null;
  reason: string | null;
};

export type ApiOpportunity = {
  id: number;
  title: string;
  type: string;
  field: string;
  city: string;
  format: string;
  duration: string | null;
  salary: Salary | null;
  apply_by: string;
  published_at: string;
  required_skills: string[];
  nice_skills: string[];
  company: { name: string };
  /** Sent by the server to students; absent in older answers */
  match?: ApiMatch;
  /** 012: the caller's live application (specs/012-applications/contracts/applications-api.md) */
  application?: { id: number; stage: Stage; applied_at: string } | null;
};

export type ApiOpportunityDetail = Omit<ApiOpportunity, "company"> & {
  description: string;
  company: OpportunityCompanyDetail;
  state?: VacancyState;
};
export type ApiOpportunityPage = { items: ApiOpportunity[]; total: number; page: number; page_size: number };

const PATH = "/api/student/opportunities";

/** The query's own address is its cache key: two equal searches share one entry. */
export const opportunitiesKey = (query: OpportunityQuery) => ["opportunities", toSearchParams(query).toString()] as const;
export const opportunityKey = (id: string) => ["opportunity", id] as const;

/**
 * Every match (percent, On / Not on your profile, "Why it fits") is computed from the student's profile and skills: after
 * either is saved the cached lists and details are old. Called by every save that raises the server's profile / skills version.
 */
export function dropOpportunities(queryClient: { invalidateQueries: (f: { queryKey: readonly unknown[] }) => unknown }) {
  void queryClient.invalidateQueries({ queryKey: ["opportunities"] });
  void queryClient.invalidateQueries({ queryKey: ["opportunity"] });
}

export const toOpportunityMatch = (m: ApiMatch): OpportunityMatch => ({
  status: m.status,
  percent: m.percent,
  fieldMatch: m.field_match,
  required: m.required,
  nice: m.nice,
  reason: m.reason,
});

function common(o: Omit<ApiOpportunity, "company">): Omit<OpportunityItem, "company"> {
  return {
    id: String(o.id),
    title: o.title,
    type: o.type,
    field: o.field,
    city: o.city,
    format: o.format,
    duration: o.duration,
    salary: o.salary,
    applyBy: o.apply_by,
    publishedOn: kzDate(o.published_at),
    requiredSkills: o.required_skills,
    niceSkills: o.nice_skills,
    ...(o.match ? { match: toOpportunityMatch(o.match) } : {}),
    ...(o.application !== undefined ? { application: o.application && { id: String(o.application.id), stage: o.application.stage, appliedAt: o.application.applied_at } } : {}),
  };
}

/** One API opportunity as the list shows it (also the base of a Matches row). */
export const toOpportunityItem = (o: ApiOpportunity): OpportunityItem => ({ ...common(o), company: { name: o.company.name } });

export async function listOpportunities(query: OpportunityQuery, signal?: AbortSignal): Promise<OpportunityPage> {
  const params = toSearchParams(query).toString();
  const page = await api<ApiOpportunityPage>(params ? `${PATH}?${params}` : PATH, { signal });
  return {
    items: page.items.map((o) => ({ ...common(o), company: { name: o.company.name } })),
    total: page.total,
    page: page.page,
    pageSize: page.page_size,
  };
}

export async function getOpportunity(id: string, signal?: AbortSignal): Promise<OpportunityDetail> {
  const o = await api<ApiOpportunityDetail>(`${PATH}/${id}`, { signal });
  return { ...common(o), description: o.description, company: o.company, ...(o.state ? { state: o.state } : {}) };
}
