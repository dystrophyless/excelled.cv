/*
 * Accounts whose visibility notice was closed with Esc / X in this signed-in session: it stays closed on the next page and
 * returns on the next visit. Cleared at sign-out and on any change of account, so the next session starts with the notice.
 */
const closed = new Set<number>();

export const isNoticeClosed = (accountId: number) => closed.has(accountId);
export const closeNotice = (accountId: number) => void closed.add(accountId);
export const clearNoticeDismissals = () => closed.clear();
