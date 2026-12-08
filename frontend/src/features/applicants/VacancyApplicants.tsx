import { useSearchParams } from "react-router";
import { STAGES } from "./model";
import type { Stage } from "@/features/applications/model";
import type { VacancyStatus } from "@/features/company-vacancies/model";
import { useProfileCatalog } from "@/features/profiles/hooks";
import { useApplicantsSection } from "./hooks";
import { applicantPath } from "./routes";
import { ApplicantsSection } from "./views/ApplicantsSection";

/** S5 — the "Applicants" section of /company/vacancies/:id (the `applicants` slot of VacancyPageView). The stage lives in `?stage=`. */
export function VacancyApplicants({ vacancyId, status }: { vacancyId: string; status: VacancyStatus }) {
  const [params, setParams] = useSearchParams();
  const stage: Stage = STAGES.find((s) => s === params.get("stage")) ?? "new";
  const section = useApplicantsSection(vacancyId, stage);
  const catalog = useProfileCatalog();
  const state = section.state === "ready" ? (catalog.isError ? "error" : catalog.isPending ? "loading" : "ready") : section.state;
  return (
    <ApplicantsSection
      state={state}
      vacancyStatus={status}
      counts={section.counts}
      stage={stage}
      onStageChange={(s) =>
        setParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("from");
          if (s === "new") next.delete("stage");
          else next.set("stage", s);
          return next;
        }, { replace: true })
      }
      items={section.items}
      hasMore={section.hasMore}
      loadingMore={section.loadingMore}
      moreError={section.moreError}
      onShowMore={section.showMore}
      onRetry={() => {
        if (catalog.isError) void catalog.refetch();
        section.retry();
      }}
      restoreId={params.get("from")}
      catalog={{ degrees: catalog.data?.degrees ?? [], cities: catalog.data?.cities ?? [] }}
      applicantHref={(id) => applicantPath(vacancyId, id, stage)}
    />
  );
}
