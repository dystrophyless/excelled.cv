import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { toast } from "@/components/ui";
import { privateToast } from "@/lib/private-toasts";
import { STAGES, EMAILS, STAGE_LABEL, interviewInstant, isWithdrawn, localDate, type InterviewInput } from "./model";
import type { Stage } from "@/features/applications/model";
import { EMPTY_PROFILE_CATALOG } from "@/features/profiles/api";
import { useProfileCatalog } from "@/features/profiles/hooks";
import { useApplicant, type StageOutcome } from "./hooks";
import { backToApplicantsPath, vacancyPath } from "./routes";
import { ApplicantView, type ApplicantViewProps } from "./views/ApplicantView";

/*
 * S6 — /company/vacancies/:id/applicants/:applicationId. A stage change is one PUT with the version the page shows. A 409 turns the
 * page stale: controls disabled until Reload has read the current detail again. A 404 or a reduced Withdrawn answer replaces the page.
 * The toasts say the student will get an email (it is queued with the change and sent after the response).
 */

export function ApplicantPage() {
  const { id = "", applicationId = "" } = useParams();
  const [params] = useSearchParams();
  const a = useApplicant(id, applicationId);
  const catalog = useProfileCatalog();
  const [stale, setStale] = useState(false);
  const [interviewError, setInterviewError] = useState<ApplicantViewProps["interviewError"]>();
  const stageParam = STAGES.find((s) => s === params.get("stage")) ?? "new";
  const data = a.gone ? undefined : a.data;

  const state: ApplicantViewProps["state"] =
    a.gone ? "not-available"
      : a.query.isError ? "error"
        : data && catalog.isError ? "error"
          : data && !catalog.isPending ? "ready"
            : "loading";

  const after = (outcome: StageOutcome, to: Stage, sentVersion: number, mode?: "invite" | "edit"): boolean => {
    if (outcome.kind === "dropped") return true;
    if (outcome.kind === "stale") {
      setStale(true);
      return true;
    }
    if (outcome.kind === "gone") return true;
    if (outcome.kind === "refused") {
      setInterviewError({ field: outcome.field, message: outcome.message });
      if (mode) return false;
      toast.error("Couldn't change the stage", { description: outcome.message });
      return true;
    }
    // the same version back means the server found nothing to change (no write, no email): no toast, the dialog just closes
    if (outcome.applicant.version === sentVersion) return true;
    const name = outcome.applicant.fullName;
    // the toast names the candidate: the session reset takes it down
    privateToast(() =>
      mode
        ? toast.success(mode === "invite" ? "Interview scheduled" : "Interview updated", { description: `${name} will get the details by email.` })
        : toast.success(`Moved to ${STAGE_LABEL[to]}`, { description: EMAILS.includes(to) ? `${name} will get an email.` : undefined }),
    4000);
    return true;
  };

  const onMove: ApplicantViewProps["onMove"] = (to) => {
    if (!data || isWithdrawn(data) || a.moving) return;
    const sent = data.version;
    void a.move({ version: sent, stage: to }).then((o) => after(o, to, sent));
  };

  const onSaveInterview = async (input: InterviewInput, mode: "invite" | "edit") => {
    if (!data || isWithdrawn(data) || a.moving) return false;
    setInterviewError(undefined);
    const sent = data.version;
    const outcome = await a.move({
      version: sent,
      stage: "interview",
      interview: { at: interviewInstant(input.date, input.time), location: input.location, note: input.note },
    });
    return after(outcome, "interview", sent, mode);
  };

  const reload = async () => {
    // the current detail is read before it is shown: the page stays stale until the answer is here
    const result = await a.refetch();
    if (result.isSuccess) setStale(false);
  };

  return (
    <ApplicantView
      state={state}
      applicant={data}
      catalog={catalog.data ?? EMPTY_PROFILE_CATALOG}
      vacancy={{ id, title: data && !isWithdrawn(data) ? data.vacancy.title : "" }}
      stale={stale}
      onReload={() => void reload()}
      moving={a.moving}
      downloading={a.downloading}
      onMove={onMove}
      onSaveInterview={onSaveInterview}
      interviewBusy={a.moving === "interview"}
      interviewError={interviewError}
      onInterviewReset={() => setInterviewError(undefined)}
      today={localDate()}
      onDownloadCv={() => data && !isWithdrawn(data) && void a.download(data.cv.fileName)}
      onRetry={() => {
        if (catalog.isError) void catalog.refetch();
        if (a.query.isError) void a.refetch();
      }}
      routes={{ vacancy: data ? backToApplicantsPath(id, applicationId, stageParam) : vacancyPath(id) }}
    />
  );
}
