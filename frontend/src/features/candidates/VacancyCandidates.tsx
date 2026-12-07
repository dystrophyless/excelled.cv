import { useProfileCatalog } from "@/features/profiles/hooks";
import { useCandidatesEntry } from "./hooks";
import { candidatePath, candidatesPath, vacancyEditPath } from "./routes";
import { CandidatesEntry } from "./views/CandidatesEntry";

/** S3 — the "Candidates" section of an open vacancy page (the `candidates` slot of VacancyPageView). Its failure never blocks the page. */
export function VacancyCandidates({ vacancyId }: { vacancyId: string }) {
  const entry = useCandidatesEntry(vacancyId, true);
  const catalog = useProfileCatalog();
  if (entry.state === "hidden") return null;
  const state = entry.state === "ready" || entry.state === "no-candidates" || entry.state === "not-enough-data"
    ? (catalog.isError ? "error" : catalog.isPending ? "loading" : entry.state)
    : entry.state;
  return (
    <CandidatesEntry
      state={state}
      items={entry.items}
      total={entry.total}
      onRetry={() => {
        if (catalog.isError) void catalog.refetch();
        if (entry.state === "error") entry.retry();
      }}
      catalog={{ degrees: catalog.data?.degrees ?? [], cities: catalog.data?.cities ?? [] }}
      routes={{ list: candidatesPath(vacancyId), edit: vacancyEditPath(vacancyId), candidate: (profileId) => candidatePath(vacancyId, profileId) }}
    />
  );
}
