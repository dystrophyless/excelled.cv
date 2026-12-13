import type { AnalysisSection } from "@/features/profile-analysis/model";
import { ANALYSIS_PATH, CAREER_PATH } from "@/features/profile-analysis/returnTo";

/*
 * 016 Edit the profile by section: the seven sections, their names, the entry nouns, and (pure functions, no React) the addresses and
 * return rules of specs/016-profile-section-edit/contracts/edit-routes.md.
 */

export type SectionId = "about-you" | "studies" | "looking-for" | "experience" | "projects" | "languages" | "contacts";
/** The five sections edited as one short form (the other two list their entries). */
export type FormSectionId = Exclude<SectionId, "experience" | "projects">;
export type EntrySectionId = Extract<SectionId, "experience" | "projects">;

export const SECTIONS: { id: SectionId; title: string }[] = [
  { id: "about-you", title: "About you" },
  { id: "studies", title: "Studies" },
  { id: "looking-for", title: "Looking for" },
  { id: "experience", title: "Work experience" },
  { id: "projects", title: "Projects" },
  { id: "languages", title: "Languages" },
  { id: "contacts", title: "Contacts" },
];

export const sectionTitle = (id: SectionId) => SECTIONS.find((s) => s.id === id)!.title;

/** What each entry list calls its entries (button labels, dialogs, toasts). */
export const ENTRY_NOUN = {
  projects: { one: "project", many: "projects", add: "Add project", listTitle: "Projects", removed: "Project removed", limit: "You already have 10 projects" },
  experience: {
    one: "work experience entry", many: "work experience", add: "Add work experience", listTitle: "Work experience", removed: "Work experience removed",
    limit: "You already have 10 work experience entries",
  },
} as const;

/** An entry of a list screen: what makes it recognisable at a glance. */
export type EntryItem = { id: string; title: string; meta: string; to: string };

/* ── Addresses ───────────────────────────────────────────── */

export const PROFILE_PATH = "/app/profile";
export const EDIT_BASE = "/app/profile/edit";

/** A throwaway base for resolving relative addresses; only the path, query and hash of the result are ever used. */
const HERE = "http://novio.local";

const withQuery = (path: string, back: string | null | undefined, hash?: string) =>
  `${path}${back ? `?back=${encodeURIComponent(back)}` : ""}${hash ? `#${hash}` : ""}`;

/** `/app/profile/edit/<section>` (the form, or the list of an entry section); `back` stays in the address, `hash` names a field inside. */
export const sectionAddress = (id: SectionId, opts: { back?: string | null; hash?: string } = {}) =>
  withQuery(`${EDIT_BASE}/${id}`, opts.back, opts.hash);

/** `/app/profile/edit/<projects|experience>/<id | new>` */
export const entryAddress = (kind: EntrySectionId, entry: number | string | "new", opts: { back?: string | null } = {}) =>
  withQuery(`${EDIT_BASE}/${kind}/${entry}`, opts.back);

/** Is this a section name (a path segment under `/app/profile/edit`)? */
export const isSectionId = (value: string | undefined): value is SectionId => SECTIONS.some((s) => s.id === value);

/**
 * The old long form's address (`/app/profile/edit#<anchor>?back=`) in the new addresses (contracts/edit-routes.md, "Old links").
 * `back` is carried as it came; the destination judges it. Anything not in the table opens My profile.
 */
const OLD_ANCHOR: Record<string, { id: SectionId; hash?: string }> = {
  "about-you": { id: "about-you" },
  city: { id: "about-you", hash: "city" },
  about: { id: "about-you", hash: "about" },
  studies: { id: "studies" },
  gpa: { id: "studies", hash: "gpa" },
  "looking-for": { id: "looking-for" },
  experience: { id: "experience" },
  projects: { id: "projects" },
  languages: { id: "languages" },
  contacts: { id: "contacts" },
};

export function oldEditTarget(search: string, hash: string): string {
  const old = Object.prototype.hasOwnProperty.call(OLD_ANCHOR, hash.replace(/^#/, "")) ? OLD_ANCHOR[hash.replace(/^#/, "")] : undefined;
  if (!old) return PROFILE_PATH;
  return withQuery(`${EDIT_BASE}/${old.id}`, new URLSearchParams(search).get("back"), old.hash);
}

/* ── Where the student came from (`?back=`) ──────────────── */

/**
 * The return paths edit pages accept: the analysis page and Career (with their query), and exactly My profile (what its "Add" actions
 * send). Same origin only; a hash is never kept, and an `edited` already in the query is dropped (only a saved change sets it).
 * The Skills page keeps `validBack` of the analysis feature, which does not know My profile.
 */
export function acceptedBack(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  if (url.pathname === PROFILE_PATH) return PROFILE_PATH;
  if (url.pathname !== ANALYSIS_PATH && url.pathname !== CAREER_PATH) return null;
  url.searchParams.delete("edited");
  return url.pathname + url.search;
}

/** The back link's label: "Profile" (no `back`, or My profile) · "Profile analysis" · "Career". */
export function backLabel(back: string | null | undefined): string {
  if (!back) return "Profile";
  const path = new URL(back, HERE).pathname;
  return path === CAREER_PATH ? "Career" : path === ANALYSIS_PATH ? "Profile analysis" : "Profile";
}

/** The `edited` value of a section: the analysis's own name for it (`about-you` → `about`); Contacts has none. */
export const ANALYSIS_NAME: Record<SectionId, AnalysisSection | null> = {
  "about-you": "about",
  studies: "studies",
  "looking-for": "looking_for",
  experience: "experience",
  projects: "projects",
  languages: "languages",
  contacts: null,
};

/** `back` with `edited=<section>`, only for an analysis return with a `step`. */
function marked(back: string, section: SectionId): string {
  const url = new URL(back, HERE);
  const name = ANALYSIS_NAME[section];
  if (name && url.pathname === ANALYSIS_PATH && url.searchParams.has("step")) url.searchParams.set("edited", name);
  return url.pathname + url.search;
}

/* ── Where each action goes ──────────────────────────────── */

/** Save with a stored change, or a removal: `back` (+ `edited`), else `fallback` (My profile for a section, the list for an entry). */
export const returnAfterChange = (back: string | null, section: SectionId, fallback: string) => (back ? marked(back, section) : fallback);

/** Save without changes: `back` without the mark, else `fallback`. */
export const returnUnchanged = (back: string | null, fallback: string) => back ?? fallback;

/** Cancel in a section: `back`, else My profile. */
export const returnOnCancel = (back: string | null) => back ?? PROFILE_PATH;

/** Cancel in an entry: the list while the section has entries, else `back`, else My profile. */
export const returnOnEntryCancel = (kind: EntrySectionId, back: string | null, hasEntries: boolean) =>
  hasEntries ? sectionAddress(kind, { back }) : back ?? PROFILE_PATH;

/** An entry "gone", or a list's own back link: "Back to projects" always opens the list. */
export const returnToList = (kind: EntrySectionId, back: string | null) => sectionAddress(kind, { back });
