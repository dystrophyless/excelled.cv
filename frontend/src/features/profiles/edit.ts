import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { toast } from "@/components/ui";
import { focusHeading, focusInvalid, isApiError, withoutErrorsFor } from "./form";
import { PROFILE_TOASTS, sameValues, type ProfileFormAlert } from "./model";
import { SessionEnded } from "./session";

/*
 * The edit pages' shared behaviour (S3, S5), as in the prototype's `useEditForm`: dirty check against the server copy,
 * validation → focus the first invalid field, PUT with the base version, 409 → conflict alert (the 409's profile becomes
 * the base, so a second Save replaces it; "Load latest version" loads it into the form), leave guard (router blocker +
 * beforeunload).
 */

type Versioned = { version: number };

export type EditFormOptions<P extends Versioned, V extends object, E extends object> = {
  loaded: P;
  toValues: (p: P) => V;
  validate: (v: V) => E;
  /** PUT; resolves with the stored profile */
  save: (values: V, version: number, base: P) => Promise<P>;
  /** The server's current profile carried by a 409 `version_conflict` (`detail.profile`) */
  conflictProfile: (error: unknown) => P | undefined;
  /** What the form is based on after a 409: the 409's profile, unless something about the original base must stay (default: as is) */
  baseAfterConflict?: (current: P, base: P) => P;
  /** A 422 → field errors (undefined: show the save-error alert) */
  serverErrors: (error: unknown, values: V, clientErrors: E) => E | undefined;
  /**
   * After a successful save (toast, navigation); `leave()` lets the next navigation pass the blocker. `held`: the student tried to leave while
   * the request ran and the hook holds that navigation: it goes on by itself, so the page must not navigate (the toast stays).
   */
  onSaved: (before: P, after: P, leave: () => void, held: boolean) => void;
  /*
   * 016 (section forms). All optional; without them the hook behaves as it always did (the company profile).
   */
  /** The profile the page reads now. A form nothing was typed into follows it when its `version` is newer (research R7) */
  follow?: P;
  /** What counts as the form's content for "changed?": the section's wire body, not the whole form (default: all values) */
  scope?: (v: V) => object;
  /** Save with nothing changed (valid values equal to the base within `scope`): no request, no toast; the page returns */
  onUnchanged?: (leave: () => void) => void;
  /** After a refused save (conflict, network, 5xx) the page shows its message; default: the heading takes the focus */
  onRefused?: () => void;
  /**
   * One request at a time (a synchronous flag, not the render's `saving`), and typing is ignored while it runs. A navigation the student
   * starts while the request runs with unsaved changes is held, without the Leave dialog: it goes on when the save is stored and is dropped
   * when the save is refused, so a failed save never loses the text.
   */
  singleFlight?: boolean;
};

export function useEditForm<P extends Versioned, V extends object, E extends object>(o: EditFormOptions<P, V, E>) {
  // `base` = the server copy the form was last in sync with; the PUT version always comes from it
  const [base, setBase] = useState<P>(o.loaded);
  const [values, setValues] = useState<V>(() => o.toValues(o.loaded));
  const [errors, setErrors] = useState<E | undefined>();
  const [alert, setAlert] = useState<ProfileFormAlert | undefined>();
  const [saving, setSaving] = useState(false);
  const latest = useRef(values);
  // the 409's profile as the server sent it: "Load latest version" loads this one (the base may keep parts of the old copy)
  const conflict = useRef<P | undefined>(undefined);

  const scope = o.scope ?? ((v: V): object => v);
  const dirty = !sameValues(scope(values), scope(o.toValues(base)));
  // something was typed since the form was loaded or last reset: the base must then stay as it is
  const touched = useRef(false);
  const busy = useRef(false);

  const allowLeave = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && (o.singleFlight || !saving) && !allowLeave.current && currentLocation.pathname !== nextLocation.pathname,
  );
  // the held navigation is read from inside the request's continuation, which outlives the render it was created in
  const blockerNow = useRef(blocker);
  useEffect(() => { blockerNow.current = blocker; });
  const dropHeld = () => { const b = blockerNow.current; if (o.singleFlight && b.state === "blocked") b.reset(); };
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const onChange = (patch: Partial<V>) => {
    if (o.singleFlight && busy.current) return;
    touched.current = true;
    latest.current = { ...latest.current, ...patch };
    setValues(latest.current);
    setErrors((e) => withoutErrorsFor(e, patch));
    setAlert((a) => (a === "conflict" ? a : undefined));
  };

  const reset = (to: P) => {
    touched.current = false;
    setBase(to);
    latest.current = o.toValues(to);
    setValues(latest.current);
    setErrors(undefined);
    setAlert(undefined);
  };

  const follow = o.follow;
  const followNewer = useEffectEvent((next: P) => reset(next));
  useEffect(() => {
    if (!follow || follow.version <= base.version || touched.current || saving) return;
    followNewer(follow);
  }, [follow, base.version, saving]);

  const onSave = async () => {
    if (o.singleFlight && busy.current) return;
    const v = latest.current;
    const clientErrors = o.validate(v);
    if (Object.keys(clientErrors).length) {
      setErrors(clientErrors);
      setAlert(undefined);
      focusInvalid();
      return;
    }
    setErrors(undefined);
    if (o.onUnchanged && sameValues(scope(v), scope(o.toValues(base)))) {
      setAlert(undefined);
      o.onUnchanged(() => { allowLeave.current = true; });
      return;
    }
    setAlert(undefined);
    busy.current = true;
    setSaving(true);
    try {
      const saved = await o.save(v, base.version, base);
      const before = base;
      touched.current = false;
      setBase(saved);
      latest.current = o.toValues(saved);
      setValues(latest.current);
      setSaving(false);
      const held = Boolean(o.singleFlight) && blockerNow.current.state === "blocked";
      o.onSaved(before, saved, () => { allowLeave.current = true; }, held);
      const b = blockerNow.current;
      if (held && b.state === "blocked") { allowLeave.current = true; b.proceed(); }
      busy.current = false;
    } catch (error) {
      busy.current = false;
      setSaving(false);
      if (error instanceof SessionEnded) return;
      dropHeld();
      if (isApiError(error, "version_conflict")) {
        const current = o.conflictProfile(error);
        // keep what the user typed; a second Save goes against the newest version and replaces it
        if (current) {
          conflict.current = current;
          setBase(o.baseAfterConflict ? o.baseAfterConflict(current, base) : current);
        }
        setAlert("conflict");
        (o.onRefused ?? focusHeading)();
        return;
      }
      const mapped = o.serverErrors(error, v, clientErrors);
      if (mapped) {
        setErrors(mapped);
        focusInvalid();
        return;
      }
      setAlert("save-error");
      (o.onRefused ?? focusHeading)();
    }
  };

  return {
    base, values, errors, alert, saving, dirty,
    leaveOpen: blocker.state === "blocked" && !saving,
    onChange,
    onSave: () => void onSave(),
    onDiscard: () => reset(base),
    /** Load the 409's profile into the form */
    onLoadLatest: () => { reset(conflict.current ?? base); toast(PROFILE_TOASTS.latestLoaded); },
    onLeaveCancel: () => { if (blocker.state === "blocked") blocker.reset(); },
    onLeaveConfirm: () => { if (blocker.state === "blocked") blocker.proceed(); },
  };
}

/* ── 016 section pages ───────────────────────────────────── */

/** The document scrolls under a sticky header: a focus, a hash jump or the validation focus must land clear of it (no unsaved bar on these pages). */
export function useClearOfHeader() {
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.scrollPaddingTop;
    root.style.scrollPaddingTop = "calc(var(--header-height) + var(--space-16))";
    return () => { root.style.scrollPaddingTop = before; };
  }, []);
}

/**
 * Focus on arrival (contracts/edit-routes.md): `find` names the control the address points at, once the form is on the page; without
 * one the page heading takes the focus, as on other pages. Runs once per mounted form (the page is keyed by account and section), and again
 * when `key` changes (the address names another field of the same page: the form is not reset).
 */
export function useArrivalFocus(find: () => HTMLElement | null | undefined, key = "") {
  const wanted = useRef(find);
  useEffect(() => { wanted.current = find; });
  useEffect(() => {
    const t = window.setTimeout(() => {
      const el = wanted.current();
      if (el) el.focus();
      else focusHeading();
    }, 0);
    return () => window.clearTimeout(t);
  }, [key]);
}

/** While `active` the element found by `selector` is inert: its fields cannot be typed into or focused (a save is running). */
export function useInertWhile(active: boolean, selector: string) {
  useEffect(() => {
    if (!active) return;
    const el = document.querySelector(selector);
    el?.setAttribute("inert", "");
    return () => el?.removeAttribute("inert");
  }, [active, selector]);
}

/** Bring the message of a refused save (the Alert right above Cancel and Save) into view, clear of the header; the focus stays where it is. */
export function showRefusal() {
  window.setTimeout(() => {
    document.querySelector<HTMLElement>('[data-testid="save-error"], [data-testid="conflict-alert"], [data-testid="gone-alert"], [data-testid="limit-alert"]')?.scrollIntoView({ block: "nearest" });
  }, 0);
}
