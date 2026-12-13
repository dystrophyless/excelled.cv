import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useBlocker, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui";
import {
  addStudentEntry, changeStudentEntry, getStudent, profileFromConflict, removeStudentEntry, studentProfileKey, type EntryKind,
} from "./api";
import { showRefusal } from "./edit";
import { focusInvalid, isApiError, withoutErrorsFor } from "./form";
import { useStudentProfileWrite } from "./hooks";
import { PROFILE_TOASTS, sameValues, type OwnStudentProfile } from "./model";
import { ENTRY_NOUN, returnAfterChange, returnToList, returnUnchanged, sectionAddress, type EntrySectionId } from "./sections";
import { SessionEnded, currentEpoch, isCurrent } from "./session";
import type { EntryAlert } from "./views/edit-parts";

/*
 * The behaviour of the entry pages (S4, S6): one project or work experience entry, addressed by its database id. Not `useEditForm`:
 * an entry can also be new, removed elsewhere ("gone") or refused by the limit, and it can be removed.
 *
 * - One flag (`busy`) is set synchronously: a save and a removal exclude each other and neither starts twice.
 * - "gone" is a state of its own (`gone`), independent of the message shown: a refused Save as new (network, limit) changes the message,
 *   never the state. "limit" is a message; typing clears neither (only a "Couldn't save" goes when the student types).
 * - A navigation started while a save or a removal runs with a draft is held (no dialog): it goes on when the answer is stored and is
 *   dropped when the request is refused, so a failed request never loses the text.
 * - After a 409 `version_conflict` the 409's profile is the base. The entry still in it: "conflict", Save again replaces this entry with
 *   the new version. Missing from it: "gone". "Save as new" is a POST with the new version, never a silent re-creation.
 * - Fresh data never moves the student: an untouched form follows a newer copy, a missing entry becomes "gone", a full list is
 *   "limit" when saving (research R11).
 */

/** What differs between a project and a work experience entry */
export type EntryAdapter<V extends object> = {
  kind: EntryKind;
  /** the section this entry belongs to (addresses, `edited`) */
  section: EntrySectionId;
  empty: () => V;
  /** the entry's values in this profile, or undefined when it is not there */
  fromProfile: (p: OwnStudentProfile, id: number) => V | undefined;
  count: (p: OwnStudentProfile) => number;
  validate: (v: V) => Partial<Record<string, string>>;
  /** the wire body (normalised); "changed?" is judged on it */
  body: (v: V) => object;
  /** 422 `loc` → the field's key */
  errorKey: (loc: (string | number)[]) => string | undefined;
  fallback: Record<string, string>;
};

const MAX = 10;

export type EntryFormOptions<V extends object> = {
  adapter: EntryAdapter<V>;
  accountId: number;
  /** undefined = a new entry */
  entryId?: number;
  /** the accepted `?back=`, or null */
  back: string | null;
  /** the profile the page reads now (cache); the form was opened with its first copy */
  profile: OwnStudentProfile;
};

export function useEntryForm<V extends object>(o: EntryFormOptions<V>) {
  const { adapter, accountId, entryId, back } = o;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const write = useStudentProfileWrite();
  const noun = ENTRY_NOUN[adapter.section];
  const list = sectionAddress(adapter.section, { back });

  const [base, setBase] = useState(o.profile);
  const [synced, setSynced] = useState<V>(() => (entryId === undefined ? undefined : adapter.fromProfile(o.profile, entryId)) ?? adapter.empty());
  const [values, setValues] = useState<V>(synced);
  const [errors, setErrors] = useState<Partial<Record<string, string>> | undefined>();
  const [alert, setAlert] = useState<Exclude<EntryAlert, "gone"> | undefined>();
  const [gone, setGone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);

  const latest = useRef(values);
  const touched = useRef(false);
  /** a save or a removal is running; set and cleared synchronously */
  const busy = useRef(false);
  /** the entry was stored or removed and the page is on its way out: fresh data no longer means anything here */
  const finished = useRef(false);
  const allowLeave = useRef(false);
  const mounted = useRef(true);
  const conflict = useRef<OwnStudentProfile | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const changed = !sameValues(adapter.body(values), adapter.body(synced));
  // a "gone" form holds text that exists nowhere else: it always counts as unsaved
  const dirty = changed || gone;

  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname);
  // the held navigation is read from inside the request's continuation, which outlives the render it was created in
  const blockerNow = useRef(blocker);
  useEffect(() => { blockerNow.current = blocker; });
  const dropHeld = () => { const b = blockerNow.current; if (b.state === "blocked") b.reset(); };
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const sync = (to: OwnStudentProfile, entry: V) => {
    touched.current = false;
    setBase(to);
    setSynced(entry);
    latest.current = entry;
    setValues(entry);
    setErrors(undefined);
    setAlert(undefined);
    setGone(false);
  };

  // fresh data: an untouched form follows a newer copy; an entry that is gone from it is "gone"; nobody is moved
  const follow = o.profile;
  const takeFresh = useEffectEvent((next: OwnStudentProfile) => {
    if (entryId !== undefined) {
      const entry = adapter.fromProfile(next, entryId);
      if (!entry) { setBase(next); setGone(true); setAlert(undefined); return; }
      if (!touched.current) sync(next, entry);
    } else if (!touched.current) {
      setBase(next);
    }
  });
  useEffect(() => {
    if (finished.current || busy.current || follow.version <= base.version) return;
    takeFresh(follow);
  }, [follow, base.version]);

  const goTo = (to: string, leave: boolean) => {
    if (leave) allowLeave.current = true;
    if (mounted.current) void navigate(to);
  };
  /** After a stored change or a removal: `back` (+ `edited`), else the list. The page may be gone already: then nothing moves. */
  const done = () => {
    const b = blockerNow.current;
    if (b.state === "blocked") {
      // the student chose another place while this ran: they go there (the toast stays), not to the usual return
      allowLeave.current = true;
      b.proceed();
      return;
    }
    goTo(returnAfterChange(back, adapter.section, list), true);
  };

  const onChange = (patch: Partial<V>) => {
    if (busy.current) return;
    touched.current = true;
    latest.current = { ...latest.current, ...patch };
    setValues(latest.current);
    setErrors((e) => withoutErrorsFor(e, patch));
    setAlert((a) => (a === "save-error" ? undefined : a));
  };

  const refused = (next: EntryAlert, from?: OwnStudentProfile) => {
    if (from) setBase(from);
    if (next === "gone") { setGone(true); setAlert(undefined); } else setAlert(next);
    showRefusal();
  };

  /** 404 `entry_not_found`: the profile is read again (the version it carries is the one Save as new needs), then "gone" */
  const entryNotFound = async () => {
    const epoch = currentEpoch();
    try {
      const fresh = await queryClient.fetchQuery({ queryKey: studentProfileKey(accountId), queryFn: () => getStudent(), staleTime: 0 });
      // the session ended meanwhile: what this read stored belongs to nobody
      if (!isCurrent(epoch)) { queryClient.removeQueries({ queryKey: studentProfileKey(accountId), exact: true }); return; }
      if (mounted.current) setBase(fresh);
    } catch {
      /* the next Save as new meets the conflict and gets the profile then */
    }
    if (isCurrent(epoch) && mounted.current) refused("gone");
  };

  /** The refusals both a save and a removal can meet. Returns true when it handled the error. */
  const handleRefusal = async (error: unknown, asNew: boolean): Promise<boolean> => {
    if (isApiError(error, "version_conflict")) {
      const current = profileFromConflict(error);
      if (!current) { refused("save-error"); return true; }
      conflict.current = current;
      const entry = entryId === undefined ? undefined : adapter.fromProfile(current, entryId);
      if (entryId !== undefined && !asNew && !entry) refused("gone", current);
      else if (entryId === undefined || asNew) refused(adapter.count(current) >= MAX ? "limit" : gone ? "gone" : "conflict", current);
      else {
        // the entry is still there: what the form is compared with is its newer stored copy; the typed text stays as it is
        if (entry) setSynced(entry);
        refused("conflict", current);
      }
      return true;
    }
    if (isApiError(error, "entry_not_found")) { await entryNotFound(); return true; }
    if (isApiError(error, "entries_limit")) { refused("limit"); return true; }
    return false;
  };

  const onSave = async () => {
    if (busy.current) return;
    const v = latest.current;
    const found = adapter.validate(v);
    if (Object.keys(found).length) {
      setErrors(found);
      setAlert((a) => (a === "limit" ? a : undefined));
      focusInvalid();
      return;
    }
    setErrors(undefined);
    const asNew = entryId === undefined || gone;
    // Save as new sends the request even when nothing was typed: the text is the entry
    if (!asNew && !changed) {
      goTo(returnUnchanged(back, list), true);
      return;
    }
    if (alert === "save-error") setAlert(undefined);
    busy.current = true;
    setSaving(true);
    try {
      const body = adapter.body(v) as Parameters<typeof addStudentEntry>[1];
      const saved = await write(() => (asNew
        ? addStudentEntry(adapter.kind, body, base.version, accountId)
        : changeStudentEntry(adapter.kind, entryId!, body, base.version, accountId)));
      finished.current = true;
      toast.success(PROFILE_TOASTS.saved);
      setBase(saved);
      setSaving(false);
      done();
    } catch (error) {
      setSaving(false);
      if (error instanceof SessionEnded) { busy.current = false; return; }
      dropHeld();
      if (await handleRefusal(error, asNew)) { busy.current = false; return; }
      busy.current = false;
      const mapped = isApiError(error, "validation") && error.validation?.length ? mapErrors(error.validation) : undefined;
      if (mapped) {
        setErrors(mapped);
        setAlert((a) => (a === "limit" ? a : undefined));
        focusServer.current = true;
        return;
      }
      refused("save-error");
    }
  };

  const mapErrors = (items: { loc: (string | number)[] }[]) => {
    const out: Record<string, string> = {};
    const client = adapter.validate(latest.current);
    for (const item of items) {
      const key = adapter.errorKey(item.loc);
      if (key && !out[key]) out[key] = client[key] ?? adapter.fallback[key] ?? "Check this answer";
    }
    return Object.keys(out).length ? out : undefined;
  };
  // a refusal after the request has no render of its own yet: the focus waits for the messages to be on the fields
  const focusServer = useRef(false);
  useEffect(() => {
    if (!focusServer.current || !errors) return;
    focusServer.current = false;
    focusInvalid();
  }, [errors]);

  const onConfirmRemove = async () => {
    if (busy.current || entryId === undefined) return;
    busy.current = true;
    setRemoving(true);
    try {
      await write(() => removeStudentEntry(adapter.kind, entryId, base.version, accountId));
      finished.current = true;
      toast.success(noun.removed);
      setRemoving(false);
      setRemoveOpen(false);
      done();
    } catch (error) {
      setRemoving(false);
      setRemoveOpen(false);
      if (error instanceof SessionEnded) { busy.current = false; return; }
      dropHeld();
      if (!(await handleRefusal(error, false))) refused("save-error");
      busy.current = false;
    }
  };

  return {
    base, values, errors, removing, removeOpen, dirty,
    /** what the page shows: a message of its own, else "gone" while the entry is gone */
    alert: (alert ?? (gone ? "gone" : undefined)) as EntryAlert | undefined,
    gone,
    saving,
    leaveOpen: blocker.state === "blocked" && !saving && !removing,
    /** the list while the section has entries, else where the student came from */
    hasEntries: adapter.count(follow) > 0,
    listAddress: list,
    onChange,
    onSave: () => void onSave(),
    onAskRemove: () => { if (!busy.current) setRemoveOpen(true); },
    onKeep: () => { if (!removing) setRemoveOpen(false); },
    onConfirmRemove: () => void onConfirmRemove(),
    onLoadLatest: () => {
      if (gone) return; // a copy of a conflict says nothing about an entry that is gone now
      const current = conflict.current;
      const entry = current && entryId !== undefined ? adapter.fromProfile(current, entryId) : undefined;
      if (current && entry) { sync(current, entry); toast(PROFILE_TOASTS.latestLoaded); }
    },
    /** "Back to projects": always the list; a form with text meets the leave guard on the way */
    toList: () => goTo(returnToList(adapter.section, back), false),
    goTo: (to: string) => goTo(to, false),
    onLeaveCancel: () => { if (blocker.state === "blocked") blocker.reset(); },
    onLeaveConfirm: () => { if (blocker.state === "blocked") blocker.proceed(); },
  };
}
