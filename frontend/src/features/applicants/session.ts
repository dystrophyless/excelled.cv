/*
 * Research R10: a stage change is a plain async call that remembers the epoch it started in. Sign-out, an account change and the
 * cross-tab "signed-out" / "changed" events move the epoch on (auth/private-data.ts), so a late answer shows no toast and writes
 * no cache. The queries themselves are removed with every other private query.
 */
import { dismissPrivateToasts } from "@/lib/private-toasts";

let epoch = 0;

export const currentEpoch = () => epoch;
export const isCurrent = (e: number) => e === epoch;
export function dropApplicantSession() {
  epoch += 1;
  dismissPrivateToasts();
}
