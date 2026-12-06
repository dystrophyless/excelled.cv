import type { AnalysisData, AnalysisRun, FieldNote, AnalysisSection, ProfileAnalysis, RefinementQuestion } from "./model";
import type { RefinementAnswer, RefinementResult } from "./refinementFlow";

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
    { field: "backend", assessment: null, shown: "A Telegram bot with about 900 users, built using Python, FastAPI and PostgreSQL", missing: "None of your projects says how it runs on a server (for example with Docker)" },
    { field: "data_engineering", assessment: null, shown: "You list SQL and PostgreSQL, and your bot keeps its data in PostgreSQL", missing: "No project that collects data and moves it somewhere on a schedule" },
  ],
  improvements: [
    {
      id: "p1", kind: "profile", section: "projects", priority: "high",
      title: "Add a result to your air quality dashboard",
      evidence: "Built a dashboard that shows air quality data from city sensors.",
      issue: "It says what you built, not how well it works or who uses it.",
      reason: "A reader can't tell the scale or the outcome, so the project looks smaller than it is.",
      action: "Add how many sensors it reads, how often it updates and who uses it.",
      example: "Built a dashboard that shows live air quality from [number] city sensors, updated every [interval] and used by [who].",
    },
    {
      id: "p2", kind: "profile", section: "about", priority: "medium",
      title: "Say in About what you build with",
      evidence: "I like building APIs and learning new things.",
      issue: "Your About says you build APIs but not with what.",
      reason: "A reader looking for a backend intern looks for the tools first.",
      action: "Open with what you build and the tools you use, then one result from a project.",
      example: "Backend developer who builds APIs with Python, FastAPI and PostgreSQL. My timetable bot serves [number] students.",
    },
    {
      id: "s1", kind: "skill", skill: "Docker", priority: "medium",
      title: "Add Docker to your skills",
      evidence: null,
      issue: "Your bot runs on a server, but nothing in your profile says how.",
      reason: "Without it, a reader can't tell whether you've put a project on a server yourself.",
      action: "If you've used Docker, list it. If not, run your bot in a container first, then list it.",
      example: null,
    },
    // a duplicate the model sometimes writes: the page shows it once
    { id: "s1b", kind: "skill", skill: "docker", title: "Learn Docker", reason: "Docker packs an app so it runs the same on any server." },
    {
      id: "s2", kind: "skill", skill: "Apache Airflow", priority: "low",
      title: "Try Apache Airflow on a small data project",
      evidence: null,
      issue: "None of your projects collects or moves data on a schedule.",
      reason: "That is most of Data Engineering work, and your profile can't show it yet.",
      action: "Build a small job that loads one open dataset every day, then list Airflow.",
      example: null,
    },
  ],
  strengths: [
    { title: "A project with real users", evidence: "Telegram bot for the university timetable, about 900 users" },
    { title: "Python, FastAPI and PostgreSQL in one project", evidence: "Python, FastAPI and PostgreSQL are in your skills and in the bot project" },
    { title: "Steady results in Computer Science", evidence: "GPA 3.45, third year" },
  ],
};

const blank = (hint: string, example: string, from_profile: boolean) => ({ hint, example, from_profile });

/** Steps whose example is a template with blanks (parts). Values the profile states are from_profile; the rest are illustrations. */
export const ANALYSIS_TEMPLATE: ProfileAnalysis = {
  ...ANALYSIS,
  improvements: [
    {
      ...ANALYSIS.improvements[0],
      example: null,
      template: [
        { text: "Built a dashboard that shows live air quality from " }, blank("number", "40", false),
        { text: " city sensors, updated every " }, blank("interval", "5 minutes", false),
        { text: " and used by " }, blank("who", "the city's air monitoring group", false), { text: "." },
      ],
    },
    {
      ...ANALYSIS.improvements[1],
      example: null,
      template: [
        { text: "Backend developer who builds " }, blank("what you build", "APIs", true),
        { text: " with " }, blank("tools", "Python, FastAPI and PostgreSQL", true),
        { text: ". My " }, blank("project", "timetable bot", true), { text: " serves " }, blank("number", "about 900", true),
        { text: " students and answers in " }, blank("time", "under a second", false), { text: "." },
      ],
    },
    ...ANALYSIS.improvements.slice(2),
  ],
};

/** A Russian-language profile: the example is written in the student's own language. */
export const ANALYSIS_RU: ProfileAnalysis = {
  ...ANALYSIS,
  improvements: [
    {
      id: "r1", kind: "profile", section: "projects", priority: "high",
      title: "Опишите результат вашего бота расписания",
      evidence: "Сделал Telegram-бот для расписания университета.",
      issue: "Написано, что сделано, но не сколько людей им пользуется и что он делает.",
      reason: "Читатель не видит масштаб и вашу роль в проекте.",
      action: "Добавьте число пользователей, что умеет бот и что делали именно вы.",
      example: "Разработал Telegram-бот расписания на Python и FastAPI: им пользуются [число] студентов, ответ за [время].",
    },
    ...ANALYSIS.improvements.slice(1, 3),
  ],
  strengths: ANALYSIS.strengths.slice(0, 2),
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
    ...ch.edited.includes("projects") ? [{ title: "Your dashboard shows a result", evidence: "Your air quality dashboard now says what it achieved." }] : [],
    ...ch.edited.includes("about") ? [{ title: "About says what you build with", evidence: "Your About now names the languages and tools you use." }] : [],
    ...ch.added.map((s) => ({ title: `${s} listed`, evidence: `Your skills now include ${s}. Show it in a project to back it up.` })),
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
    { id: "f1", kind: "profile", section: "looking_for", title: "Choose the fields you're looking for", priority: "medium",
      issue: "Your profile names no field.", reason: "With a field chosen, the analysis can say what your profile shows for it.",
      action: "Pick one or two fields you want to work in.", evidence: null, example: null,
    },
    ANALYSIS.improvements[0],
    ANALYSIS.improvements[2],
  ],
};

/** Only one finding survives the filters: the page shows one, not three padded ones. */
export const ANALYSIS_FEW: ProfileAnalysis = { ...ANALYSIS, improvements: [ANALYSIS.improvements[1]], strengths: ANALYSIS.strengths.slice(0, 1) };

/** Revision 19: one assessment paragraph per field (≤ 280), positive / mixed; no icon, no score. */
const noteOf = (field: string, assessment: string): FieldNote => ({ field, assessment, shown: null, missing: null });
export const ANALYSIS_ASSESSMENTS: ProfileAnalysis = {
  ...ANALYSIS,
  notes: [
    noteOf("backend", "Your profile shows hands-on API and database work, including authentication and query tuning."),
    noteOf("data_engineering", "You list SQL and PostgreSQL and your bot stores its data there, but no project collects data and moves it on a schedule."),
  ],
};
/** Limited evidence: said as it is, never as a verdict. */
export const ANALYSIS_ASSESSMENT_LIMITED: ProfileAnalysis = {
  ...ANALYSIS,
  notes: [
    noteOf("backend", "Your profile shows hands-on API and database work, including authentication and query tuning."),
    noteOf("data_engineering", "There is little here yet to judge this field: SQL is listed, but no project describes working with data."),
  ],
};
/** Exactly 280 characters, at mobile width the longest paragraph a field can get. */
const LONG_ASSESSMENT = "Your profile shows a Telegram bot with about 900 users, built using Python, FastAPI and PostgreSQL, with user login, query tuning and a nightly backup job. The projects do not yet say how the bot runs on a server or how it is tested, so a reader can only guess how reliable it is.";
export const ANALYSIS_ASSESSMENT_LONG: ProfileAnalysis = {
  ...ANALYSIS,
  notes: [
    noteOf("backend", LONG_ASSESSMENT),
    noteOf("data_engineering", "You list SQL and PostgreSQL and your bot stores its data there, but no project collects data and moves it on a schedule."),
  ],
};

/** A field with neither line: the fixed hint and Edit projects (round 13). */
export const ANALYSIS_EMPTY_NOTE: ProfileAnalysis = {
  ...ANALYSIS,
  notes: [ANALYSIS.notes[0], { field: "data_engineering", assessment: null, shown: null, missing: null }],
};

/**
 * Every text at (or just under) the limits: note 120, title 80, evidence / issue / reason 220, action 260, example 360,
 * strength title 80 and evidence 220; 3 fields, 5 steps, 5 strengths. Invented, realistic text.
 */
const LONG_STEP = {
  title: "Describe what your timetable bot achieved for the students who use it every day",
  evidence: "Built a Telegram bot for the university timetable that sends each student their classes and any changes to the schedule every morning, using data from the faculty website.",
  issue: "It says what the project does, not how well it works. A reader can't see how many students use it each week, how fast it answers, or which parts of it you built yourself and which came from a tutorial.",
  reason: "Without a result and your own part, the project reads like a course exercise, though real students depend on it. Interviewers ask about exactly these two things first.",
  action: "Add the number of weekly users, how fast the bot answers, and the parts you owned, such as the schedule parser, the PostgreSQL storage and the deployment. Start the line with the result, then say how you reached it, in one sentence.",
  example: "Built a Telegram bot on Python and FastAPI that sends [number] students their timetable every morning and answers in [time]; I wrote the schedule parser and the PostgreSQL storage, moved the bot to Docker on [server], and added tests that run on every change, so a broken timetable format is caught before students see it.",
};
const LONG_STEP_RU = {
  title: "Опишите, чего достиг ваш бот с расписанием для студентов, что им пользуются",
  evidence: "Сделал Telegram-бот для расписания университета, который каждое утро присылает студентам пары и изменения в расписании, используя данные с сайта факультета.",
  issue: "Написано, что бот делает, но не как хорошо он работает. Читатель не видит, сколько студентов пользуется им каждую неделю, как быстро он отвечает и какие части вы написали сами.",
  reason: "Без результата и вашей роли проект выглядит как учебное упражнение, хотя им реально пользуются в каждом семестре. Именно об этих двух вещах спрашивают на собеседовании в первую очередь.",
  action: "Добавьте число пользователей в неделю, скорость ответа и части, за которые отвечали вы: парсер расписания, хранение в PostgreSQL, развёртывание. Начните строку с результата, затем одним предложением скажите, как вы его получили, и не пишите «участвовал».",
  example: "Разработал Telegram-бот расписания на Python и FastAPI: каждое утро он отправляет [число] студентам расписание и отвечает за [время]; я написал парсер расписания и хранилище на PostgreSQL, перенёс бота в Docker на [сервер] и добавил тесты на каждое изменение, чтобы сломанный формат расписания находили до студентов.",
};
const LONG_SKILL = {
  evidence: null,
  issue: "None of your projects shows it, so a reader can't tell whether you have worked with it in practice or only read about it in a course, and that is the first thing they check for this field.",
  reason: "It is part of everyday work in the fields you chose on your profile, and nothing in your skills, projects or studies gives a sign of it yet, even a small one.",
  action: "If you have used it, list it in Skills. If not, add it to a project you already have, such as the timetable bot: set up an automatic check that runs on every push, and then list it here with a line about what it does.",
  example: null,
};

export const ANALYSIS_LONG: ProfileAnalysis = {
  ...ANALYSIS,
  notes: ["backend", "data_engineering", "data_science"].map((field) => ({
    field,
    assessment: null,
    shown: "A Telegram bot with about 900 users, built using Python, FastAPI and PostgreSQL, which runs all year",
    missing: "None of your projects says how it is tested, how it runs on a server for its users, or what happens when it fails",
  })),
  improvements: [
    { id: "lp0", kind: "profile", section: "projects", priority: "high", ...LONG_STEP },
    { id: "lp1", kind: "profile", section: "about", priority: "medium", ...LONG_STEP_RU },
    { id: "lp2", kind: "profile", section: "languages", priority: "low", ...LONG_STEP },
    { id: "ls0", kind: "skill", skill: "Continuous integration and delivery", priority: "low", title: "Add continuous integration to your timetable bot and list it in your skills", ...LONG_SKILL },
    { id: "ls1", kind: "skill", skill: "Распределённые системы", priority: "low", title: "Добавьте распределённые системы в навыки после небольшого проекта", ...LONG_SKILL },
  ],
  strengths: Array.from({ length: 5 }, (_, i) => ({
    title: ["A project with real users that you have kept running through two terms", "Python, FastAPI and PostgreSQL used together in one real project", "Steady results in Computer Science across the whole of your studies", "A second project that uses a different tool from your first one", "Languages that fit the employers in the fields you chose"][i],
    evidence: "Telegram bot for the university timetable with about 900 users, updated each term when the faculty changes the schedule format, and still running after a year without a break.",
  })),
};

/** Revision 17: a profile step the model could not tie to a section (generic "Edit profile") next to a skill step. */
export const ANALYSIS_GENERIC: ProfileAnalysis = {
  ...ANALYSIS,
  improvements: [
    {
      id: "g1", kind: "profile", section: null, priority: "high",
      title: "Make your profile say what you want to do",
      evidence: null,
      issue: "Your profile lists skills and projects but never says which job you are aiming for.",
      reason: "A reader has to guess whether you want backend or data work.",
      action: "Fill in About and your fields so they point the same way.",
      example: null,
    },
    ANALYSIS.improvements[0],
    ANALYSIS.improvements[2],
  ],
};

/** Revision 18: eight steps (five show, three wait behind "Show 3 more"). Invented, realistic text. */
export const ANALYSIS_MANY: ProfileAnalysis = {
  ...ANALYSIS,
  improvements: [
    ANALYSIS.improvements[0],
    ANALYSIS.improvements[1],
    {
      id: "m3", kind: "profile", section: "projects", priority: "medium",
      title: "Say how the timetable bot is tested",
      evidence: "Telegram bot for the university timetable, about 900 users.",
      issue: "Nothing says how you know the bot keeps working when the schedule format changes.",
      reason: "A reader looking for a backend intern asks first how the work is checked.",
      action: "Add one line about the tests you run and what they catch.",
      example: "Added [number] automated tests that catch a changed schedule format before students see it.",
    },
    {
      id: "m4", kind: "profile", section: "studies", priority: "low",
      title: "Name the courses behind your Data Engineering interest",
      evidence: null,
      issue: "Your studies list no course about databases or data pipelines.",
      reason: "A reader can't tell where your interest in data work comes from.",
      action: "Add one or two courses you took on databases, statistics or data processing.",
      example: null,
    },
    {
      id: "m5", kind: "profile", section: "languages", priority: "low",
      title: "Add your level for each language",
      evidence: null,
      issue: "Your languages have no level next to them.",
      reason: "Employers filter internships by working language, and a missing level can end the search there.",
      action: "Write a level for each language, such as B2 or fluent.",
      example: null,
    },
    ANALYSIS.improvements[2],
    ANALYSIS.improvements[4],
    {
      id: "m8", kind: "skill", skill: "Redis", priority: "low",
      title: "Add Redis to your skills if you have used it",
      evidence: null,
      issue: "Your bot answers the same timetable questions all day, but nothing says how it avoids repeated work.",
      reason: "Caching is a common question for backend internships, and your profile does not show it yet.",
      action: "If you cache timetable answers, list Redis. If not, try it on the bot first.",
      example: null,
    },
  ],
};

export const REFINEMENTS_LEFT = { remaining: 12, resetsAt: null };
export const REFINEMENTS_NONE = { remaining: 0, resetsAt: "2026-12-05T04:40:00Z" };

export const data = (over: Partial<AnalysisData> = {}): AnalysisData => ({
  complete: true,
  skillsCount: 6,
  projectsCount: 2,
  hasSaved: false,
  fields: ["backend", "data_engineering"],
  analysis: null,
  run: RUN_IDLE,
  refinements: REFINEMENTS_LEFT,
  now: new Date().toISOString(),
  ...over,
});

/* ── AI questions flow (revision 16): invented, about the air quality dashboard step "p1" ─────────────────────────────── */

export const REFINEMENT_QUESTIONS: RefinementQuestion[] = [
  { question: "How many city sensors does the dashboard read?", dimension: "scale", options: ["Fewer than 10", "10–30", "More than 30"] },
  { question: "Who uses the dashboard?", dimension: "impact", options: ["Only me, for study", "My team or class", "A city office or company"] },
  { question: "Compared with checking the sensors by hand, how did the time change?", dimension: "quantification", options: ["Less time", "About the same", "More time"] },
];

/** The same questions as an old saved run holds them: no options, free text only */
export const REFINEMENT_QUESTIONS_PLAIN: RefinementQuestion[] = REFINEMENT_QUESTIONS.map(({ question, dimension }) => ({ question, dimension }));

export const REFINEMENT_QUESTIONS_LONG: RefinementQuestion[] = [
  { question: "Which parts of the dashboard did you build yourself, and which parts came from the course template, the city's open data portal or a teammate?", dimension: "ownership", options: ["I built all of it", "I built most of it, a teammate helped", "I built one part of it"] },
  { question: "How many city sensors does the dashboard read?", dimension: "scale" },
  { question: "Compared with checking the sensors by hand, how did the time change?", dimension: "quantification", options: ["Less time", "About the same", "More time"] },
  { question: "How did you check that the numbers on the dashboard match the official station readings?", dimension: "evaluation", options: ["I compared them with the official readings", "A teammate reviewed them", "I haven't checked yet"] },
];

export const REFINEMENT_ONE: RefinementQuestion[] = [REFINEMENT_QUESTIONS[2]];

export const REFINEMENT_BEFORE = "Built a dashboard that shows air quality data from city sensors.";
export const REFINEMENT_BEFORE_LONG = "Built a dashboard that shows air quality data from city sensors, using Python and a charting library, as a team project in my second year at the university, and presented it at the faculty open day.";

const lower = (value: string) => (/^[A-Z](?![A-Z])/.test(value) && !/^I[ ']/.test(value) ? value[0].toLowerCase() + value.slice(1) : value);

/**
 * What the AI may write from the batch, for the prototype: every fact is carried through as the student gave it. A range stays
 * a range ("10–30"), a category stays a category; nothing is turned into an exact number, a frequency or a named organisation.
 * Returns null when no answer holds a fact (the server would keep the original).
 */
export function mockRewrite(questions: RefinementQuestion[], answers: RefinementAnswer[], before: string): RefinementResult | null {
  const given = answers.flatMap((answer) => (answer.action === "answer" ? [{ question: questions[answer.index], text: answer.answer }] : []));
  if (given.length === 0) return null;
  let base = before;
  const added: string[] = [];
  const topics: string[] = [];
  for (const { question, text } of given) {
    if (question.dimension === "scale") {
      base = base.replace("city sensors", `${lower(text)} city sensors`);
      topics.push("how many sensors it reads");
    } else if (question.dimension === "impact") {
      added.push(`Used by ${lower(text)}.`);
      topics.push("who uses it");
    } else if (question.dimension === "quantification") {
      // never more than the answer: only "less time" is worth a clause; "same" or "more" adds nothing, a typed answer is quoted as given
      const choice = question.options?.includes(text) ? text : null;
      if (choice === "Less time") added.push("Takes less time than checking the sensors by hand.");
      else if (!choice) added.push(`Compared with checking by hand: ${text.replace(/[.!]+$/, "")}.`);
      else continue;
      topics.push("how the time changed");
    } else if (question.dimension === "ownership") {
      added.push(`${text}.`);
      topics.push("your part");
    } else {
      added.push(`${text[0].toUpperCase() + text.slice(1)}.`);
      topics.push("how you checked it");
    }
  }
  if (base === before && added.length === 0) return null;
  const sentence = (list: string[]) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
  return {
    action: "generate_rewrite",
    before,
    after: [base, ...added].join(" "),
    explanation: `Added ${sentence(topics)}, as you answered.`,
    placement: null,
  };
}

export const REFINEMENT_PRESERVE: RefinementResult = {
  action: "preserve_original",
  original_text: REFINEMENT_BEFORE,
  guidance: "Your answers give no fact to add yet. When you know how many sensors it reads or who uses it, add that to the sentence.",
};
