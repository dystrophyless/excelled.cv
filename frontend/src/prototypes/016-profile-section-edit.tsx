import { useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate, useSearchParams } from "react-router";
import { StateSwitcher, useViewState } from "@/components/dev";
import { toast } from "@/components/ui";
import { CATALOG } from "@/features/profiles/mocks";
import {
  formatPeriod, toExperienceIn, toExperienceValues, validateExperience, type ExperiencePart, type ExperienceValues,
} from "@/features/profiles/experience";
import { focusInvalid, withoutErrorsFor } from "@/features/profiles/form";
import {
  PROFILE_TOASTS, emptyExperience, emptyProject, projectLinkLabel, sameValues, toStudentIn, toStudentValues, validateStudent,
  type LoadState, type ProjectPart, type ProjectValues, type StudentErrors, type StudentProfile, type StudentValues,
} from "@/features/profiles/model";
import { SEEDS, SEED_NAMES, type ProtoProfile, type SeedName } from "@/features/profiles/section-mocks";
import {
  ENTRY_NOUN, type EntryItem, type EntrySectionId, type FormSectionId, type SectionId,
} from "@/features/profiles/sections";
import { sortExperiences } from "@/features/profiles/experience";
import type { EntryAlert } from "@/features/profiles/views/edit-parts";
import type { BackTo } from "@/features/profiles/views/edit-parts";
import { StudentProfileView } from "@/features/profiles/views/StudentProfileView";
import { CV_STORED } from "@/features/cv/mocks";
import { CV_LIMITS } from "@/features/cv/model";
import type { CvBlockProps } from "@/features/cv/views/CvBlock";
import { CATALOG as PROFILE_CATALOG } from "@/features/profiles/mocks";
import { ProfileEntriesView } from "@/features/profiles/views/ProfileEntriesView";
import { ProfileEntryView } from "@/features/profiles/views/ProfileEntryView";
import { ProfileSectionView } from "@/features/profiles/views/ProfileSectionView";
import { SAVED } from "@/features/skills/mocks";
import { useSectionFromHash } from "./003-profiles";

const noop = () => {};
const STORED_CV: CvBlockProps = {
  state: "ready", cv: CV_STORED, limits: CV_LIMITS,
  onChoose: noop, onUpload: noop, onCancelPending: noop, onConfirmReplace: noop,
  onAskRemove: noop, onConfirmRemove: noop, onCancelRemove: noop, onDownload: noop,
};

/*
 * Prototype wiring for 016-profile-section-edit. Screens: profile (S1, My profile with an Edit button per section) · about-you · studies · looking-for · languages · contacts ·
 * projects · project · experience · experience-entry. The flow can be walked: a section's Edit button opens its form, Save writes into a small
 * in-memory "server" (reset by a reload) and returns as the contract says; My profile and the lists read it back.
 *
 * ?state= picks a data set (default · empty · one · ten · long) or a condition of the screen (invalid · saving · conflict …).
 * ?back=profile|analysis|career (or the states from-profile / from-analysis / from-career) = the page that sent the student;
 * every link inside editing keeps it, and the data set, as the real addresses keep ?back=.
 * ?entry=<id>|new picks the entry of project / experience-entry.
 */

const BASE = "/prototypes/016-profile-section-edit";
const BACKS: Record<string, BackTo> = {
  profile: { label: "Profile", to: `${BASE}/profile` },
  analysis: { label: "Profile analysis", to: "/prototypes/015-work-experience/analysis" },
  career: { label: "Career", to: "/prototypes/013-career-v2/career" },
};
const FIRST_AID = ["from-profile", "from-analysis", "from-career"] as const;

/* ── The prototype's "server" ────────────────────────────── */

type Store = { seed: SeedName; profile: ProtoProfile; version: number; nextId: number };
let store: Store | null = null;

function getStore(seed: SeedName): Store {
  if (!store || store.seed !== seed) store = { seed, profile: SEEDS[seed](), version: 2, nextId: 100 };
  return store;
}

const seedOf = (state: string): SeedName =>
  SEED_NAMES.includes(state as SeedName) ? (state as SeedName) : state === "sparse" ? "empty" : "default";

/** The profile as the SPA's shape (entries without their ids) */
function plain(pr: ProtoProfile): StudentProfile {
  return {
    ...pr,
    projects: pr.projects.map((x) => ({ title: x.title, description: x.description, url: x.url })),
    experiences: pr.experiences.map((x) => ({ role: x.role, organisation: x.organisation, kind: x.kind, start: x.start, end: x.end, description: x.description })),
  };
}

/* ── Addresses and the page the student came from ─────────── */

function useWhere(state: string) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fromState = FIRST_AID.find((s) => s === state)?.slice(5);
  const back = params.get("back") ?? fromState ?? null;
  const seed = (SEED_NAMES.includes(state as SeedName) && state !== "default") || state === "sparse" ? state : null;
  /** Links inside editing keep the return page and the data set */
  const href = (screen: string, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams();
    if (back) q.set("back", back);
    if (seed) q.set("state", seed);
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    const qs = q.toString();
    return `${BASE}/${screen}${qs ? `?${qs}` : ""}`;
  };
  const backTarget: BackTo | null = back && BACKS[back] ? BACKS[back] : null;
  return { navigate, params, back, backTarget, href, go: (to: string) => navigate(to) };
}
type Where = ReturnType<typeof useWhere>;

const loadOf = (state: string): LoadState => (state === "loading" ? "loading" : state === "error" ? "error" : "ready");
/** Where a section's Edit button leads: its form or list (a field hash after the address) */
const sectionHref = (w: Where, id: SectionId, hash?: string) => `${w.href(id)}${hash ? `#${hash}` : ""}`;

/* ── The shared behaviour of a form: dirty · validation · refusals · leave · remove ── */

type Start = "idle" | "dirty" | "invalid" | "saving" | "save-error" | "conflict" | "leave" | "gone" | "limit" | "remove" | "removing";
type Commit = "ok" | "gone" | "limit";

function useProtoForm<V extends object, E extends object>(o: {
  start: Start;
  loaded: V;
  newer: V;
  dirtyPatch: Partial<V>;
  invalidPatch: Partial<V>;
  validate: (v: V) => E;
  commit: (v: V, asNew: boolean) => Commit;
  remove?: () => Commit;
  /** where to go: after a save or a removal, or on Cancel */
  done: (kind: "saved" | "removed" | "cancel") => void;
}) {
  const { start } = o;
  const typed = start !== "idle" && start !== "invalid" && start !== "remove" && start !== "removing";
  const [loaded, setLoaded] = useState<V>(o.loaded);
  const [values, setValues] = useState<V>(typed ? { ...o.loaded, ...o.dirtyPatch } : start === "invalid" ? { ...o.loaded, ...o.invalidPatch } : o.loaded);
  const [errors, setErrors] = useState<E | undefined>(start === "invalid" ? o.validate({ ...o.loaded, ...o.invalidPatch }) : undefined);
  const [alert, setAlert] = useState<EntryAlert | undefined>(
    start === "conflict" ? "conflict" : start === "save-error" ? "save-error" : start === "gone" ? "gone" : start === "limit" ? "limit" : undefined,
  );
  const [saving, setSaving] = useState(start === "saving");
  const [leaveOpen, setLeaveOpen] = useState(start === "leave");
  const [removeOpen, setRemoveOpen] = useState(start === "remove" || start === "removing");
  const [removing, setRemoving] = useState(start === "removing");
  const leaving = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const dirty = !sameValues(values, loaded);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    dirty && !saving && !removing && !leaving.current && currentLocation.pathname !== nextLocation.pathname);

  const leave = (kind: "saved" | "removed" | "cancel") => {
    leaving.current = true;
    window.setTimeout(() => o.done(kind), 0);
  };

  const save = () => {
    const e = o.validate(values);
    if (Object.keys(e).length) { setErrors(e); setAlert(undefined); focusInvalid(); return; }
    setErrors(undefined);
    // nothing changed: back as after a save, nothing stored, no "saved" message
    if (!dirty && alert !== "gone") { leave("cancel"); return; }
    setAlert(undefined);
    setSaving(true);
    timer.current = window.setTimeout(() => {
      setSaving(false);
      const r = o.commit(values, alert === "gone");
      if (r !== "ok") { setAlert(r); return; }
      setLoaded(values);
      toast.success(PROFILE_TOASTS.saved);
      leave("saved");
    }, 500);
  };

  return {
    values, errors, alert, saving, dirty, removeOpen, removing,
    leaveOpen: leaveOpen || blocker.state === "blocked",
    onChange: (patch: Partial<V>) => {
      setValues((v) => ({ ...v, ...patch }));
      setErrors((e) => withoutErrorsFor(e, patch));
    },
    onSave: save,
    onCancel: () => (dirty ? setLeaveOpen(true) : leave("cancel")),
    onLoadLatest: () => { setLoaded(o.newer); setValues(o.newer); setErrors(undefined); setAlert(undefined); toast(PROFILE_TOASTS.latestLoaded); },
    onLeaveCancel: () => { setLeaveOpen(false); if (blocker.state === "blocked") blocker.reset(); },
    onLeaveConfirm: () => {
      setLeaveOpen(false);
      if (blocker.state === "blocked") blocker.proceed();
      else leave("cancel");
    },
    onAskRemove: () => setRemoveOpen(true),
    onKeep: () => setRemoveOpen(false),
    onConfirmRemove: () => {
      setRemoving(true);
      timer.current = window.setTimeout(() => {
        const r = o.remove?.() ?? "ok";
        setRemoving(false);
        setRemoveOpen(false);
        if (r === "gone") { setAlert("gone"); return; }
        toast.success("Removed");
        leave("removed");
      }, 500);
    },
  };
}

/* ── S1 My profile ───────────────────────────────────────── */

export const PROFILE_STATES = ["default", "sparse", "long", "no-analysis", "loading", "error"] as const;

export function ProfilePrototype() {
  const state = useViewState(PROFILE_STATES);
  return (
    <>
      <ProfileInner state={state} />
      <StateSwitcher states={PROFILE_STATES} />
    </>
  );
}

function ProfileInner({ state }: { state: string }) {
  const w = useWhere(state);
  const s = getStore(seedOf(state));
  /** "Add" buttons: the field or the new entry, returning to My profile (`back=profile`) */
  const add = (target: "city" | "about" | "gpa" | "projects" | "experience" | "languages" | "contacts") => {
    const back = { back: "profile" };
    switch (target) {
      case "city": return `${w.href("about-you", back)}#city`;
      case "about": return `${w.href("about-you", back)}#about`;
      case "gpa": return `${w.href("studies", back)}#gpa`;
      case "projects": return w.href("project", { ...back, entry: "new" });
      case "experience": return w.href("experience-entry", { ...back, entry: "new" });
      default: return w.href(target, back);
    }
  };
  return (
    <StudentProfileView
      state={loadOf(state)}
      profile={plain(s.profile)}
      catalog={PROFILE_CATALOG}
      routes={{ edit: `${BASE}/profile` }}
      sectionTo={(id, hash) => sectionHref(w, id, hash)}
      addTo={add}
      cv={STORED_CV}
      skills={{ state: "ready", skills: state === "sparse" ? [] : SAVED, suggestionCount: 0, hasCv: state !== "sparse", routes: { skills: "/app/profile/skills" } }}
      analysis={state === "no-analysis" ? undefined : { to: BACKS.analysis.to, onGoTo: (to) => w.go(to) }}
      onRetry={() => w.go(w.href("profile"))}
    />
  );
}

/* ── S2 Section forms ────────────────────────────────────── */

const FORM_STATES = ["default", "invalid", "saving", "save-error", "conflict", "leave", "loading", "error", "from-analysis"] as const;
export const SECTION_STATES: Record<FormSectionId, readonly string[]> = {
  "about-you": ["default", "empty", "long", ...FORM_STATES.slice(1)],
  studies: FORM_STATES,
  "looking-for": FORM_STATES,
  languages: ["default", "empty", "ten", ...FORM_STATES.slice(1)],
  contacts: ["default", "empty", ...FORM_STATES.slice(1)],
};

const SECTION_KEYS: Record<FormSectionId, (key: string) => boolean> = {
  "about-you": (k) => ["fullName", "city", "about"].includes(k),
  studies: (k) => ["university", "major", "degree", "studyYear", "gpa"].includes(k),
  "looking-for": (k) => ["positionTypes", "fieldChoice", "fields"].includes(k),
  languages: (k) => k.startsWith("languages."),
  contacts: (k) => ["phone", "whatsapp", "telegram", "linkedin", "github", "website"].includes(k),
};

/** Each section checks only its own rules (FR-011): the shared rules, filtered to the section's keys */
const validateSection = (section: FormSectionId, v: StudentValues): StudentErrors =>
  Object.fromEntries(Object.entries(validateStudent(v)).filter(([k]) => SECTION_KEYS[section](k))) as StudentErrors;

const DIRTY: Record<FormSectionId, (v: StudentValues) => Partial<StudentValues>> = {
  "about-you": (v) => ({ about: `${v.about}${v.about ? "\n" : ""}I also mentor first-year students.` }),
  studies: () => ({ gpa: "3.60" }),
  "looking-for": (v) => ({ positionTypes: [...new Set([...v.positionTypes, "full_time"])] }),
  languages: (v) => ({ languages: [...v.languages, { id: "new-lang", language: "German", level: "basic" }] }),
  contacts: () => ({ phone: "+7 777 000 11 22" }),
};
const INVALID: Record<FormSectionId, Partial<StudentValues>> = {
  "about-you": { fullName: "M" },
  studies: { university: "", studyYear: "" },
  "looking-for": { positionTypes: [], fieldChoice: "known", fields: [] },
  languages: { languages: [{ id: "bad-1", language: "", level: "" }] },
  contacts: { phone: "123", telegram: "ab" },
};
/** What another tab saved meanwhile */
const NEWER_OF: Record<FormSectionId, (p: ProtoProfile) => void> = {
  "about-you": (p) => { p.city = "astana"; },
  studies: (p) => { p.gpa = "3.80"; },
  "looking-for": (p) => { p.positionTypes = [...p.positionTypes, "full_time"]; },
  languages: (p) => { p.languages = [...p.languages, { language: "German", level: "basic" }]; },
  contacts: (p) => { p.contacts = { ...p.contacts, phone: "+7 702 555 01 23" }; },
};

function applySection(s: Store, section: FormSectionId, v: StudentValues) {
  const inn = toStudentIn(v);
  const pr = s.profile;
  if (section === "about-you") { pr.fullName = inn.full_name; pr.city = inn.city; pr.about = inn.about; }
  if (section === "studies") {
    pr.university = inn.university; pr.major = inn.major; pr.degree = inn.degree; pr.graduated = inn.graduated; pr.studyYear = inn.study_year; pr.gpa = inn.gpa;
  }
  if (section === "looking-for") { pr.lookingForFields = inn.looking_for_fields; pr.positionTypes = inn.position_types; }
  if (section === "languages") pr.languages = inn.languages;
  if (section === "contacts") {
    const c = inn.contacts;
    pr.contacts = { phone: c.phone, whatsapp: c.whatsapp, telegram: c.telegram, linkedinUrl: c.linkedin_url, githubUrl: c.github_url, websiteUrl: c.website_url };
  }
  s.version += 1;
}

const startOf = (state: string): Start =>
  (({ invalid: "invalid", saving: "saving", "save-error": "save-error", conflict: "conflict", leave: "leave", gone: "gone", limit: "limit", "remove-confirm": "remove", removing: "removing" }) as Record<string, Start>)[state] ?? "idle";

function SectionInner({ section, state }: { section: FormSectionId; state: string }) {
  const w = useWhere(state);
  useSectionFromHash();
  const s = getStore(seedOf(state));
  const loaded = toStudentValues(plain(s.profile));
  const newerProfile = SEEDS[s.seed]();
  NEWER_OF[section](newerProfile);
  const exit: BackTo = w.backTarget ?? { label: "Profile", to: w.href("profile") };
  const f = useProtoForm<StudentValues, StudentErrors>({
    start: startOf(state),
    loaded,
    newer: toStudentValues(plain(newerProfile)),
    dirtyPatch: DIRTY[section](loaded),
    invalidPatch: INVALID[section],
    validate: (v) => validateSection(section, v),
    commit: (v) => { applySection(s, section, v); return "ok"; },
    done: () => w.go(exit.to),
  });
  return (
    <ProfileSectionView
      section={section}
      state={loadOf(state)}
      values={f.values}
      errors={f.errors}
      formAlert={f.alert === "conflict" || f.alert === "save-error" ? f.alert : undefined}
      saving={f.saving}
      leaveOpen={f.leaveOpen}
      catalog={CATALOG}
      back={exit}
      onChange={f.onChange}
      onSave={f.onSave}
      onCancel={f.onCancel}
      onLeaveCancel={f.onLeaveCancel}
      onLeaveConfirm={f.onLeaveConfirm}
      onLoadLatest={f.onLoadLatest}
      onRetry={() => w.go(w.href(section))}
    />
  );
}

function sectionPrototype(section: FormSectionId) {
  const states = SECTION_STATES[section];
  return function SectionPrototype() {
    const state = useViewState(states);
    return (
      <>
        <SectionInner key={state} section={section} state={state} />
        <StateSwitcher states={states} />
      </>
    );
  };
}
export const AboutYouPrototype = sectionPrototype("about-you");
export const StudiesPrototype = sectionPrototype("studies");
export const LookingForPrototype = sectionPrototype("looking-for");
export const LanguagesPrototype = sectionPrototype("languages");
export const ContactsPrototype = sectionPrototype("contacts");

/* ── S3 / S5 Entry lists ─────────────────────────────────── */

export const PROJECTS_STATES = ["default", "one", "ten", "long", "empty", "not-found", "from-career", "from-analysis", "loading", "error"] as const;
export const EXPERIENCE_LIST_STATES = ["default", "one", "ten", "long", "empty", "not-found", "from-analysis", "from-profile", "loading", "error"] as const;

const firstLine = (text: string | null) => (text ?? "").split("\n").map((l) => l.replace(/^-\s*/, "").trim()).find(Boolean) ?? "";

function entryItems(w: Where, kind: EntrySectionId, pr: ProtoProfile): EntryItem[] {
  const screen = kind === "projects" ? "project" : "experience-entry";
  if (kind === "projects") {
    return pr.projects.map((p) => ({ id: p.id, title: p.title, meta: firstLine(p.description) || (p.url ? projectLinkLabel(p.url) : ""), to: w.href(screen, { entry: p.id }) }));
  }
  return pr.experiences.map((x) => ({ id: x.id, title: x.role, meta: `${x.organisation} · ${formatPeriod(x.start, x.end)}`, to: w.href(screen, { entry: x.id }) }));
}

function ListInner({ kind, state }: { kind: EntrySectionId; state: string }) {
  const w = useWhere(state);
  const s = getStore(seedOf(state));
  const screen = kind === "projects" ? "project" : "experience-entry";
  return (
    <ProfileEntriesView
      kind={kind}
      state={loadOf(state)}
      entries={entryItems(w, kind, s.profile)}
      max={10}
      notFound={state === "not-found" || w.params.get("notfound") === "1"}
      back={w.backTarget ? w.backTarget : { label: "Profile", to: w.href("profile") }}
      addTo={w.href(screen, { entry: "new" })}
      onRetry={() => w.go(w.href(kind))}
    />
  );
}

function listPrototype(kind: EntrySectionId, states: readonly string[]) {
  return function ListPrototype() {
    const state = useViewState(states);
    return (
      <>
        <ListInner key={state} kind={kind} state={state} />
        <StateSwitcher states={states} />
      </>
    );
  };
}
export const ProjectsPrototype = listPrototype("projects", PROJECTS_STATES);
export const ExperienceListPrototype = listPrototype("experience", EXPERIENCE_LIST_STATES);

/* ── S4 / S6 Entry forms ─────────────────────────────────── */

const ENTRY_STATES = ["default", "new", "invalid", "saving", "save-error", "conflict", "gone", "limit", "remove-confirm", "removing", "leave", "long", "loading", "error"] as const;
export const PROJECT_STATES = ENTRY_STATES;
export const EXPERIENCE_ENTRY_STATES = ENTRY_STATES;

/** The seed a condition needs: `limit` needs ten entries, `long` long ones */
const entrySeed = (state: string): SeedName => (state === "limit" ? "ten" : state === "long" ? "long" : seedOf(state));

function useEntryWhere(kind: EntrySectionId, state: string) {
  const w = useWhere(state);
  const s = getStore(entrySeed(state));
  const wanted = w.params.get("entry");
  const isNew = state === "new" || state === "limit" || wanted === "new";
  const ids: string[] = (kind === "projects" ? s.profile.projects : s.profile.experiences).map((x) => x.id);
  const entryId = isNew ? undefined : (wanted && ids.includes(wanted) ? wanted : wanted ? undefined : ids[0]);
  const listScreen = kind === "projects" ? "projects" : "experience";
  const noun = ENTRY_NOUN[kind];
  // Cancel and the back link go to the list while the section has entries, else to where the student came from (contract)
  const back: BackTo = ids.length > 0 || !w.backTarget ? { label: noun.listTitle, to: w.href(listScreen) } : w.backTarget;
  // Save and Remove: the page that sent the student, else the list
  const after = w.backTarget ? w.backTarget.to : w.href(listScreen);
  const missing = !isNew && !entryId && state !== "loading" && state !== "error";
  useEffect(() => {
    if (missing) w.go(w.href(listScreen, { notfound: "1" }));
  });
  return { w, s, isNew, entryId, back, after };
}

function ProjectInner({ state }: { state: string }) {
  const { w, s, isNew, entryId, back, after } = useEntryWhere("projects", state);
  const e = s.profile.projects.find((x) => x.id === entryId);
  const fresh = emptyProject();
  const loaded: ProjectValues = e ? { id: e.id, title: e.title, description: e.description ?? "", url: e.url ?? "" } : fresh;
  const validate = (v: ProjectValues): Partial<Record<ProjectPart, string>> => {
    const errs = validateStudent({ ...toStudentValues(plain(s.profile)), projects: [v] });
    return Object.fromEntries(["title", "description", "url"].flatMap((k) => (errs[`projects.0.${k}` as keyof StudentErrors] ? [[k, errs[`projects.0.${k}` as keyof StudentErrors]]] : [])));
  };
  const f = useProtoForm<ProjectValues, Partial<Record<ProjectPart, string>>>({
    start: startOf(state),
    loaded,
    newer: { ...loaded, description: `${loaded.description}\nUpdated in another tab.`.trim() },
    dirtyPatch: isNew ? { title: "Study group matcher", description: "Matches first-year students into study groups by course and free hours." } : { description: `${loaded.description} Now with a weekly digest.` },
    invalidPatch: { title: "", url: "not a link" },
    validate,
    commit: (v, asNew) => {
      const item = { title: v.title.trim(), description: v.description.trim() || null, url: v.url.trim() ? (/^https?:\/\//i.test(v.url.trim()) ? v.url.trim() : `https://${v.url.trim()}`) : null };
      const list = s.profile.projects;
      const at = e && !asNew ? list.findIndex((x) => x.id === e.id) : -1;
      if (e && !asNew && at < 0) return "gone";
      if (at >= 0) list[at] = { ...list[at], ...item };
      else { if (list.length >= 10) return "limit"; list.push({ ...item, id: `p${s.nextId++}` }); }
      s.version += 1;
      return "ok";
    },
    remove: () => {
      const at = s.profile.projects.findIndex((x) => x.id === e?.id);
      if (at < 0) return "gone";
      s.profile.projects.splice(at, 1);
      s.version += 1;
      return "ok";
    },
    done: (kind) => w.go(kind === "cancel" ? back.to : after),
  });
  return (
    <ProfileEntryView
      kind="projects"
      mode={isNew ? "new" : "edit"}
      state={loadOf(state)}
      values={f.values}
      errors={f.errors}
      formAlert={f.alert}
      saving={f.saving}
      leaveOpen={f.leaveOpen}
      removeOpen={f.removeOpen}
      removing={f.removing}
      back={back}
      entryName={loaded.title || "This project"}
      onChange={f.onChange}
      onSave={f.onSave}
      onCancel={f.onCancel}
      onAskRemove={f.onAskRemove}
      onKeep={f.onKeep}
      onConfirmRemove={f.onConfirmRemove}
      onLeaveCancel={f.onLeaveCancel}
      onLeaveConfirm={f.onLeaveConfirm}
      onLoadLatest={f.onLoadLatest}
      onRetry={() => w.go(w.href("project", { entry: w.params.get("entry") ?? "p1" }))}
    />
  );
}

function ExperienceInner({ state }: { state: string }) {
  const { w, s, isNew, entryId, back, after } = useEntryWhere("experience", state);
  const e = s.profile.experiences.find((x) => x.id === entryId);
  const fresh = emptyExperience();
  const loaded: ExperienceValues = e ? toExperienceValues(e, e.id) : fresh;
  const validate = (v: ExperienceValues): Partial<Record<ExperiencePart, string>> => validateExperience(v);
  const f = useProtoForm<ExperienceValues, Partial<Record<ExperiencePart, string>>>({
    start: startOf(state),
    loaded,
    newer: { ...loaded, description: `${loaded.description}\nUpdated in another tab.`.trim() },
    dirtyPatch: isNew
      ? { role: "Python tutor", organisation: "Code Club", kind: "volunteering", startMonth: "10", startYear: "2026", current: true }
      : { description: `${loaded.description}\n- Presented the results to the team`.trim() },
    invalidPatch: { role: "", endMonth: "03", endYear: "2020", current: false },
    validate,
    commit: (v, asNew) => {
      const item = toExperienceIn(v) as Omit<ProtoProfile["experiences"][number], "id">;
      const list = s.profile.experiences;
      const at = e && !asNew ? list.findIndex((x) => x.id === e.id) : -1;
      if (e && !asNew && at < 0) return "gone";
      if (at >= 0) list[at] = { ...item, id: list[at].id };
      else { if (list.length >= 10) return "limit"; list.push({ ...item, id: `x${s.nextId++}` }); }
      s.profile.experiences = sortExperiences(list);
      s.version += 1;
      return "ok";
    },
    remove: () => {
      const at = s.profile.experiences.findIndex((x) => x.id === e?.id);
      if (at < 0) return "gone";
      s.profile.experiences.splice(at, 1);
      s.version += 1;
      return "ok";
    },
    done: (kind) => w.go(kind === "cancel" ? back.to : after),
  });
  return (
    <ProfileEntryView
      kind="experience"
      mode={isNew ? "new" : "edit"}
      state={loadOf(state)}
      values={f.values}
      errors={f.errors}
      formAlert={f.alert}
      saving={f.saving}
      leaveOpen={f.leaveOpen}
      removeOpen={f.removeOpen}
      removing={f.removing}
      back={back}
      entryName={loaded.role ? `${loaded.role}, ${loaded.organisation}` : "This entry"}
      onChange={f.onChange}
      onSave={f.onSave}
      onCancel={f.onCancel}
      onAskRemove={f.onAskRemove}
      onKeep={f.onKeep}
      onConfirmRemove={f.onConfirmRemove}
      onLeaveCancel={f.onLeaveCancel}
      onLeaveConfirm={f.onLeaveConfirm}
      onLoadLatest={f.onLoadLatest}
      onRetry={() => w.go(w.href("experience-entry", { entry: w.params.get("entry") ?? "x1" }))}
    />
  );
}

export function ProjectPrototype() {
  const state = useViewState(PROJECT_STATES);
  return (
    <>
      <ProjectInner key={state} state={state} />
      <StateSwitcher states={PROJECT_STATES} />
    </>
  );
}

export function ExperienceEntryPrototype() {
  const state = useViewState(EXPERIENCE_ENTRY_STATES);
  return (
    <>
      <ExperienceInner key={state} state={state} />
      <StateSwitcher states={EXPERIENCE_ENTRY_STATES} />
    </>
  );
}
