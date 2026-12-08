import { dismissPrivateToasts } from "@/lib/private-toasts";

/*
 * Research R10: what belongs to one signed-in session and is not a query. Apply / Withdraw / Undo requests are plain async calls; each
 * remembers the epoch it started in and drops its result (and its error) when the epoch moved on. A tab opened for "View CV" that
 * is still empty is closed on reset. `dropApplicationSession` runs from the shared private-session reset (auth/private-data.ts):
 * local sign-out, an account change and the cross-tab "signed-out" / "changed" events.
 */

let epoch = 0;
const emptyTabs = new Set<Window>();

export const currentEpoch = () => epoch;
export const isCurrent = (e: number) => e === epoch;

/** A tab opened for the CV that has no file yet: closed if the session ends before the file arrives. Returns the release. */
export function trackEmptyTab(tab: Window): () => void {
  emptyTabs.add(tab);
  return () => void emptyTabs.delete(tab);
}

export function dropApplicationSession() {
  epoch += 1;
  emptyTabs.forEach((t) => t.close());
  emptyTabs.clear();
  dismissPrivateToasts();
}
