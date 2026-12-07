/*
 * CV downloads in flight (011 S2). A download belongs to the session that asked for it: sign-out and a change of account abort
 * every one of them, so a file is never saved (and an error never shown) in another session.
 */
const active = new Set<AbortController>();

export function startDownload(): AbortController {
  const controller = new AbortController();
  active.add(controller);
  return controller;
}

export const endDownload = (controller: AbortController) => void active.delete(controller);

export function abortCandidateDownloads() {
  for (const controller of active) controller.abort();
  active.clear();
}
