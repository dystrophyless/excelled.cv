import type { AnalysisSection } from "./model";

/* The round trip between the analysis page, the profile edit pages and Skills (research R12). Everything is built and read with URL APIs. */

export const ANALYSIS_PATH = "/app/profile/analysis";
export const PROFILE_PATH = "/app/profile";
export const EDIT_PATH = "/app/profile/edit";
export const SKILLS_PATH = "/app/profile/skills";
export const CAREER_PATH = "/app/career";
export const ANALYSIS_SIGN_IN = "/sign-in?next=%2Fapp%2Fprofile%2Fanalysis";

const ORIGIN = () => window.location.origin;

/** The path a step returns to: `/app/profile/analysis?step=<id>&made=<epoch ms>`. */
export function stepReturn(stepId: string, madeAt: string): string {
  const url = new URL(ANALYSIS_PATH, ORIGIN());
  url.searchParams.set("step", stepId);
  url.searchParams.set("made", String(Date.parse(madeAt)));
  return url.pathname + url.search;
}

/** The path a requirement row or a field note returns to: `/app/profile/analysis?focus=<source>` (no made_at: no "edited" marker). */
export function focusReturn(source: string): string {
  const url = new URL(ANALYSIS_PATH, ORIGIN());
  url.searchParams.set("focus", source);
  return url.pathname + url.search;
}

/** Where an analysis section is edited: the page under `/app/profile/edit` and the field inside it (016). */
const SECTION_PAGE: Record<AnalysisSection, { page: string; hash?: string }> = {
  about: { page: "about-you", hash: "about" },
  studies: { page: "studies" },
  looking_for: { page: "looking-for" },
  experience: { page: "experience" },
  projects: { page: "projects" },
  languages: { page: "languages" },
};

/**
 * The page that fixes a step: `/app/profile/edit/<section>?back=<return>`. `back` is the analysis path, with a step context when
 * there is one. A step without a section opens My profile.
 */
export function editUrl(section: AnalysisSection | null | undefined, back: string): string {
  if (!section) return PROFILE_PATH;
  const { page, hash } = SECTION_PAGE[section];
  const url = new URL(`${EDIT_PATH}/${page}`, ORIGIN());
  url.searchParams.set("back", back);
  if (hash) url.hash = hash;
  return url.pathname + url.search + url.hash;
}

/** Skills for a step (`add`) or for the incomplete state (no `add`). */
export function skillsUrl(back: string, add?: string): string {
  const url = new URL(SKILLS_PATH, ORIGIN());
  if (add) url.searchParams.set("add", add);
  url.searchParams.set("back", back);
  return url.pathname + url.search;
}

/**
 * `back` is used only when, parsed against the app origin, it is same-origin with the exact path of the analysis page or of
 * Career (013, which Add a project / Add skills return to). Anything else is ignored (the page's normal back link is used). Returns the path with its query, never a hash.
 */
export function validBack(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw, ORIGIN());
  } catch {
    return null;
  }
  if (url.origin !== ORIGIN() || url.pathname !== ANALYSIS_PATH && url.pathname !== CAREER_PATH) return null;
  return url.pathname + url.search;
}

/** The back link's label for a valid `back`: "Career" or "Profile analysis". */
export const backLabelOf = (back: string): string => (new URL(back, ORIGIN()).pathname === CAREER_PATH ? "Career" : "Profile analysis");

export const isSection = (value: string | null): value is AnalysisSection =>
  value !== null && Object.prototype.hasOwnProperty.call(SECTION_PAGE, value);

/* ── "edited" markers: sessionStorage, keyed by account and the analysis's made_at (research R10) ── */

const editedKey = (accountId: number, madeAt: string) => `novio:analysis-edited:${accountId}:${Date.parse(madeAt)}`;

export function readEdited(accountId: number | undefined, madeAt: string | undefined): AnalysisSection[] {
  if (accountId === undefined || !madeAt) return [];
  try {
    const raw: unknown = JSON.parse(window.sessionStorage.getItem(editedKey(accountId, madeAt)) ?? "[]");
    return Array.isArray(raw) ? raw.filter((s): s is AnalysisSection => typeof s === "string" && isSection(s)) : [];
  } catch {
    return [];
  }
}

export function addEdited(accountId: number, madeAt: string, section: AnalysisSection): AnalysisSection[] {
  const next = [...new Set([...readEdited(accountId, madeAt), section])];
  try {
    window.sessionStorage.setItem(editedKey(accountId, madeAt), JSON.stringify(next));
  } catch {
    /* storage unavailable: the marker lasts for this page only */
  }
  return next;
}
