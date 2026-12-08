import { toast } from "@/components/ui";

/*
 * Research R10: a toast that carries private data (a company or candidate name) or an action (Undo, View applications) belongs to
 * the session that showed it. It is registered here; `dismissPrivateToasts` (run by the shared private-session reset: local sign-out,
 * account change, the cross-tab events) takes every one of them down together with its callback.
 */
const shown = new Set<number>();

/** Shows a toast through `show` (toast(...) / toast.success(...)) and remembers it for the reset. */
export function privateToast(show: () => number, durationMs = 10_000): number {
  const id = show();
  shown.add(id);
  window.setTimeout(() => shown.delete(id), durationMs + 1000);
  return id;
}

export function dismissPrivateToasts() {
  shown.forEach((id) => toast.dismiss(id));
  shown.clear();
}
