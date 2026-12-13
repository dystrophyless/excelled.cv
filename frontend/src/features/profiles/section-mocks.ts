import { STUDENT } from "./mocks";
import { EXPERIENCES, TEN_EXPERIENCES } from "./experience-mocks";
import { sortExperiences, type StudentExperience } from "./experience";
import type { StudentLanguage, StudentProfile, StudentProject } from "./model";

/*
 * Invented data for the 016 prototype (Maya, the 003 student; "today" is December 2026). Entries carry an `id` here, as the
 * student's own profile answer will after 016: the prototype's "server" looks entries up by it.
 */

export type WithId<T> = T & { id: string };
export type ProtoProfile = Omit<StudentProfile, "projects" | "experiences"> & { projects: WithId<StudentProject>[]; experiences: WithId<StudentExperience>[] };

const withIds = <T>(prefix: string, list: T[]): WithId<T>[] => list.map((x, i) => ({ ...x, id: `${prefix}${i + 1}` }));

const TEN_PROJECTS: StudentProject[] = [
  ...STUDENT.projects,
  { title: "Library API", description: "REST API for the faculty library: books, loans and reminders. FastAPI + PostgreSQL.", url: "https://github.com/maya-akh/library-api" },
  { title: "Budget tracker app", description: "A small web app that splits a student budget into weekly envelopes.", url: null },
  { title: "Chess clock for Android", description: "Course project: a two-player clock with increments and sound.", url: "https://github.com/maya-akh/chess-clock" },
  { title: "Weather station logger", description: "A Raspberry Pi logs temperature and humidity every ten minutes and draws a daily chart.", url: null },
  { title: "Study group matcher", description: "Matches first-year students into study groups by course and free hours.", url: null },
  { title: "Recipe scaler CLI", description: null, url: "https://github.com/maya-akh/recipe-scaler" },
  { title: "Bus arrival board", description: "Shows the next three buses at the campus stop from the city's open data feed.", url: null },
  { title: "Open-source notes", description: null, url: "https://github.com/maya-akh/notes" },
];

const LONG_PROJECTS: StudentProject[] = [
  {
    title: "Regional public transport reliability dashboard with a daily summary, delay heat map and weekly digest for city administrations",
    description:
      "Collects arrival data from 14 open feeds and compares it with the timetable.\n\nWhat I built:\n- a parser for each feed's format\n- a daily summary and a weekly digest\n- a heat map of delays by hour and stop\n\nNext: alerts for lines that are late three days in a row.",
    url: "https://github.com/maya-akh/transport-reliability/tree/main/docs/architecture/overview?ref=portfolio#deployment",
  },
  STUDENT.projects[0],
  STUDENT.projects[1],
];

const LONG_EXPERIENCES: StudentExperience[] = sortExperiences([
  {
    role: "Junior researcher in public budget analysis and regional policy evaluation", organisation: "Institute for Regional Development of the Eurasia Steppe National University",
    kind: "job", start: "2025-02", end: null,
    description: "I maintain the institute's open budget database and prepare quarterly briefs for regional administrations.\n\nWhat I do:\n- clean and merge spreadsheets from 14 regions\n- review other researchers' queries\n- present findings to non-specialists",
  },
  ...EXPERIENCES.slice(1),
]);

const TEN_LANGUAGES: StudentLanguage[] = [
  ...STUDENT.languages,
  { language: "Turkish", level: "basic" }, { language: "German", level: "basic" }, { language: "French", level: "basic" },
  { language: "Korean", level: "basic" }, { language: "Chinese", level: "basic" }, { language: "Arabic", level: "basic" }, { language: "Spanish", level: "basic" },
];

const NO_CONTACTS = { phone: null, whatsapp: null, telegram: null, linkedinUrl: null, githubUrl: null, websiteUrl: null };

const build = (p: StudentProfile, projects: StudentProject[], experiences: StudentExperience[]): ProtoProfile => ({
  ...p, projects: withIds("p", projects), experiences: withIds("x", experiences),
});

/** The seed of every data state: `default` is Maya with two projects and three experiences. */
export const SEEDS = {
  default: () => build(STUDENT, STUDENT.projects, EXPERIENCES),
  empty: () => build({ ...STUDENT, city: null, about: null, gpa: null, contacts: NO_CONTACTS, languages: [] }, [], []),
  one: () => build(STUDENT, [STUDENT.projects[0]], [EXPERIENCES[0]]),
  ten: () => build({ ...STUDENT, languages: TEN_LANGUAGES }, TEN_PROJECTS, TEN_EXPERIENCES),
  long: () => build(
    {
      ...STUDENT,
      about: "Third-year CS student who likes building APIs.\nI interned at a local startup last summer and ship side projects in Python.\n\nWhat I am looking for:\n- a backend internship from June 2027\n- a team that reviews code\n- mentoring on testing and deployment",
      lookingForFields: ["backend", "data_engineering", "devops"],
      languages: TEN_LANGUAGES,
    },
    LONG_PROJECTS,
    LONG_EXPERIENCES,
  ),
};
export type SeedName = keyof typeof SEEDS;
export const SEED_NAMES = Object.keys(SEEDS) as SeedName[];
