import { CATALOG as PROFILE_CATALOG } from "@/features/profiles/mocks";
import type { StudentExperience } from "@/features/profiles/experience";
import type {
  CandidateContacts, CandidateItem, CandidateMatch, CandidateProfile, CandidatesVacancy, SkillSplit,
} from "./model";

/*
 * Mock data for the 011 prototypes. Everything is invented: students, e-mails (".test"), phone numbers (555-01xx style).
 * The percent comes from one function that follows 010's formula (Required 70 / Nice to have 20 / field 10, a missing
 * skill group's points go to the other, threshold 25), so the list, the candidate page and the vacancy page agree.
 */

export const BASE = "/prototypes/011-candidate-matching";
export const CATALOG = PROFILE_CATALOG;
export const THRESHOLD = 25;
export const PAGE_SIZE = 20;

/* ── Vacancies ───────────────────────────────────────────── */

type VacancyDef = CandidatesVacancy & { field: string; required: string[]; nice: string[] };

export const VACANCY_DA: VacancyDef = {
  id: "v7", title: "Junior Data Analyst", status: "open", closedBy: null, field: "data_analytics",
  required: ["Python", "SQL", "Power BI", "Excel"], nice: ["Airflow", "Tableau", "Git"],
};
/** Only nice-to-have skills: the row summary reads "No required skills listed · …" */
export const VACANCY_OPTIONAL: VacancyDef = {
  id: "v8", title: "Data Analytics Intern", status: "open", closedBy: null, field: "data_analytics",
  required: [], nice: ["SQL", "Excel", "Tableau", "Python"],
};
export const VACANCY_NO_SKILLS: VacancyDef = {
  id: "v9", title: "Business Operations Intern", status: "open", closedBy: null, field: "other", required: [], nice: [],
};
/** Skills nobody in the mock set has: no candidate reaches 25 % */
export const VACANCY_NICHE: VacancyDef = {
  id: "v10", title: "Embedded Systems Intern", status: "open", closedBy: null, field: "other",
  required: ["Rust", "C++", "RTOS"], nice: ["Zephyr"],
};
export const VACANCY_DRAFT: VacancyDef = { ...VACANCY_DA, id: "v11", title: "Data Analyst (part-time)", status: "draft" };
export const VACANCY_PAUSED: VacancyDef = { ...VACANCY_DA, id: "v12", title: "BI Analyst Intern", status: "paused" };
export const VACANCY_CLOSED: VacancyDef = { ...VACANCY_DA, id: "v13", title: "Junior Data Analyst (autumn)", status: "closed", closedBy: "employer" };
export const VACANCY_CLOSED_DEADLINE: VacancyDef = { ...VACANCY_DA, id: "v14", title: "Reporting Analyst Intern", status: "closed", closedBy: "deadline" };

export const VACANCY_DEFS: VacancyDef[] = [
  VACANCY_DA, VACANCY_OPTIONAL, VACANCY_NO_SKILLS, VACANCY_NICHE, VACANCY_DRAFT, VACANCY_PAUSED, VACANCY_CLOSED, VACANCY_CLOSED_DEADLINE,
];
export const vacancyDef = (id: string | null) => VACANCY_DEFS.find((v) => v.id === id) ?? VACANCY_DA;
export const toVacancy = ({ id, title, status, closedBy }: VacancyDef): CandidatesVacancy => ({ id, title, status, closedBy });

/** The vacancy as 002's page shows it (used for the vacancy page entry) */
export const VACANCY_PAGE_TEXT =
  "Altyn Pay Payments analytics team is looking for a junior analyst.\nYou will build weekly dashboards for the product teams in Power BI, write SQL against the payments warehouse to answer questions like \"why did transfers drop in Shymkent on Friday?\", and automate the monthly report in Python.\nA mentor reviews your queries during your first month. Part-time hours around your classes are possible.";

/* ── Students ────────────────────────────────────────────── */

type Student = {
  id: string; name: string; degree: string; major: string; university: string; year: number | null; city: string | null;
  skills: string[]; fields: string[]; types: string[]; gpa: string | null;
  /** lower = updated more recently (tie-break) */
  recency: number;
  about?: string; projects?: CandidateProfile["projects"]; languages?: CandidateProfile["languages"];
  /** 015: work experience, canonical order; most students have none (the section is then not drawn for employers) */
  experiences?: StudentExperience[];
  email: string; contacts?: Partial<CandidateContacts>; cv?: string | null;
};

const NONE: CandidateContacts = { phone: null, whatsapp: null, telegram: null, linkedinUrl: null, githubUrl: null, websiteUrl: null };

const ABOUT_POOL: string[] = [
  "I like turning messy spreadsheets into something a team can act on. Last year I rebuilt our student club's budget tracking in Google Sheets and SQL, and people finally stopped asking me for exports.\nI am looking for a part-time analyst role where I can learn from people who review my queries.",
  "Final-year student who enjoys finding the story in numbers. I have done two course projects on public Kazakhstan statistics and I present results to non-technical audiences without slides full of charts.\nOpen to internships from January.",
  "I started with Excel macros for my family's shop and moved to Python when the sheets got too slow. I care about clean data more than fancy models.\nLooking for a team that works with real business data.",
  "Studying applied mathematics and working on the side as a tutor in statistics for first-year students. I want to move from theory to practice and see how analysts support product decisions.",
  "I am in my third year and I have built dashboards for two student organisations. I am comfortable with SQL joins and window functions and learning Airflow this semester.",
];
const PROJECT_POOL: CandidateProfile["projects"][] = [
  [
    { title: "University canteen demand dashboard", description: "Power BI report on 18 months of canteen sales: which dishes sell out, which days are slow. The canteen manager used it to cut waste by about 12 %.", url: null },
    { title: "Almaty rental prices notebook", description: "Scraped 6 000 public listings, cleaned them with pandas and compared prices by district. Published the notebook with a short write-up.", url: "https://github.com/example-student/almaty-rent" },
  ],
  [
    { title: "Student club budget tracker", description: "Google Sheets plus a small SQL database that records membership fees and event costs. Replaced three separate spreadsheets.", url: null },
    { title: "Exam results explorer", description: "Streamlit app that shows pass rates by course over five years from an open dataset.", url: "https://github.com/example-student/exam-explorer" },
    { title: "Bike-share trips analysis", description: "Course project: trips per hour, busiest stations and a simple forecast for the next week.", url: null },
  ],
  [
    { title: "Shop sales report automation", description: "Python script that reads daily CSV exports from a cash register and emails a one-page summary every morning.", url: "https://github.com/example-student/sales-report" },
    { title: "Airflow DAG for weather data", description: "Learning project: a daily pipeline that loads weather data into PostgreSQL and checks for gaps.", url: null },
  ],
];
const LANG_POOL: CandidateProfile["languages"][] = [
  [{ language: "Kazakh", level: "native" }, { language: "Russian", level: "fluent" }, { language: "English", level: "intermediate" }],
  [{ language: "Russian", level: "native" }, { language: "English", level: "fluent" }],
  [{ language: "Kazakh", level: "native" }, { language: "English", level: "intermediate" }, { language: "Turkish", level: "basic" }],
];

const S = (s: Student) => s;
export const STUDENTS: Student[] = [
  S({
    id: "341", name: "Aruzhan Sadykova", degree: "bachelor", major: "Information Systems", university: "Tengri Technical University", year: 4, city: "almaty",
    skills: ["Python", "SQL", "Power BI", "Excel", "Tableau", "Git", "Pandas"], fields: ["data_analytics", "data_science"], types: ["internship", "part_time"], gpa: "3.72", recency: 1,
    about: "Fourth-year Information Systems student. I spend most of my time on data: last summer I was an intern in the analytics team of a retail chain, where I built the weekly sales dashboard in Power BI and wrote the SQL behind it.\nI like questions that start with \"why did this number change?\" and I explain answers in plain words. Looking for a part-time analyst role from January, alongside my final year.",
    projects: [
      { title: "Retail weekly sales dashboard", description: "Power BI report on top of a PostgreSQL warehouse: sales by store and category, week over week, with a drill-down to single receipts. Used by 14 store managers.\nI wrote the SQL views and documented every metric so two analysts could take it over.", url: null },
      { title: "Almaty air quality notebook", description: "Pandas notebook on hourly public sensor data: which districts breach the limit and when. Published with a short write-up.", url: "https://github.com/aru-sadykova/almaty-air" },
      { title: "Diploma: churn in a telecom dataset", description: "Logistic regression and a gradient-boosted model on an open dataset, with a comparison of what each says about customers who leave.", url: null },
    ],
    experiences: [
      { role: "Statistics tutor", organisation: "Self-employed", kind: "part_time", start: "2025-09", end: null, description: "Tutor first-year students in statistics, two to three sessions a week.\nExplain regression and hypothesis tests with their own course data." },
      { role: "Data analyst intern", organisation: "Dala Retail", kind: "internship", start: "2026-06", end: "2026-08", description: "Built the weekly sales dashboard in Power BI and wrote the SQL views behind it.\n- Cut the Monday report from half a day to 10 minutes\n- Documented every metric so the team could take it over" },
    ],
    languages: [{ language: "Kazakh", level: "native" }, { language: "Russian", level: "fluent" }, { language: "English", level: "fluent" }],
    email: "aruzhan.sadykova@mail.test", contacts: { phone: "+7 701 555 01 23", whatsapp: "+7 701 555 01 23", telegram: "aru_data", linkedinUrl: "https://linkedin.com/in/aru-sadykova", githubUrl: "https://github.com/aru-sadykova" },
  }),
  S({
    id: "342", name: "Dias Nurlanuly", degree: "bachelor", major: "Applied Mathematics", university: "Bayterek University", year: 4, city: "astana",
    skills: ["Python", "SQL", "Power BI", "Excel", "Airflow", "Git"], fields: ["data_analytics", "data_engineering"], types: ["internship", "full_time"], gpa: "3.85", recency: 2,
    about: "Applied Mathematics, graduating in June. I like the unglamorous half of analytics: getting the data to arrive on time and be correct. I maintain a small Airflow setup for my lab and have written SQL for a bank's credit-risk team during a summer internship.\nI am looking for a full-time junior role in Astana or Almaty.",
    projects: [
      { title: "Lab data pipeline", description: "Airflow DAGs that collect instrument readings, validate them and load them into PostgreSQL. Failures send a message to the lab chat with the failing file.", url: "https://github.com/dias-nur/lab-pipeline" },
      { title: "Credit scorecard report", description: "Summer internship project: a monthly Excel and Power BI report on approval rates by segment, replacing a manual process that took two days.", url: null },
    ],
    languages: [{ language: "Kazakh", level: "native" }, { language: "Russian", level: "native" }, { language: "English", level: "fluent" }],
    email: "dias.nurlanuly@mail.test", contacts: { telegram: "dias_nur", githubUrl: "https://github.com/dias-nur", linkedinUrl: "https://linkedin.com/in/dias-nurlanuly" },
  }),
  S({ id: "343", name: "Madina Beketova", degree: "master", major: "Data Science", university: "Altai Technical University", year: 1, city: "almaty", skills: ["Python", "SQL", "Excel", "Tableau", "Git"], fields: ["data_analytics", "data_science"], types: ["part_time", "internship"], gpa: "3.60", recency: 3, email: "madina.beketova@mail.test", contacts: { whatsapp: "+7 702 555 02 41", telegram: "madina_b" } }),
  S({ id: "344", name: "Timur Zhaksylykov", degree: "bachelor", major: "Computer Science", university: "Almaty Open University", year: 3, city: "almaty", skills: ["Python", "SQL", "Power BI", "Git", "Airflow"], fields: ["data_analytics", "backend"], types: ["internship"], gpa: "3.40", recency: 4, email: "timur.zhaksylykov@mail.test", contacts: { phone: "+7 705 555 03 17", githubUrl: "https://github.com/timur-zh" } }),
  S({ id: "345", name: "Aigerim Kassymova", degree: "bachelor", major: "Economics and Statistics", university: "Esil Economic University", year: 4, city: "almaty", skills: ["Excel", "SQL", "Power BI", "Python"], fields: ["data_analytics", "product"], types: ["internship", "part_time"], gpa: "3.55", recency: 5, email: "aigerim.kassymova@mail.test", contacts: { telegram: "aigerim_k", linkedinUrl: "https://linkedin.com/in/aigerim-kassymova" } }),
  S({ id: "346", name: "Nursultan Abenov", degree: "bachelor", major: "Information Systems", university: "Astana Digital University", year: 3, city: "astana", skills: ["SQL", "Python", "Excel", "Tableau", "Git"], fields: ["data_analytics"], types: ["internship"], gpa: "3.30", recency: 6, email: "nursultan.abenov@mail.test", contacts: { phone: "+7 707 555 04 62" } }),
  S({ id: "347", name: "Zarina Omarova", degree: "bachelor", major: "Mathematics", university: "Ulytau National University", year: 4, city: "almaty", skills: ["Python", "Excel", "SQL", "Tableau"], fields: ["data_science", "data_analytics"], types: ["full_time", "internship"], gpa: "3.78", recency: 7, email: "zarina.omarova@mail.test", contacts: { telegram: "zarina_om", githubUrl: "https://github.com/zarina-om" }, cv: null }),
  S({ id: "348", name: "Ilyas Serikbayev", degree: "bachelor", major: "Computer Science", university: "Tengri Technical University", year: 2, city: "almaty", skills: ["Python", "SQL", "Git", "Excel"], fields: ["backend", "data_analytics"], types: ["internship"], gpa: "3.20", recency: 8, email: "ilyas.serikbayev@mail.test", contacts: { githubUrl: "https://github.com/ilyas-ser" } }),
  S({ id: "349", name: "Assel Mukhametova", degree: "master", major: "Business Analytics", university: "Khan Tengri Business University", year: null, city: "almaty", skills: ["Excel", "Power BI", "SQL", "Tableau"], fields: ["data_analytics", "product"], types: ["full_time"], gpa: "3.65", recency: 9, email: "assel.mukhametova@mail.test", contacts: { phone: "+7 701 555 05 08", linkedinUrl: "https://linkedin.com/in/assel-mukhametova" } }),
  S({ id: "350", name: "Daniyar Yessenov", degree: "bachelor", major: "Software Engineering", university: "Global Digital University", year: 3, city: "almaty", skills: ["Python", "Git", "SQL", "Airflow"], fields: ["data_engineering", "backend"], types: ["internship"], gpa: "3.10", recency: 10, email: "daniyar.yessenov@mail.test", contacts: { telegram: "daniyar_y" } }),
  S({ id: "351", name: "Karina Tulegenova", degree: "bachelor", major: "Finance", university: "Esil Economic University", year: 3, city: "almaty", skills: ["Excel", "Power BI", "SQL"], fields: ["data_analytics", "other"], types: ["internship", "part_time"], gpa: "3.48", recency: 11, email: "karina.tulegenova@mail.test", contacts: { whatsapp: "+7 777 555 06 30" } }),
  S({ id: "352", name: "Yerlan Mamyrov", degree: "bachelor", major: "Computer Science", university: "Bayterek University", year: 2, city: "astana", skills: ["Python", "SQL", "Git"], fields: ["backend", "data_science"], types: ["internship"], gpa: "3.52", recency: 12, email: "yerlan.mamyrov@mail.test", contacts: { githubUrl: "https://github.com/yerlan-m", telegram: "yerlan_m" } }),
  S({ id: "353", name: "Sabina Ibragimova", degree: "bachelor", major: "Statistics", university: "Ulytau National University", year: 3, city: "almaty", skills: ["Python", "Excel", "Tableau"], fields: ["data_science", "data_analytics"], types: ["internship"], gpa: "3.67", recency: 13, email: "sabina.ibragimova@mail.test", contacts: { phone: "+7 708 555 07 14" } }),
  S({ id: "354", name: "Alikhan Dosmukhambetov", degree: "bachelor", major: "Information Systems", university: "Almaty Open University", year: 4, city: "almaty", skills: ["SQL", "Excel", "Git"], fields: ["data_analytics", "backend"], types: ["full_time", "internship"], gpa: "3.25", recency: 14, email: "alikhan.dosmukhambetov@mail.test", contacts: { telegram: "alikhan_d", linkedinUrl: "https://linkedin.com/in/alikhan-d" } }),
  S({ id: "355", name: "Dana Kuanyshbekova", degree: "bachelor", major: "Management", university: "Khan Tengri Business University", year: 4, city: "almaty", skills: ["Excel", "Power BI"], fields: ["data_analytics", "product"], types: ["internship"], gpa: "3.44", recency: 15, email: "dana.kuanyshbekova@mail.test", contacts: { whatsapp: "+7 701 555 08 53" } }),
  S({ id: "356", name: "Rustem Akhmetzhanov", degree: "bachelor", major: "Computer Science", university: "Altai Technical University", year: 3, city: "almaty", skills: ["Python", "Git", "Tableau"], fields: ["data_science", "backend"], types: ["internship"], gpa: "3.15", recency: 16, email: "rustem.akhmetzhanov@mail.test", contacts: { githubUrl: "https://github.com/rustem-a" } }),
  S({ id: "357", name: "Meruert Bazarbayeva", degree: "bachelor", major: "Economics", university: "Ulytau National University", year: 4, city: "shymkent", skills: ["Excel", "SQL"], fields: ["data_analytics", "other"], types: ["internship", "full_time"], gpa: "3.58", recency: 17, email: "meruert.bazarbayeva@mail.test", contacts: { phone: "+7 705 555 09 26" } }),
  S({ id: "358", name: "Bakhyt Orazbayev", degree: "bachelor", major: "Information Technology", university: "Saryarka Technical University", year: 3, city: "karaganda", skills: ["Python", "SQL", "Git"], fields: ["backend", "data_analytics"], types: ["internship"], gpa: "3.05", recency: 18, email: "bakhyt.orazbayev@mail.test", contacts: { telegram: "bakhyt_o" } }),
  S({ id: "359", name: "Lyazzat Seitkali", degree: "master", major: "Applied Statistics", university: "Bayterek University", year: 2, city: "astana", skills: ["Python", "Excel"], fields: ["data_science"], types: ["full_time", "research"], gpa: "3.90", recency: 19, email: "lyazzat.seitkali@mail.test", contacts: { linkedinUrl: "https://linkedin.com/in/lyazzat-seitkali" } }),
  S({ id: "360", name: "Almas Tokhtarov", degree: "bachelor", major: "Computer Science", university: "Mugalzhar Regional University", year: 2, city: "aktobe", skills: ["Python", "Git"], fields: ["backend", "data_analytics"], types: ["internship"], gpa: "3.00", recency: 20, email: "almas.tokhtarov@mail.test", contacts: { telegram: "almas_t" } }),
  S({ id: "361", name: "Gulnaz Rakhimova", degree: "bachelor", major: "Business Informatics", university: "Esil Economic University", year: 3, city: "almaty", skills: ["SQL", "Excel"], fields: ["product", "data_analytics"], types: ["part_time"], gpa: "3.38", recency: 21, email: "gulnaz.rakhimova@mail.test", contacts: { whatsapp: "+7 700 555 10 71" } }),
  S({ id: "362", name: "Temirlan Baimukhanov", degree: "bachelor", major: "Applied Mathematics", university: "Ulytau National University", year: 2, city: "almaty", skills: ["Python", "Excel"], fields: ["data_science"], types: ["internship"], gpa: "3.46", recency: 22, email: "temirlan.baimukhanov@mail.test", contacts: { telegram: "temirlan_b" } }),
  S({ id: "363", name: "Aizhan Kenzhebayeva", degree: "bachelor", major: "Marketing", university: "Khan Tengri Business University", year: 3, city: "almaty", skills: ["Excel", "Power BI"], fields: ["product", "other"], types: ["internship"], gpa: "3.52", recency: 23, email: "aizhan.kenzhebayeva@mail.test", contacts: { phone: "+7 707 555 11 38" } }),
  S({ id: "364", name: "Vladislav Petrenko", degree: "bachelor", major: "Computer Science", university: "Astana Digital University", year: 1, city: "astana", skills: ["Python", "SQL"], fields: ["backend"], types: ["internship"], gpa: "3.18", recency: 24, email: "vladislav.petrenko@mail.test", contacts: { githubUrl: "https://github.com/vlad-petrenko" } }),
  S({ id: "365", name: "Saule Dzhumabayeva", degree: "bachelor", major: "Accounting", university: "Esil Economic University", year: 4, city: "almaty", skills: ["Excel", "SQL"], fields: ["other"], types: ["full_time"], gpa: "3.62", recency: 25, email: "saule.dzhumabayeva@mail.test", contacts: { phone: "+7 701 555 12 95" } }),
  S({ id: "366", name: "Arman Kaliyev", degree: "bachelor", major: "Mathematics", university: "Saryarka Technical University", year: 3, city: "karaganda", skills: ["Python", "Excel"], fields: ["data_science", "backend"], types: ["internship"], gpa: "3.22", recency: 26, email: "arman.kaliyev@mail.test", contacts: { telegram: "arman_k" } }),
  S({ id: "367", name: "Inkar Nurpeisova", degree: "bachelor", major: "Statistics", university: "Bayterek University", year: 1, city: "astana", skills: ["Excel", "Python"], fields: ["data_analytics"], types: ["internship"], gpa: "3.70", recency: 27, email: "inkar.nurpeisova@mail.test", contacts: {} }),
  S({ id: "368", name: "Ermek Salimov", degree: "bachelor", major: "Computer Science", university: "Altai Technical University", year: 2, city: "almaty", skills: ["Python", "Git", "SQL"], fields: ["backend"], types: ["internship"], gpa: "3.12", recency: 28, email: "ermek.salimov@mail.test", contacts: { githubUrl: "https://github.com/ermek-s" } }),
];

/** A student with almost nothing filled in: only what onboarding asks for, no CV */
export const STUDENT_MINIMAL: Student = S({
  id: "399", name: "Nazerke Amangeldiyeva", degree: "bachelor", major: "Information Systems", university: "Global Digital University", year: 2, city: null,
  skills: ["Python", "SQL"], fields: [], types: ["internship"], gpa: null, recency: 99, email: "nazerke.amangeldiyeva@mail.test", contacts: {}, cv: null,
});

/** Long names and texts: nothing may break */
export const STUDENT_LONG: Student = S({
  id: "398", name: "Aigerim Zhumagulkyzy Abdrakhmanova-Sultanbekova", degree: "master", major: "Applied Data Analysis for Public Administration and Social Policy",
  university: "Eurasia Steppe National University, Faculty of Information Technologies", year: 1, city: "astana",
  skills: ["Python", "SQL", "Power BI", "Excel", "Tableau", "Git", "Airflow", "Pandas", "Statistics", "R", "QGIS", "Jupyter", "Data storytelling"],
  fields: ["data_analytics", "data_science", "product"], types: ["internship", "full_time", "part_time", "research"], gpa: "3.95", recency: 98,
  about: "I work at the intersection of public data and decisions: for my thesis I analyse 8 years of open budget data from regional administrations and look for patterns in how money moves between districts.\n\nWhat I can do for a team:\n- turn a vague question into a measurable one\n- build a dashboard in Power BI or Tableau and document every metric\n- write clean SQL and review other people's queries\n- explain results to people who do not like charts\n\nWhat I want next: a first analyst role in a company where my work reaches users within weeks, not semesters.",
  projects: [
    { title: "Open budget explorer for regional administrations", description: "Interactive Tableau workbook and a short methodology note on how district budgets changed between 2018 and 2025.\n\nWhat I built:\n- an ETL script in Python that normalises 40 spreadsheets with different layouts\n- a data dictionary in plain language\n- three views for non-experts: where money goes, what changed, where it differs from similar districts", url: "https://github.com/example-student/open-budget-explorer/tree/main/docs/methodology/overview?ref=portfolio#deployment" },
  ],
  languages: [{ language: "Kazakh", level: "native" }, { language: "Russian", level: "native" }, { language: "English", level: "fluent" }, { language: "German", level: "basic" }],
  experiences: [
    { role: "Junior researcher in public budget analysis and regional policy evaluation", organisation: "Institute for Regional Development of the Eurasia Steppe National University", kind: "job", start: "2025-02", end: null,
      description: "I maintain the institute's open budget database and prepare quarterly briefs for regional administrations.\n\nWhat I do:\n- clean and merge spreadsheets from 14 regions\n- review other researchers' queries\n- present findings to non-specialists\n\nA typical brief answers one question in two pages, with one chart and a short methodology note." },
    { role: "Volunteer data analyst", organisation: "Open Data Kazakhstan", kind: "volunteering", start: "2024-03", end: "2024-12", description: null },
  ],
  email: "aigerim.abdrakhmanova-sultanbekova@mail.test", contacts: { phone: "+7 701 555 13 52", whatsapp: "+7 701 555 13 52", telegram: "aigerim_data", linkedinUrl: "https://linkedin.com/in/aigerim-abdrakhmanova-sultanbekova", githubUrl: "https://github.com/aigerim-data", websiteUrl: "https://aigerim-abdrakhmanova.example.test" },
});

/* ── Matching (010's formula) ────────────────────────────── */

const norm = (s: string) => s.toLowerCase();
const split = (wanted: string[], skills: string[]): SkillSplit | null => {
  if (!wanted.length) return null;
  const owned = new Set(skills.map(norm));
  return { have: wanted.filter((w) => owned.has(norm(w))), lack: wanted.filter((w) => !owned.has(norm(w))) };
};

export function matchOf(s: Student, v: VacancyDef): CandidateMatch {
  const required = split(v.required, s.skills);
  const nice = split(v.nice, s.skills);
  const fieldMatch = s.fields.includes(v.field);
  const ratio = (x: SkillSplit | null) => (x ? x.have.length / (x.have.length + x.lack.length) : 0);
  const reqW = required ? (nice ? 70 : 90) : 0;
  const niceW = nice ? (required ? 20 : 90) : 0;
  const percent = Math.round(reqW * ratio(required) + niceW * ratio(nice) + (fieldMatch ? 10 : 0));
  return { percent, fieldMatch, required, nice };
}

const toItem = (s: Student, v: VacancyDef): CandidateItem => ({
  profileId: s.id, fullName: s.name, degree: s.degree, major: s.major, university: s.university, studyYear: s.year,
  graduated: s.year === null, city: s.city, match: matchOf(s, v),
});

/** The whole ranked list for a vacancy: only open ones with skills, 25 % or more, percent desc then most recently updated */
export function rankedCandidates(v: VacancyDef): CandidateItem[] {
  if (v.status !== "open" || (!v.required.length && !v.nice.length)) return [];
  return STUDENTS.map((s) => ({ s, item: toItem(s, v) }))
    .filter(({ item }) => item.match.percent >= THRESHOLD)
    .sort((a, b) => b.item.match.percent - a.item.match.percent || a.s.recency - b.s.recency)
    .map(({ item }) => item);
}

/* ── One candidate ───────────────────────────────────────── */

export function profileOf(s: Student, v: VacancyDef): CandidateProfile {
  const n = Number(s.id) % 5;
  return {
    profileId: s.id, fullName: s.name, university: s.university, degree: s.degree, major: s.major, studyYear: s.year, graduated: s.year === null,
    gpa: s.gpa, city: s.city,
    about: s.about !== undefined ? s.about : s === STUDENT_MINIMAL ? null : ABOUT_POOL[n],
    lookingForFields: s.fields, positionTypes: s.types,
    projects: s.projects ?? (s === STUDENT_MINIMAL ? [] : PROJECT_POOL[n % PROJECT_POOL.length]),
    experiences: s.experiences ?? [],
    languages: s.languages ?? (s === STUDENT_MINIMAL ? [] : LANG_POOL[n % LANG_POOL.length]),
    skills: s.skills, email: s.email, contacts: { ...NONE, ...s.contacts },
    cv: s.cv === null ? null : { fileName: `${s.name.split(" ").join("_").slice(0, 40)}_CV.pdf`, sizeBytes: 150000 + Number(s.id) * 731, uploadedAt: "2026-11-24T09:12:00Z" },
    match: matchOf(s, v),
    vacancy: { id: v.id, title: v.title },
  };
}

export const studentById = (id: string | null) =>
  [...STUDENTS, STUDENT_MINIMAL, STUDENT_LONG].find((s) => s.id === id);

export const routes = (vacancyId: string) => ({
  vacancy: `/prototypes/011-candidate-matching/vacancy?v=${vacancyId}`,
  edit: `/prototypes/002-employer-vacancies/edit?id=${vacancyId}`,
  vacancies: "/prototypes/002-employer-vacancies/list",
  list: (extra = "") => `${BASE}/candidates?v=${vacancyId}${extra}`,
  candidate: (profileId: string, extra = "") => `${BASE}/candidate?v=${vacancyId}&id=${profileId}${extra}`,
});
export type CandidateRoutes = ReturnType<typeof routes>;
