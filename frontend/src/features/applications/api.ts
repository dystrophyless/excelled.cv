import { api } from "@/lib/api";
import type { Interview, SentCv, Stage, StudentApplication, VacancyState } from "./model";

/* Typed calls for specs/012-applications/contracts/applications-api.md (student side) + the API -> view-model mapping. */

export type ApiApplication = {
  id: number;
  version: number;
  stage: Stage;
  applied_at: string;
  stage_changed_at: string;
  withdrawn_at: string | null;
  note: string | null;
  cv: { file_name: string; size_bytes: number };
  interview?: { at: string; location: string; note: string | null } | null;
  opportunity: { id: number; title: string; company: string; state: VacancyState };
};

/** Private to the account (research R10): scoped by it, so another account never reads this one's list. */
export const applicationsKey = (accountId: number | undefined) => ["me", accountId ?? null, "applications"] as const;

const toSentCv = (c: ApiApplication["cv"]): SentCv => ({ fileName: c.file_name, sizeBytes: c.size_bytes });
const toInterview = (i: NonNullable<ApiApplication["interview"]>): Interview => ({ at: i.at, location: i.location, note: i.note });

export const toApplication = (a: ApiApplication): StudentApplication => ({
  id: String(a.id),
  version: a.version,
  stage: a.stage,
  appliedAt: a.applied_at,
  stageChangedAt: a.stage_changed_at,
  withdrawnAt: a.withdrawn_at,
  note: a.note,
  cv: toSentCv(a.cv),
  interview: a.interview ? toInterview(a.interview) : null,
  opportunity: { id: String(a.opportunity.id), title: a.opportunity.title, company: a.opportunity.company, state: a.opportunity.state },
});

/** POST /api/student/opportunities/{id}/application: `cvId` is the CV the dialog showed (a different current one is a 409 `cv_changed`). */
export async function applyTo(opportunityId: string, input: { note: string; cvId: string }): Promise<StudentApplication> {
  const note = input.note.trim();
  const sent = await api<ApiApplication>(`/api/student/opportunities/${encodeURIComponent(opportunityId)}/application`, {
    method: "POST",
    json: { note: note || null, cv_id: input.cvId },
  });
  return toApplication(sent);
}

export async function listApplications(signal?: AbortSignal): Promise<StudentApplication[]> {
  const res = await api<{ items: ApiApplication[] }>("/api/student/applications", { signal });
  return res.items.map(toApplication);
}

/** POST …/withdraw with the version the row showed; 409 `application_changed` / `not_withdrawable`, 404 `application_not_found`. */
export async function withdrawApplication(id: string, version: number): Promise<StudentApplication> {
  return toApplication(await api<ApiApplication>(`/api/student/applications/${encodeURIComponent(id)}/withdraw`, { method: "POST", json: { version } }));
}

/** POST …/undo-withdraw with the version the withdrawal returned; 409 `undo_expired` / `application_changed` / `already_applied`. */
export async function undoWithdraw(id: string, version: number): Promise<StudentApplication> {
  return toApplication(await api<ApiApplication>(`/api/student/applications/${encodeURIComponent(id)}/undo-withdraw`, { method: "POST", json: { version } }));
}
