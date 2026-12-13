import { matchOf } from "@/features/opportunities/matchMocks";
import { CATALOG, detailOf } from "@/features/opportunities/mocks";
import type {
  Answers, CareerData, CareerResult, Direction, Evidence, EvidenceSource, Kind, OpeningItem, Openings, OpeningsField, RunInfo, Stale,
} from "./model";

/*
 * Invented data for the 013 career prototype v2. Seven invented students; the result depends on who they are and what they pick:
 *   Timur   — Software Engineering, 4th year, builds software but picked Design and Plan products (career changer).
 *   Dana    — Computer Science, 3rd year, full backend profile; "looking for" Backend.
 *   Aibek   — Information Systems, 1st year, nothing but the studies (thin IT profile).
 *   Madina  — Accounting and Audit, 4th year; Excel, 1C.
 *   Aruzhan — Medicine, 5th year; volunteered at a marathon first-aid post.
 *   Zarina  — Philology, 3rd year; translated subtitles, edited the faculty newspaper.
 *   Dias    — Tourism, 2nd year, studies only and no link to any direction.
 * Postings are the 004 mocks (invented companies); the percent is the 010 formula for the student's skills (none = no percent,
 * under 25% = no percent). The "server" is buildResult: picks decide the "You picked" lines, the why sentence and the order.
 */

export const BASE = "/prototypes/013-career-v2";
export const CAREER_PATH = `${BASE}/career`;
export const DETAILS_PATH = `${BASE}/details`;
const back = encodeURIComponent(CAREER_PATH);
/** Edit links use the allowlisted `?back=` pattern of 008 */
export const SKILLS_HREF = `/prototypes/007-cv-skills/skills?back=${back}`;
export const PROJECTS_HREF = `/prototypes/016-profile-section-edit/projects?back=career`;
export const fieldHref = (value: string) => `/prototypes/004-student-opportunities/list?field=${value}`;

export const MADE_AT = "2026-11-20T09:05:00Z";
export const RESETS_AT = "2026-11-25T04:40:00Z";

/* ── The 12 tiles (labels name an activity a non-IT student recognises) ─────────────────────────────── */

const k = (id: string, label: string, description: string, icon: Kind["icon"]): Kind => ({ id, label, description, icon });
export const KINDS: Kind[] = [
  k("build-software", "Write code", "Websites, apps and the services behind them", "industryIt"),
  k("design", "Design screens and visuals", "App screens, logos, posters", "industryOther"),
  k("data", "Work with data", "Tables, charts, finding patterns in numbers", "analytics"),
  k("quality", "Test software", "Try apps and catch bugs before users do", "success"),
  k("systems", "Run computers and networks", "Servers, cloud, office IT, security", "settings"),
  k("product", "Plan products and projects", "Talk to users, write requirements, keep a team on schedule", "pipeline"),
  k("money", "Count and manage money", "Accounting, budgets, investments, prices and markets", "salary"),
  k("customers", "Sell and promote", "Ads, social media, finding clients", "postVacancy"),
  k("people", "Hire and teach people", "Recruiting, teaching, helping newcomers", "candidates"),
  k("engineering", "Build and move real things", "Machines, buildings, power, oil and gas, deliveries", "industryManufacturing"),
  k("words", "Write, translate, draft contracts", "Articles, translation, legal documents", "language"),
  k("health", "Treat patients", "Diagnose, treat and look after people", "industryHealthcare"),
];
const kindLabel = (id: string) => KINDS.find((x) => x.id === id)!.label;

/* ── Openings ───────────────────────────────────────────────────────────────────────────────────────── */

const label = (list: { value: string; label: string }[], v: string | null) => list.find((x) => x.value === v)?.label ?? "";

/** 014: invented non-IT postings (the 004 mocks are all IT); the percent is fixed, as the 010 formula needs their skills too */
const NON_IT_OPENINGS: Record<string, OpeningItem> = {
  f1: { id: "f1", title: "Junior accountant", company: "Tengri Audit", typeLabel: "Full-time", percent: 62 },
  f2: { id: "f2", title: "Audit assistant", company: "Tengri Audit", typeLabel: "Internship", percent: 48 },
  f3: { id: "f3", title: "Accounts payable trainee", company: "Steppe Retail", typeLabel: "Internship", percent: null },
  m1: { id: "m1", title: "Social media and content intern", company: "Sanat Media Group", typeLabel: "Internship", percent: 55 },
  e1: { id: "e1", title: "Junior design engineer", company: "Qazaq Machinery", typeLabel: "Full-time", percent: 41 },
  e2: { id: "e2", title: "Production engineer trainee", company: "Qazaq Machinery", typeLabel: "Internship", percent: null },
};

function opening(id: string, skills: string[]): OpeningItem {
  if (NON_IT_OPENINGS[id]) return NON_IT_OPENINGS[id];
  const d = detailOf(id)!;
  return { id, title: d.title, company: d.company.name, typeLabel: label(CATALOG.types, d.type), percent: matchOf(d, { skills, reason: false }).percent };
}
/** Below the 010 threshold (25%) the row shows no percent, never "0%"; the order still follows the score */
const MIN_PERCENT = 25;
const top3 = (ids: string[], skills: string[]) =>
  ids.map((i) => opening(i, skills)).sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0)).slice(0, 3)
    .map((o) => (o.percent !== null && o.percent < MIN_PERCENT ? { ...o, percent: null } : o));

const NON_IT_FIELDS = new Set(["finance", "marketing", "sales", "hr", "logistics", "project_management", "engineering", "education", "healthcare", "law", "media", "graphic_design", "translation"]);
const fieldOf = (field: [string, string]): OpeningsField => ({
  value: field[0], label: field[1], group: field[0] === "other" ? "other" : NON_IT_FIELDS.has(field[0]) ? "non_it" : "it",
});
/** [] = the field has nothing open right now. 014: every direction has a field, so there is no "no listings" state */
const openings = (field: [string, string], ids: string[], skills: string[]): Openings =>
  ids.length === 0
    ? { state: "none_now", field: fieldOf(field) }
    : { state: "listed", field: fieldOf(field), items: top3(ids, skills) };

/* ── Directions ─────────────────────────────────────────────────────────────────────────────────────── */

/** A why sentence and the sources it relies on (`why_support`): when one of them changed, the sentence is hidden */
type Why = { text: string; uses: EvidenceSource[] };
const why = (text: string, ...uses: EvidenceSource[]): Why => ({ text, uses });

type Item = {
  id: string; name: string; summary: string; kind: string; field: [string, string]; split?: boolean;
  /** posting ids; [] = none open now */
  open: string[];
  /** profile evidence, without the picked line (that one is made from the answers) */
  evidence: Evidence[];
  /** the sentence when the kind is picked / when it is not (null = none) */
  picked: Why | null;
  plain: Why | null;
};

const project = (title: string, quote: string): Evidence => ({ kind: "done", source: "project", label: title, quote });
const skill = (quote: string): Evidence => ({ kind: "related", source: "skill", label: "Skill", quote });
const about = (quote: string): Evidence => ({ kind: "related", source: "about", label: "About you", quote });
/** Teammate work: the student was in the team but is not the actor of the quote, so it is "related", never "done" */
const team = (title: string, quote: string): Evidence => ({ kind: "related", source: "project", label: title, quote });
const studies = (quote: string): Evidence => ({ kind: "related", source: "studies", label: "Studies", quote });

/** One direction per kind for a student who picked it and has nothing in the profile about it: what the work is, never suitability */
const BY_KIND: Record<string, Item> = {
  "build-software": { id: "backend-developer", name: "Backend developer", summary: "Build the server side of apps and websites in any language", kind: "build-software", field: ["backend", "Backend"], split: true, open: ["o10", "o1"], evidence: [],
    picked: why("You picked writing code. Backend developers build the part of an app that users don't see: its data, rules and services.", "answers"), plain: null },
  design: { id: "ui-ux-designer", name: "UI/UX designer", summary: "Design screens and flows that are clear and easy to use", kind: "design", field: ["design", "UI/UX Design"], open: ["o7", "o13"], evidence: [],
    picked: why("You picked designing screens and visuals. UI/UX designers plan how an app looks and works, and test it with users.", "answers"), plain: null },
  data: { id: "data-analyst", name: "Data analyst", summary: "Turn data into reports and dashboards that answer business questions", kind: "data", field: ["data_analytics", "Data Analytics"], open: ["o3", "o21"], evidence: [],
    picked: why("You picked working with data. Data analysts turn tables into answers for a business.", "answers"), plain: null },
  quality: { id: "qa-manual", name: "QA engineer · manual", summary: "Test software by hand and report bugs before users find them", kind: "quality", field: ["qa", "QA"], open: ["o5"], evidence: [],
    picked: why("You picked testing software. QA engineers try an app the way users do and report what breaks.", "answers"), plain: null },
  systems: { id: "security-analyst", name: "Security analyst", summary: "Find and stop attacks; protect systems and data", kind: "systems", field: ["security", "Security"], open: [], evidence: [],
    picked: why("You picked running computers and networks. Security analysts watch systems for attacks and help to protect data.", "answers"), plain: null },
  product: { id: "product-manager", name: "Product manager", summary: "Decide what to build and why, with users and the team", kind: "product", field: ["product", "Product"], open: ["o23"], evidence: [],
    picked: why("You picked planning products. Product managers decide what to build and why, together with users and the team.", "answers"), plain: null },
  money: { id: "accountant-auditor", name: "Accountant / auditor", summary: "Keep a company's books and check that reports are correct", kind: "money", field: ["finance", "Finance and Accounting"], split: true, open: ["f1", "f2", "f3"], evidence: [],
    picked: why("You picked counting and managing money. Accountants keep a company's books and check that its reports are correct.", "answers"), plain: null },
  customers: { id: "digital-marketer", name: "Digital marketer", summary: "Bring customers online through ads, social media and search", kind: "customers", field: ["marketing", "Marketing"], open: ["m1"], evidence: [],
    picked: why("You picked selling and promoting. Digital marketers bring customers to a company through ads, social media and search.", "answers"), plain: null },
  people: { id: "hr-recruiter", name: "HR specialist / recruiter", summary: "Hire people and take care of them at work", kind: "people", field: ["hr", "HR and Recruiting"], open: [], evidence: [],
    picked: why("You picked hiring and teaching people. HR specialists find new employees and help them settle in at work.", "answers"), plain: null },
  engineering: { id: "logistics", name: "Logistics / supply chain specialist", summary: "Plan how goods are bought, stored and delivered", kind: "engineering", field: ["logistics", "Logistics and Supply Chain"], open: [], evidence: [],
    picked: why("You picked building and moving real things. Logistics specialists plan how goods are bought, stored and delivered.", "answers"), plain: null },
  words: { id: "journalist-editor", name: "Journalist / content editor", summary: "Find stories and write or edit texts for media and brands", kind: "words", field: ["media", "Media and Journalism"], open: [], evidence: [],
    picked: why("You picked writing and translating. Journalists find stories and write or edit texts for media and brands.", "answers"), plain: null },
  health: { id: "physician", name: "Physician / medical resident", summary: "Diagnose and treat patients", kind: "health", field: ["healthcare", "Medicine and Healthcare"], open: [], evidence: [],
    picked: why("You picked treating patients. Physicians diagnose illnesses and treat patients, and residents work under senior doctors.", "answers"), plain: null },
};

export type PersonaId = "timur" | "dana" | "aibek" | "madina" | "aruzhan" | "zarina" | "dias";
type Persona = { name: string; line: string; skills: string[]; picks: Answers; prefill: string[]; pool: Item[] };

const APP = "Campus events app";
const PERSONAS: Record<PersonaId, Persona> = {
  timur: {
    name: "Timur", line: "Software Engineering, 4th year, builds software, wants design and product", skills: ["TypeScript", "React", "Figma", "Git", "English"],
    picks: { kinds: ["design", "product"], notSure: false }, prefill: [],
    pool: [
      { ...BY_KIND.design, evidence: [project(APP, "designed the screens in Figma"), skill("Figma")],
        picked: why("You picked designing screens, and you designed the screens of your campus events app in Figma.", "answers", "project"),
        plain: why("You designed the screens of your campus events app in Figma.", "project") },
      { ...BY_KIND.product, evidence: [about("I enjoy talking to users")],
        picked: why("You picked planning products; product managers decide what to build and why, together with users and the team.", "answers"),
        plain: why("Product managers decide what to build and why, together with users and the team.") },
      { id: "frontend-react", name: "Frontend developer · React", summary: "Build web interfaces with React", kind: "build-software", field: ["frontend", "Frontend"], split: true, open: ["o19", "o4"],
        evidence: [project(APP, "built the React front end"), skill("TypeScript")],
        picked: why("You picked writing code, and you built the React front end of your campus events app.", "answers", "project"),
        plain: why("You built the React front end of your campus events app.", "project") },
    ],
  },
  dana: {
    name: "Dana", line: "Computer Science, 3rd year, backend projects", skills: ["Python", "FastAPI", "SQL", "Git", "PostgreSQL", "English"],
    picks: { kinds: ["build-software", "data", "systems"], notSure: false }, prefill: ["build-software"],
    pool: [
      { id: "backend-python", name: "Backend developer · Python", summary: "Build server logic and APIs in Python", kind: "build-software", field: ["backend", "Backend"], split: true, open: ["o10", "o1"],
        evidence: [project("Library API", "REST API for a university library, built with Python, FastAPI and PostgreSQL"), project("Timetable bot", "Telegram bot that sends the daily timetable, built with Python"), studies("Computer Science, 3rd year")],
        picked: why("You picked writing code, and your Library API project is built with Python, FastAPI and PostgreSQL.", "answers", "project"),
        plain: why("Your Library API project is built with Python, FastAPI and PostgreSQL.", "project") },
      { ...BY_KIND.data, evidence: [project("Air quality dashboard", "Built a dashboard of air quality data from city sensors"), skill("SQL")],
        picked: why("You picked working with data, and you built an air quality dashboard that shows sensor data.", "answers", "project"),
        plain: why("You built an air quality dashboard that shows sensor data.", "project") },
      { id: "qa-automation", name: "QA engineer · automation", summary: "Write automated tests that check software on every change", kind: "quality", field: ["qa", "QA"], open: ["o5"],
        evidence: [skill("Python"), about("I like finding bugs before users do")],
        picked: why("You picked testing software; QA engineers automate checks that find bugs before users do.", "answers"),
        plain: why("QA engineers automate checks that find bugs before users do.") },
    ],
  },
  aibek: {
    name: "Aibek", line: "Information Systems, 1st year, a hackathon (team work), no skills yet", skills: [],
    picks: { kinds: ["data", "product"], notSure: false }, prefill: [],
    pool: [
      { ...BY_KIND.data, evidence: [studies("Information Systems")],
        picked: why("You picked working with data, and you study Information Systems; data analysts turn tables into answers for a business.", "answers", "studies"),
        plain: why("You study Information Systems; data analysts turn tables into answers for a business.", "studies") },
      { ...BY_KIND.product, id: "business-analyst", name: "Business analyst", summary: "Turn business needs into clear requirements for developers", field: ["other", "Other"], open: ["o26"], evidence: [studies("Information Systems"), team("Hackathon booking app", "Our team built a booking app in 24 hours; I took the notes")],
        picked: why("You picked planning products, and you study Information Systems; business analysts turn what a business needs into requirements for developers.", "answers", "studies"),
        plain: why("You study Information Systems; business analysts turn what a business needs into requirements for developers.", "studies") },
      { id: "it-support", name: "IT support / system administrator", summary: "Keep a company's computers, accounts and networks working", kind: "systems", field: ["other", "Other"], open: ["o25"], evidence: [studies("Information Systems")],
        picked: why("You picked running computers and networks, and you study Information Systems; IT support keeps a company's computers and accounts working.", "answers", "studies"),
        plain: why("You study Information Systems; IT support keeps a company's computers, accounts and networks working.", "studies") },
    ],
  },
  madina: {
    name: "Madina", line: "Accounting and Audit, 4th year, Excel and 1C", skills: ["Excel", "1C", "English"],
    picks: { kinds: ["money", "data"], notSure: false }, prefill: [],
    pool: [
      { ...BY_KIND.money, evidence: [project("Debate club budget", "Kept the income and expense book of the debate club in Excel"), skill("1C")],
        picked: why("You picked counting and managing money, and you kept the income and expense book of your debate club in Excel.", "answers", "project"),
        plain: why("You kept the income and expense book of your debate club in Excel.", "project") },
      { id: "financial-analyst", name: "Financial analyst", summary: "Analyze money: budgets, forecasts and investment decisions", kind: "money", field: ["finance", "Finance and Accounting"], split: true, open: [], evidence: [skill("Excel"), about("I like finding patterns in numbers")],
        picked: why("You picked counting and managing money; financial analysts study budgets and forecasts.", "answers"),
        plain: why("Financial analysts study budgets and forecasts.") },
      { ...BY_KIND.data, evidence: [skill("Excel"), about("I like finding patterns in numbers")],
        picked: why("You picked working with data; data analysts turn tables into answers for a business.", "answers"),
        plain: why("Data analysts turn tables into answers for a business.") },
    ],
  },
  aruzhan: {
    name: "Aruzhan", line: "Medicine, 5th year, first-aid volunteer", skills: ["English", "First aid"],
    picks: { kinds: ["health"], notSure: false }, prefill: [],
    pool: [
      { ...BY_KIND.health, evidence: [project("First-aid post", "Volunteered at the first-aid post of the city marathon"), studies("Medicine, 5th year")],
        picked: why("You picked treating patients, and you volunteered at the first-aid post of the city marathon.", "answers", "project"),
        plain: why("You volunteered at the first-aid post of the city marathon.", "project") },
    ],
  },
  zarina: {
    name: "Zarina", line: "Philology, 3rd year, translation and editing", skills: ["Kazakh", "English", "Russian"],
    picks: { kinds: ["words"], notSure: false }, prefill: [],
    pool: [
      { id: "translator", name: "Translator / interpreter", summary: "Translate texts and speech between languages", kind: "words", field: ["translation", "Translation and Languages"], open: [],
        evidence: [project("Student film subtitles", "Translated the subtitles of a student film from Kazakh to English"), skill("English")],
        picked: why("You picked writing and translating, and you translated the subtitles of a student film.", "answers", "project"),
        plain: why("You translated the subtitles of a student film from Kazakh to English.", "project") },
      { ...BY_KIND.words, evidence: [project("Faculty newspaper", "Edited the faculty newspaper for two terms")],
        picked: why("You picked writing and translating, and you edited your faculty newspaper for two terms.", "answers", "project"),
        plain: why("You edited your faculty newspaper for two terms.", "project") },
      { id: "teacher", name: "Teacher", summary: "Teach and help students learn", kind: "people", field: ["education", "Education and Teaching"], open: [], evidence: [studies("Philology, 3rd year")],
        picked: why("You picked hiring and teaching people, and you study Philology; teachers prepare lessons and help students who fall behind.", "answers", "studies"),
        plain: why("You study Philology; teachers prepare lessons and help students who fall behind.", "studies") },
    ],
  },
  dias: {
    name: "Dias", line: "Tourism, 2nd year, studies only", skills: [],
    picks: { kinds: [], notSure: true }, prefill: [],
    pool: [],
  },
};
export const PERSONA_IDS = Object.keys(PERSONAS) as PersonaId[];
export const personaName = (p: PersonaId) => PERSONAS[p].name;
export const personaLine = (p: PersonaId) => PERSONAS[p].line;
export const picksOf = (p: PersonaId): Answers => PERSONAS[p].picks;
export const prefillOf = (p: PersonaId): string[] => PERSONAS[p].prefill;
export const skillsOf = (p: PersonaId): string[] => PERSONAS[p].skills;

/**
 * The prototype's stand-in for the server run. Candidates: the student's own directions, plus one direction for each picked kind
 * the profile says nothing about. Order: picked and backed, picked only, backed only, related only. At most 3.
 * Inside a direction: picked, done, related; as found, never padded. `stale` hides what changed since the run: the answers
 * (the "You picked" lines and the sentences built on them) and the profile (projects, in this mock) and the sentences built on those.
 */
export function buildResult(who: PersonaId, answers: Answers, stale: Stale = { answers: false, profile: false }): CareerResult {
  const { pool, skills } = PERSONAS[who];
  const picks = answers.notSure ? [] : answers.kinds;
  const items = new Map<string, Item>();
  pool.forEach((it) => items.set(it.id, it));
  picks.filter((kind) => !pool.some((it) => it.kind === kind)).forEach((kind) => { const it = BY_KIND[kind]; if (it) items.set(it.id, it); });

  const hidden = new Set<EvidenceSource>([...(stale.answers ? ["answers" as const] : []), ...(stale.profile ? ["project" as const] : [])]);
  const ranked = [...items.values()]
    .map((it) => {
      const isPicked = picks.includes(it.kind);
      const backed = it.evidence.some((e) => e.kind === "done");
      const all: Evidence[] = [
        ...(isPicked ? [{ kind: "picked" as const, source: "answers" as const, label: "You picked", quote: kindLabel(it.kind) }] : []),
        ...it.evidence.filter((e) => e.kind === "done"), ...it.evidence.filter((e) => e.kind === "related"),
      ].slice(0, 3);
      const text = isPicked ? it.picked : it.plain;
      return { it, all, backed, text, rank: isPicked ? (backed ? 0 : 1) : backed ? 2 : 3 };
    })
    .filter((x) => x.all.length > 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3);

  const directions: Direction[] = ranked
    .map(({ it, all, backed, text }) => {
      const evidence = all.filter((e) => !hidden.has(e.source));
      const sentence = text && !text.uses.some((u) => hidden.has(u)) ? text.text : null;
      const d: Direction = {
        id: it.id, name: it.name, summary: it.summary, why: sentence, evidence, backed, link: !it.split ? "see-all" : fieldOf(it.field).group === "non_it" ? "any-specialty" : "any-stack",
        openings: openings(it.field, it.open, skills),
      };
      return d;
    })
    .filter((d) => d.evidence.length > 0 || d.why !== null);
  return { madeAt: MADE_AT, stale, directions };
}

/* ── Long texts (canonical titles, short exact quotes: they must not clip) ─────────────────────────── */

const LONG_SKILLS = ["Python", "Machine learning", "Pandas", "Statistics", "English"];
export const LONG_RESULT: CareerResult = {
  madeAt: MADE_AT, stale: { answers: false, profile: false },
  directions: [
    {
      id: "logistics", name: "Logistics / supply chain specialist", backed: true, link: "see-all",
      summary: "Plan how goods are bought, stored and delivered, from the first quote to the last signed delivery note",
      why: "You picked building and moving real things, and your university project planned the weekly deliveries of three student cafés.",
      evidence: [
        { kind: "picked", source: "answers", label: "You picked", quote: "Build and move real things" },
        project("Delivery routes for the faculty cafés", "Planned the weekly delivery routes of three cafés and kept their stock records in one table"),
        studies("Logistics and Supply Chain Management, 3rd year"),
      ],
      openings: { state: "none_now", field: { value: "logistics", label: "Logistics and Supply Chain", group: "non_it" } },
    },
    {
      id: "mechanical-engineer", name: "Mechanical / industrial engineer", backed: false, link: "any-specialty",
      summary: "Design machines and improve how factories work, from the first sketch of a part to the last quality check",
      why: "You picked building and moving real things; mechanical engineers design machines and improve how factories work.",
      evidence: [
        { kind: "picked", source: "answers", label: "You picked", quote: "Build and move real things" },
        about("I like taking apart machines to see how a production line fits together"),
      ],
      openings: { state: "listed", field: { value: "engineering", label: "Engineering", group: "non_it" }, items: top3(["e1", "e2"], []) },
    },
    {
      id: "data-scientist", name: "Data scientist / ML engineer", backed: true, link: "see-all",
      summary: "Build models that predict, classify and recommend",
      why: "Your thesis project compared three forecasting methods for the demand for city bicycles, using Python.",
      evidence: [
        project("Thesis: forecasting bicycle demand", "Compared three forecasting methods on two years of rental data"),
        skill("Machine learning"),
      ],
      openings: { state: "listed", field: { value: "data_science", label: "Data Science" }, items: top3(["o16", "o11"], LONG_SKILLS) },
    },
  ],
};

/* ── The data of each state ─────────────────────────────────────────────────────────────────────────── */

export const IDLE: RunInfo = { id: null, running: false, problem: null, limitAt: null };

const base = (over: Partial<CareerData> = {}): CareerData => ({
  hasProfile: true, kinds: KINDS, answers: null, prefill: [], result: null, run: IDLE, ...over,
});

/** Saved answers + result of one of the students */
export const withResult = (who: PersonaId, over: Partial<CareerData> = {}, stale?: Stale, answers: Answers = picksOf(who)): CareerData =>
  base({ answers, result: buildResult(who, answers, stale), run: { ...IDLE, id: "run-0" }, ...over });

/** First visit: nothing saved */
export const firstVisit = (who: PersonaId, over: Partial<CareerData> = {}): CareerData => base({ prefill: prefillOf(who), ...over });
export const noProfile = (): CareerData => base({ hasProfile: false });
export type { Direction };
