import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useParams, useSearchParams } from "react-router";
import { focusHeading } from "@/features/company-vacancies/focus";
import { useVacancy } from "@/features/company-vacancies/hooks";
import { useProfileCatalog } from "@/features/profiles/hooks";
import { useCandidatesList } from "./hooks";
import { candidatePath, vacancyEditPath, vacancyPath } from "./routes";
import { CandidatesView } from "./views/CandidatesView";

/** S1 — /company/vacancies/:id/candidates. `loaded` = pages held, `from` = the row the employer came back from (both in the address). */
export function CandidatesPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const loaded = Math.max(1, Number(params.get("loaded")) || 1);
  const location = useLocation();
  // this history entry's own record (the row opened from it) wins over the address: Back lands on the row opened last
  const [from] = useState(() => (location.state as { restoreFrom?: string } | null)?.restoreFrom ?? params.get("from"));
  const list = useCandidatesList(id, loaded);
  const vacancy = useVacancy(id);
  const catalog = useProfileCatalog();

  // the address follows the pages held, so Back from a candidate restores them
  const { pageCount } = list;
  useEffect(() => {
    if (pageCount === 0 || list.state !== "ready" || pageCount === loaded) return;
    const next = new URLSearchParams(params);
    if (pageCount > 1) next.set("loaded", String(pageCount));
    else next.delete("loaded");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, list.state]);

  // After the revalidation, once: the row the employer came back from if it is still there, else the heading. A later Show more
  // never moves focus again.
  const consumed = useRef(false);
  useEffect(() => {
    if (consumed.current || !from || !list.settled || list.state === "loading") return;
    consumed.current = true;
    const row = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="candidate-row"]')).find((r) => r.dataset.id === from);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center" });
    } else focusHeading();
  }, [from, list.settled, list.state]);

  // The row opened is remembered in this history entry, so the browser's Back (an address without `from`) restores it too.
  useEffect(() => {
    const remember = (e: MouseEvent) => {
      const id = (e.target as Element | null)?.closest?.('[data-testid="candidate-row"]')?.getAttribute("data-id");
      if (!id) return;
      const state = window.history.state ?? {};
      window.history.replaceState({ ...state, usr: { ...(state.usr ?? {}), restoreFrom: id } }, "");
    };
    document.addEventListener("click", remember, true);
    return () => document.removeEventListener("click", remember, true);
  }, []);

  if (list.notFound) return <Navigate to={vacancyPath(id)} replace />;

  const title = list.vacancy.title === "Vacancy" && vacancy.data ? vacancy.data.title : list.vacancy.title;
  const shownPages = Math.max(pageCount, 1);
  return (
    <CandidatesView
      state={catalog.isError && list.state === "ready" ? "error" : catalog.isPending && list.state === "ready" ? "loading" : list.state}
      vacancy={{ ...list.vacancy, title }}
      items={list.items}
      total={list.total}
      hasMore={list.hasMore}
      loadingMore={list.loadingMore}
      moreError={list.moreError}
      onShowMore={list.showMore}
      retrying={list.retrying || (catalog.isError && catalog.isFetching)}
      onRetry={() => {
        if (catalog.isError) void catalog.refetch();
        if (list.state === "error") list.retry();
      }}
      catalog={{ degrees: catalog.data?.degrees ?? [], cities: catalog.data?.cities ?? [] }}
      routes={{ vacancy: vacancyPath(id), edit: vacancyEditPath(id), candidate: (profileId) => candidatePath(id, profileId, shownPages) }}
    />
  );
}

