import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { toast } from "@/components/ui";
import { useAccountId } from "@/features/auth/hooks";
import { ApiError } from "@/lib/api";
import { applicationsKey, undoWithdraw, withdrawApplication } from "./api";
import { handleSessionError, refreshAfterChange, useApplications } from "./hooks";
import { privateToast } from "@/lib/private-toasts";
import { currentEpoch, isCurrent } from "./session";
import { GROUPS, type Group, type StudentApplication } from "./model";
import { ApplicationsView, type ApplicationsViewState } from "./views/ApplicationsView";

/*
 * S4 — /app/applications. The tab lives in `?group=`. Withdraw asks first (the View's dialog), then shows a toast with Undo for
 * 10 s; Undo sends the version the withdrawal returned. A 409 shows its reason and refetches. A result that arrives after the
 * session changed (sign-out, another account) is dropped (session.ts).
 */

const LIST_PATH = "/app/opportunities";
const UNDO_MS = 10_000;

const groupOf = (value: string | null): Group => GROUPS.find((g) => g.value === value)?.value ?? "active";

export function ApplicationsPage() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const [params, setParams] = useSearchParams();
  const list = useApplications();
  const [withdrawing, setWithdrawing] = useState(false);
  const inFlight = useRef(new Set<string>());

  const state: ApplicationsViewState = list.data ? "ready" : list.isError && !list.isFetching ? "error" : "loading";
  const group = groupOf(params.get("group"));

  const replace = (next: StudentApplication) =>
    queryClient.setQueryData<StudentApplication[]>(applicationsKey(accountId), (rows) => rows?.map((r) => (r.id === next.id ? next : r)));
  const reread = () => refreshAfterChange(queryClient, accountId);

  /** Why a request was refused, in the student's words; the list is read again either way. */
  const refused = (error: unknown, what: "withdraw" | "undo") => {
    if (handleSessionError(queryClient, error)) return;
    reread();
    const code = error instanceof ApiError ? error.code : "";
    if (code === "undo_expired") toast.error("Too late to undo", { description: "The 10 seconds are over. Apply again from the opportunity." });
    else if (code === "already_applied") toast.error("You already applied again", { description: "Your newer application is in the list." });
    else if (code === "application_changed") toast.error("This application changed", { description: "We reloaded the list." });
    else if (code === "not_withdrawable") toast.error("This application can't be withdrawn", { description: "Its stage changed. We reloaded the list." });
    else if (code === "application_not_found") toast.error("This application is no longer available");
    else toast.error(what === "withdraw" ? "Couldn't withdraw" : "Couldn't undo", { description: "Check your connection and try again." });
  };

  const undo = async (row: StudentApplication, version: number, epoch: number) => {
    if (!isCurrent(epoch) || inFlight.current.has(row.id)) return;
    inFlight.current.add(row.id);
    try {
      const restored = await undoWithdraw(row.id, version);
      if (!isCurrent(epoch)) return;
      replace(restored);
      reread();
      toast.success("Application restored");
    } catch (error) {
      if (isCurrent(epoch)) refused(error, "undo");
    } finally {
      inFlight.current.delete(row.id);
    }
  };

  const withdraw = async (row: StudentApplication) => {
    if (inFlight.current.has(row.id)) return;
    inFlight.current.add(row.id);
    const epoch = currentEpoch();
    setWithdrawing(true);
    try {
      const done = await withdrawApplication(row.id, row.version);
      if (!isCurrent(epoch)) return;
      replace(done);
      reread();
      // the toast names the company and carries Undo: the session reset takes it down with its callback
      privateToast(() =>
        toast("Application withdrawn", {
          description: `${row.opportunity.company} will no longer see it.`,
          duration: UNDO_MS,
          action: { label: "Undo", onClick: () => void undo(row, done.version, epoch) },
        }), UNDO_MS);
    } catch (error) {
      if (isCurrent(epoch)) refused(error, "withdraw");
    } finally {
      inFlight.current.delete(row.id);
      setWithdrawing(false);
    }
  };

  return (
    <ApplicationsView
      state={state}
      rows={list.data ?? []}
      group={group}
      onGroupChange={(g) => setParams((prev) => { const next = new URLSearchParams(prev); next.set("group", g); return next; }, { replace: true })}
      opportunityHref={(id) => `${LIST_PATH}/${id}`}
      browseHref={LIST_PATH}
      onWithdraw={(row) => void withdraw(row)}
      withdrawing={withdrawing}
      onRetry={() => void list.refetch()}
    />
  );
}
