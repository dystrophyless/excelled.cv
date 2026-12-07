import type { QueryClient } from "@tanstack/react-query";
import { abortCandidateDownloads } from "@/features/candidates/downloads";
import { clearNoticeDismissals } from "@/features/profiles/notice-dismissal";
import { clearFlows } from "@/features/profile-analysis/refinementStore";
import { meKey, type Account } from "./api";

/**
 * Research R11: sign-in, sign-out and any change of the signed-in account clear every private query. The rule sits on the
 * account itself, so it holds for every way the account changes (sign-in, verify-email, reset-confirm, a refetch that
 * returns another account, a session that ended): when the id in `["me"]` differs from the last one seen, every query
 * except `["me"]` and the ones scoped to the new account (`["me", id, …]`) is removed. The first value is only remembered.
 */
export function clearPrivateQueriesOnAccountChange(queryClient: QueryClient): () => void {
  let seen: number | null | undefined; // undefined: the account has not been read yet
  return queryClient.getQueryCache().subscribe((event) => {
    const key = event.query.queryKey;
    if (event.type !== "updated" || key.length !== 1 || key[0] !== meKey[0]) return;
    const data = event.query.state.data as Account | null | undefined;
    if (data === undefined) return; // still loading
    const id = data?.id ?? null;
    if (seen === id) return;
    const first = seen === undefined;
    seen = id;
    if (first) return;
    clearFlows(); // in-memory AI-question answers belong to one session
    abortCandidateDownloads(); // 011: a CV download belongs to the session that asked for it
    clearNoticeDismissals();
    queueMicrotask(() =>
      queryClient.removeQueries({
        predicate: (q) => !(q.queryKey.length === 1 && q.queryKey[0] === meKey[0]) && !(q.queryKey[0] === "me" && q.queryKey[1] === id),
      }),
    );
  });
}

/**
 * Another tab ended the session or changed the account. At once, before any `me` answer: stop the CV downloads, cancel and
 * remove every private query, and take the account out of the screens' hands. Signed out: `["me"]` becomes `null` (the
 * cookie is shared, so this tab is signed out too and the guards leave). Signed in / changed: `["me"]` goes back to
 * unconfirmed, so the guards show nothing private until the new `me` answers.
 */
export function dropPrivateDataNow(queryClient: QueryClient, kind: "signed-out" | "changed") {
  clearFlows();
  abortCandidateDownloads();
  clearNoticeDismissals();
  const isPrivate = (q: { queryKey: readonly unknown[] }) => !(q.queryKey.length === 1 && q.queryKey[0] === meKey[0]);
  void queryClient.cancelQueries({ predicate: isPrivate });
  queryClient.removeQueries({ predicate: isPrivate });
  if (kind === "signed-out") {
    void queryClient.cancelQueries({ queryKey: meKey, exact: true });
    queryClient.setQueryData<Account | null>(meKey, null);
  } else {
    void queryClient.resetQueries({ queryKey: meKey, exact: true });
  }
}
