/*
 * One account per browser, many tabs: when the session ends or the account changes in one tab, the others have to notice
 * at once (their caches and downloads belong to the old session). The event carries only its kind (signed out, or signed in / changed): a receiving tab
 * hides its private screens at once and asks `me` again where needed. Only a completed local action (sign-in, sign-out, verification, password reset) announces; a tab that
 * re-checks because of an event never does, so tabs cannot echo each other.
 * BroadcastChannel where it exists, the `storage` event as the fallback.
 */
const NAME = "novio-session";
const KEY = "novio-session-changed";

const channel: BroadcastChannel | null = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(NAME);

export type SessionChange = "signed-out" | "changed";

/** Call only after a local action has completed. The kind says what happened; it carries no personal data. */
export function announceSessionChange(kind: SessionChange) {
  if (channel) channel.postMessage(kind);
  else {
    try {
      localStorage.setItem(KEY, `${kind}:${Date.now()}`);
    } catch {
      /* storage blocked: the other tabs find out at their next request */
    }
  }
}

export function listenSessionChange(onChange: (kind: SessionChange) => void): () => void {
  const onMessage = (e: MessageEvent) => onChange(e.data === "signed-out" ? "signed-out" : "changed");
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY && e.newValue) onChange(e.newValue.startsWith("signed-out") ? "signed-out" : "changed");
  };
  channel?.addEventListener("message", onMessage);
  window.addEventListener("storage", onStorage);
  return () => {
    channel?.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
  };
}
