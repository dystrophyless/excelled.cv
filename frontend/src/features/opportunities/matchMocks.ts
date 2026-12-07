import { STUDENT_SKILLS } from "@/mocks/data";
import type { OpportunityDetail, OpportunityItem, OpportunityMatch } from "./model";
import { detailOf } from "./mocks";

/*
 * Mock data for the 010-opportunity-matching prototype. The student knows Python, FastAPI, SQL, Git, PostgreSQL and English
 * and is looking for Backend and Data engineering. The percent is the real formula (spec FR-004), so the numbers add up.
 * AI reasons are written by hand, as a checked review would return them, for a few opportunities only; the rest get the
 * skill-based sentence the server builds.
 */

export const LOOKING_FOR = ["backend", "data_engineering"];
export const SKILLS_PATH = "/prototypes/003-profiles/profile";
export const BASE = "/prototypes/010-opportunity-matching";
export const LIST_PATH = `${BASE}/list`;
export const DETAILS_PATH = `${BASE}/details`;

/** Checked AI reasons for the student's ten best matches — one source for the matches page and the details (010). */
export const AI_REASONS: Record<string, string> = {
  o10: "Your Library API project is built with FastAPI and Python, the two skills this role asks for.",
  o8: "Your Library API stores its data in PostgreSQL, and Python and SQL are on your profile too.",
  o1: "Your Library API project used Python, FastAPI and SQL; Docker is required and not on your profile.",
  o5: "Python, SQL and English are on your profile; the team writes its automated tests in Python.",
  o20: "Python and English are on your profile; Statistics is required and not on your profile.",
  o14: "Git and Python are on your profile; Linux and Docker are required and not on your profile.",
  o17: "SQL and Git are on your profile, but the role is built on Java and Spring, which are not.",
  o21: "SQL and Python are on your profile; Excel and Power BI are required and not on your profile.",
  o23: "SQL, Python and English are on your profile; Excel and Statistics are required and not.",
  o9: "Git is on your profile; the role is iOS development in Swift, which is not on your profile.",
};

export function matchOf(o: Pick<OpportunityItem, "id" | "requiredSkills" | "niceSkills" | "field">, opts: { skills?: string[]; reason?: boolean } = {}): OpportunityMatch {
  const skills = opts.skills ?? STUDENT_SKILLS;
  const none = { percent: null, fieldMatch: false, required: null, nice: null, reason: null };
  if (!skills.length) return { status: "no_skills", ...none };
  if (!o.requiredSkills.length && !o.niceSkills.length) return { status: "not_enough_data", ...none };
  const owned = new Set(skills.map((s) => s.toLowerCase()));
  const split = (list: string[]) => ({ have: list.filter((s) => owned.has(s.toLowerCase())), lack: list.filter((s) => !owned.has(s.toLowerCase())) });
  const required = split(o.requiredSkills);
  const nice = split(o.niceSkills);
  const share = (x: { have: string[]; lack: string[] }) => x.have.length / (x.have.length + x.lack.length);
  // FR-004: 70 / 20 / 10; when one skill part is empty its points go to the other
  const rPoints = o.niceSkills.length ? 70 : 90;
  const nPoints = o.requiredSkills.length ? 20 : 90;
  const fieldMatch = LOOKING_FOR.includes(o.field);
  const raw = (o.requiredSkills.length ? rPoints * share(required) : 0) + (o.niceSkills.length ? nPoints * share(nice) : 0) + (fieldMatch ? 10 : 0);
  return { status: "scored", percent: Math.round(raw), fieldMatch, required, nice, reason: opts.reason === false ? null : (AI_REASONS[o.id] ?? null) };
}

/** All opportunities with a match (no AI reason: the catalogue does not carry it). */
export function withMatch(items: OpportunityItem[], skills = STUDENT_SKILLS): OpportunityItem[] {
  return items.map((o) => ({ ...o, match: matchOf(o, { skills, reason: false }) }));
}

const list = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The sentence the server builds from skills when no AI reason is ready. */
export function skillReason(m: OpportunityMatch): string {
  const have = m.required?.have ?? [];
  const lack = m.required?.lack ?? [];
  if (!have.length) return `${list(m.nice?.have ?? [])} on your profile ${m.nice?.have.length === 1 ? "is" : "are"} listed as nice to have.`;
  return lack.length
    ? `${list(have)} ${have.length === 1 ? "is" : "are"} on your profile; ${list(lack)} ${lack.length === 1 ? "is" : "are"} not.`
    : `All required skills are on your profile: ${list(have)}.`;
}

export type DetailsSetup = "default" | "skills-only" | "zero" | "optional-only" | "no-skills" | "not-enough-data";

/** Details of one opportunity with its match. `default` has an AI reason; the others show the other cases of the breakdown. */
export function matchDetail(id: string, setup: DetailsSetup = "default"): OpportunityDetail | undefined {
  const d = detailOf(id);
  if (!d) return undefined;
  if (setup === "not-enough-data") return { ...d, requiredSkills: [], niceSkills: [], match: matchOf({ ...d, requiredSkills: [], niceSkills: [] }) };
  if (setup === "no-skills") return { ...d, match: matchOf(d, { skills: [] }) };
  if (setup === "optional-only") {
    const alt = { ...d, requiredSkills: [], niceSkills: ["Python", "Statistics", "Excel"] };
    return { ...alt, match: matchOf(alt, { reason: false }) };
  }
  return { ...d, match: matchOf(d, { reason: setup === "default" }) };
}
