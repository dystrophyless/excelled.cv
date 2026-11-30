import type { AnalysisData, AnalysisRun, AnalysisSection, ProfileAnalysis } from "./model";

/*
 * Invented data for the 008 prototype. The student is Maya (003 mocks): Backend and Data Engineering, 6 saved skills.
 * The analysis was made on 2 Dec 2026, 14:05 in Almaty. Reasons speak about the profile, never about "most teams" or demand.
 */

export const MADE_AT = "2026-12-02T09:05:00Z";
export const RESETS_AT = "2026-12-03T04:40:00Z";

export const RUN_IDLE: AnalysisRun = { available: true, running: null, last: null, remaining: 4, resetsAt: null };

export const ANALYSIS: ProfileAnalysis = {
  madeAt: MADE_AT,
  outOfDate: false,
  hidden: [],
  notes: [
    { field: "backend", shown: "A Telegram bot with about 900 users, built with Python, FastAPI and PostgreSQL", missing: "None of your projects says how it runs on a server (for example with Docker)" },
    { field: "data_engineering", shown: "You list SQL and PostgreSQL, and your bot keeps its data in PostgreSQL", missing: "No project that collects data and moves it somewhere on a schedule" },
  ],
  improvements: [
    {
      id: "p1", kind: "profile", section: "projects",
      title: "Add a result to your air quality dashboard",
      reason: "It says what the project does, not how well. One number, such as how many sensors it reads, shows the result.",
    },
    {
      id: "p2", kind: "profile", section: "about",
      title: "Say in About what you build with",
      reason: "Your About says you build APIs but not with what. One line naming Python, FastAPI and PostgreSQL tells a reader.",
    },
    {
      id: "s1", kind: "skill", skill: "Docker",
      title: "Docker isn't listed in your skills",
      reason: "Your bot runs on a server, but nothing says how you put it there. If you've used Docker for that, list it; if not, it's a next step for Backend.",
    },
    // a duplicate the model sometimes writes: the page shows it once
    { id: "s1b", kind: "skill", skill: "docker", title: "Learn Docker", reason: "Docker packs an app so it runs the same on any server." },
    {
      id: "s2", kind: "skill", skill: "Apache Airflow",
      title: "Apache Airflow isn't listed in your skills",
      reason: "None of your projects collects or moves data on a schedule. Airflow is a tool for that, used in Data Engineering.",
    },
  ],
  strengths: [
    { title: "A project with real users", reason: "Your timetable bot serves about 900 students, so your profile shows something people actually use." },
    { title: "Python, FastAPI and PostgreSQL in one project", reason: "Your bot uses three of the skills you list, so a reader sees you've used them, not just listed them." },
    { title: "Steady results in Computer Science", reason: "A 3.45 GPA in your third year." },
  ],
};

export type Changes = { added: string[]; edited: AnalysisSection[] };

/**
 * The prototype's "AI": a new analysis that reflects only what the student changed since the last one.
 * A listed skill or an edited section closes its step and becomes evidence; nothing else moves.
 */
export function regenerate(base: ProfileAnalysis, ch: Changes, madeAt: string): ProfileAnalysis {
  const added = (s: string) => ch.added.some((a) => a.toLowerCase() === s.toLowerCase());
  const improvements = base.improvements.filter((i) => !(i.skill && added(i.skill)) && !(i.section && ch.edited.includes(i.section)));
  const strengths = [
    ...ch.edited.includes("projects") ? [{ title: "Your dashboard shows a result", reason: "Your air quality dashboard now says what it achieved." }] : [],
    ...ch.edited.includes("about") ? [{ title: "About says what you build with", reason: "Your About now names the languages and tools you use." }] : [],
    ...ch.added.map((s) => ({ title: `${s} listed`, reason: `Your skills now include ${s}. Show it in a project to back it up.` })),
    ...base.strengths,
  ].slice(0, 5);
  const notes = base.notes.map((n) => {
    // listing a skill is not proof of using it: the minus changes, it does not disappear
    if (n.field === "backend" && added("Docker")) return { ...n, missing: "Docker is in your skills, but no project says how it runs on a server" };
    if (n.field === "data_engineering" && added("Apache Airflow")) return { ...n, shown: "You list SQL, PostgreSQL and Apache Airflow" };
    return n;
  });
  return { ...base, madeAt, outOfDate: false, hidden: [], improvements, strengths, notes };
}

/** No field chosen: no readout; general feedback stays. */
export const ANALYSIS_NO_FIELDS: ProfileAnalysis = {
  ...ANALYSIS,
  notes: [],
  improvements: [
    { id: "f1", kind: "profile", section: "looking_for", title: "Choose the fields you're looking for", reason: "With a field chosen, the analysis can say what your profile shows for it." },
    ANALYSIS.improvements[0],
    ANALYSIS.improvements[2],
  ],
};

/** Only one finding survives the filters: the page shows one, not three padded ones. */
export const ANALYSIS_FEW: ProfileAnalysis = { ...ANALYSIS, improvements: [ANALYSIS.improvements[1]], strengths: ANALYSIS.strengths.slice(0, 1) };

/** A field with neither line: the fixed hint and Edit projects (round 13). */
export const ANALYSIS_EMPTY_NOTE: ProfileAnalysis = {
  ...ANALYSIS,
  notes: [ANALYSIS.notes[0], { field: "data_engineering", shown: null, missing: null }],
};

const fit =(base: string, n: number) => (base + " ").repeat(Math.ceil(n / (base.length + 1))).slice(0, n).trimEnd();

/** Every text at the proposed limits: note 100, title 60, reason 160; 3 fields, 5 steps, 5 strengths. */
export const ANALYSIS_LONG: ProfileAnalysis = {
  ...ANALYSIS,
  notes: ["backend", "data_engineering", "data_science"].map((field) => ({
    field,
    shown: "A Telegram bot with about 900 users, built with Python, FastAPI and PostgreSQL",
    missing: "None of your projects says how it is tested or how it runs on a server for users",
  })),
  improvements: [
    ...(["projects", "about", "languages"] as const).map((section, i) => ({
      id: `lp${i}`, kind: "profile" as const, section,
      title: fit("Describe what your timetable bot achieved for its 900 users", 60),
      reason: fit("It says what the project does, not how well. One number, such as how fast it answers or how many students use it each week, shows the result clearly.", 160),
    })),
    ...["Continuous integration and delivery", "Распределённые системы"].map((skill, i) => ({
      id: `ls${i}`, kind: "skill" as const, skill,
      title: fit(`${skill} isn't listed in your skills`, 60),
      reason: fit("None of your projects shows it. If you have used it, list it in Skills; if not, it is a next step for the fields you chose on your profile.", 160),
    })),
  ],
  strengths: Array.from({ length: 5 }, () => ({
    title: fit("A project with real users that you keep running all year", 60),
    reason: fit("Your timetable bot serves about 900 students and changes with the university's schedule format, so your profile shows something people use.", 160),
  })),
};

export const data = (over: Partial<AnalysisData> = {}): AnalysisData => ({
  complete: true,
  skillsCount: 6,
  projectsCount: 2,
  hasSaved: false,
  fields: ["backend", "data_engineering"],
  analysis: null,
  run: RUN_IDLE,
  now: new Date().toISOString(),
  ...over,
});
