/*
 * What belongs to one signed-in session and is not a query (the same pattern as applications/session.ts): a profile write remembers the
 * epoch it started in. Sign-out, an account change and the cross-tab events move the epoch on (auth/private-data.ts), so a late
 * answer writes no cache, shows no toast and moves nobody. Merely leaving the page inside the same session changes nothing here.
 */
let epoch = 0;

export const currentEpoch = () => epoch;
export const isCurrent = (e: number) => e === epoch;
export function dropProfileSession() {
  epoch += 1;
}

/** Thrown by a profile write whose session ended before the answer came: the caller does nothing at all. */
export class SessionEnded extends Error {
  constructor() {
    super("session ended");
  }
}
