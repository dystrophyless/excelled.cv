import { useParams, useSearchParams } from "react-router";
import { EMPTY_PROFILE_CATALOG } from "@/features/profiles/api";
import { useProfileCatalog } from "@/features/profiles/hooks";
import { useCandidate } from "./hooks";
import { backToListPath } from "./routes";
import { CandidateView } from "./views/CandidateView";

/** S2 — /company/vacancies/:id/candidates/:profileId. `loaded` (from the list's row link) travels back with "← Candidates". */
export function CandidatePage() {
  const { id = "", profileId = "" } = useParams();
  const [params] = useSearchParams();
  const loaded = Math.max(1, Number(params.get("loaded")) || 1);
  const c = useCandidate(id, profileId);
  const catalog = useProfileCatalog();

  const state = c.screen === "ready" && catalog.isError ? "error" : c.screen === "ready" && catalog.isPending ? "loading" : c.screen;
  return (
    <CandidateView
      state={state}
      candidate={c.candidate}
      catalog={catalog.data ?? EMPTY_PROFILE_CATALOG}
      onDownloadCv={c.download}
      downloading={c.downloading}
      onRetry={() => {
        if (catalog.isError) void catalog.refetch();
        if (c.screen === "error") c.retry();
      }}
      routes={{ list: backToListPath(id, profileId, loaded) }}
    />
  );
}
