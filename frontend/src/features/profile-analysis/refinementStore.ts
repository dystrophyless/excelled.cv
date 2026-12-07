import type { FlowState } from "./refinementFlow";

/*
 * The AI questions flows of the signed-in session, in memory only (never localStorage / sessionStorage: answers are not persisted).
 * Keyed by account + made_at + recommendation id (`flowKey`). They survive leaving the page (Edit profile, Skills) and coming back; a
 * newer analysis, another account, or the end of the session discards them.
 */
const flows = new Map<string, { accountId: number; madeAt: string; state: FlowState }>();

export const saveFlow = (key: string, accountId: number, madeAt: string, state: FlowState) => { flows.set(key, { accountId, madeAt, state }); };

/** A request that was running when the page was left never finished: its flow resumes on the last question, answers kept. */
export const loadFlow = (key: string): FlowState | undefined => {
  const found = flows.get(key)?.state;
  return found && found.stage === "generating" ? { ...found, stage: "question", failure: null } : found;
};

/** Keeps only the flows of this account and analysis (and the one named by `keep`, still open on a replaced analysis). */
export const pruneFlows = (accountId: number | undefined, madeAt: string | null, keep: string | null) => {
  for (const [key, f] of flows) if (key !== keep && (f.accountId !== accountId || f.madeAt !== madeAt)) flows.delete(key);
};

export const clearFlows = () => flows.clear();
