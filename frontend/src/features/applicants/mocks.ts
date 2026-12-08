import type { Stage } from "@/features/applications/model";
import {
  STUDENTS, STUDENT_LONG, STUDENT_MINIMAL, VACANCY_DA, matchOf, profileOf, studentById,
} from "@/features/candidates/mocks";
import type { VacancyItem } from "@/features/company-vacancies/model";
import { STAGES, totalOf, type Applicant, type ApplicantItem, type ApplicantProfile, type StageCounts } from "./model";

/*
 * Mock data for the 012 employer screens: the applicants of "Junior Data Analyst" (the 011 vacancy). Everything is invented.
 * The students are the 011 set, so the profile, the match and the contacts agree with the Candidates screens.
 * "Today" is 8 Dec 2026; times carry +05:00.
 */

export const BASE = "/prototypes/012-applications";
export const TODAY = "2026-12-08";

type Student = (typeof STUDENTS)[number];
const extra = (id: string, name: string, major: string, university: string, skills: string[], fields: string[], recency: number): Student => ({
  id, name, degree: "bachelor", major, university, year: 3, city: "almaty", skills, fields, types: ["internship"], gpa: "3.40", recency,
  email: `${name.toLowerCase().split(" ")[0]}.${name.toLowerCase().split(" ")[1]}@mail.test`, contacts: { telegram: name.toLowerCase().replace(" ", "_") },
});

/** Twelve more applicants so one stage has more than a page */
const MORE: Student[] = [
  extra("370", "Zhanel Aitbayeva", "Statistics", "Ulytau National University", ["Excel", "SQL", "Python"], ["data_analytics"], 30),
  extra("371", "Nurlan Seitov", "Information Systems", "Astana Digital University", ["Python", "SQL", "Git"], ["data_analytics", "backend"], 31),
  extra("372", "Dilnaz Kurmanova", "Economics", "Esil Economic University", ["Excel", "Power BI"], ["data_analytics"], 32),
  extra("373", "Bolat Yerzhanov", "Applied Mathematics", "Altai Technical University", ["Python", "Excel", "Tableau"], ["data_science"], 33),
  extra("374", "Aliya Nurgaliyeva", "Business Analytics", "Khan Tengri Business University", ["SQL", "Power BI", "Excel", "Tableau"], ["data_analytics"], 34),
  extra("375", "Ruslan Karimov", "Computer Science", "Almaty Open University", ["Python", "Git"], ["backend"], 35),
  extra("376", "Moldir Abilova", "Mathematics", "Bayterek University", ["Python", "SQL", "Excel"], ["data_science", "data_analytics"], 36),
  extra("377", "Samat Tleubayev", "Finance", "Esil Economic University", ["Excel", "SQL"], ["data_analytics"], 37),
  extra("378", "Amina Zhunusova", "Information Technology", "Saryarka Technical University", ["SQL", "Excel", "Python"], ["data_analytics"], 38),
  extra("379", "Kairat Beisenov", "Statistics", "Bayterek University", ["Python", "SQL", "Tableau"], ["data_science", "data_analytics"], 39),
  extra("380", "Laura Mussina", "Marketing", "Khan Tengri Business University", ["Excel", "Power BI"], ["product", "data_analytics"], 40),
  extra("381", "Yernur Abdrakhmanov", "Software Engineering", "Global Digital University", ["Python", "Git", "SQL"], ["backend", "data_analytics"], 41),
];

/** Students who did not apply: they stay in 011's Candidates (FR-014 lists only the ones who did) */
export const NOT_APPLIED = ["352", "353", "354", "356"];

/** Everyone who applied, in the order they applied (newest last in this list; the lists sort newest first) */
const APPLIED: { s: Student; stage: Stage }[] = (() => {
  const stage: Record<string, Stage> = {
    "342": "interview", "344": "interview",
    "343": "shortlisted", "345": "shortlisted", "346": "shortlisted", "348": "shortlisted",
    "350": "offer", "349": "hired",
    "358": "rejected", "360": "rejected", "364": "rejected",
    "366": "withdrawn", "367": "withdrawn",
  };
  return [...STUDENTS.filter((s) => !NOT_APPLIED.includes(s.id)), STUDENT_MINIMAL, ...MORE].map((s) => ({ s, stage: stage[s.id] ?? "new" }));
})();

const hoursBefore = (hours: number) => new Date(Date.parse("2026-12-08T12:00:00+05:00") - hours * 3_600_000).toISOString();

const INTERVIEWS: Record<string, NonNullable<ApplicantItem["interview"]>> = {
  "342": { at: "2026-12-10T15:00:00+05:00", location: "https://meet.example.test/aspan-analytics-interview", note: "A 40-minute call with the team lead. Please have a project of yours ready to share on screen." },
  "344": { at: "2026-12-11T11:30:00+05:00", location: "Room 204, Aspan Routeworks office, 14 Dostyk Ave, Almaty", note: null },
};

const NOTES: Record<string, string> = {
  "341": "Hello! I am a fourth-year Information Systems student and I built the weekly sales dashboard for a retail chain during my summer internship, in Power BI on top of PostgreSQL.\nI would like to learn how your analysts work with route data. I can start part-time in January.",
  "342": "I maintain an Airflow setup for my lab and would be glad to bring that experience to your reporting pipeline.",
  "343": "I am doing my master's in Data Science and can work 20 hours a week.",
};

export const LONG_NOTE =
  "Dear hiring team, I am writing about the Junior Data Analyst vacancy. For my thesis I analyse eight years of open budget data from regional administrations, and for the last two semesters I have also supported a research group as a part-time analyst.\n\nWhat I can offer:\n- SQL and Python for cleaning and joining messy sources\n- dashboards in Power BI and Tableau with every metric documented\n- plain-language summaries for people who do not read charts\n\nI can start in January and I am happy to do a short test task before an interview. Thank you for your time and for reading this far.";

const item = (s: Student, stage: Stage, index: number): ApplicantItem => {
  const appliedAt = hoursBefore(6 + index * 9);
  return {
    id: s.id, version: 2, stage, fullName: s.name, university: s.university, degree: s.degree, major: s.major,
    studyYear: s.year, graduated: s.year === null, city: s.city,
    appliedAt, stageChangedAt: stage === "new" ? appliedAt : hoursBefore(3 + index * 4),
    withdrawnAt: stage === "withdrawn" ? hoursBefore(index * 9) : null,
    interview: stage === "interview" ? INTERVIEWS[s.id] ?? null : null,
    match: stage === "withdrawn" ? null : matchOf(s, VACANCY_DA),
  };
};

/** Every applicant, newest first */
export const ALL: ApplicantItem[] = APPLIED.map(({ s, stage }, i) => item(s, stage, i));

export const countsOf = (items: ApplicantItem[]): StageCounts =>
  Object.fromEntries(STAGES.map((st) => [st, items.filter((a) => a.stage === st).length])) as StageCounts;

export const COUNTS: StageCounts = countsOf(ALL);
export const TOTAL = totalOf(COUNTS);

export const inStage = (items: ApplicantItem[], stage: Stage) => items.filter((a) => a.stage === stage);

/** The vacancy as the page shows it; `applications` = it has (had) applicants */
export function vacancyItem(applications: boolean, over: Partial<VacancyItem> = {}): VacancyItem {
  return {
    id: "v7", title: "Junior Data Analyst", status: "open", type: "internship", field: "data_analytics", city: "almaty", format: "hybrid",
    description:
      "Aspan Routeworks' analytics team is looking for a junior analyst.\nYou will build weekly dashboards for the dispatch teams in Power BI, write SQL against the depot warehouse to answer questions like \"why did transfers slow down on Friday?\", and automate the monthly report in Python.\nA mentor reviews your queries during your first month. Part-time hours around your classes are possible.",
    duration: "3 months", salary: { min: 200000, max: 300000, currency: "KZT" }, applyBy: "2026-12-30",
    requiredSkills: VACANCY_DA.required, niceSkills: VACANCY_DA.nice, closedOn: null, closedBy: null,
    applicants: applications ? TOTAL : 0, newApplicants: applications ? COUNTS.new : 0, hasApplications: applications, version: 4, updatedOn: "2026-12-01",
    ...over,
  };
}

/* ── One applicant ───────────────────────────────────────── */

/** The applicant page for a student, in any stage. A withdrawn applicant comes back reduced, as the API does. */
export function applicantOf(id: string | null, stage: Stage, over: Partial<ApplicantProfile> = {}): Applicant | undefined {
  const s = studentById(id);
  if (!s) return undefined;
  if (stage === "withdrawn") return { id: s.id, version: 3, stage: "withdrawn", fullName: s.name, appliedAt: hoursBefore(80), withdrawnAt: hoursBefore(20) };
  const { profileId: _profileId, cv: _cv, ...profile } = profileOf(s, VACANCY_DA);
  const fileName = `${s.name.split(" ").join("_").slice(0, 40)}_CV.pdf`;
  return {
    ...profile,
    id: s.id, version: 3, stage, appliedAt: hoursBefore(50), stageChangedAt: stage === "new" ? hoursBefore(50) : hoursBefore(5),
    note: NOTES[s.id] ?? null,
    interview: stage === "interview" ? INTERVIEWS[s.id] ?? { at: "2026-12-10T15:00:00+05:00", location: "https://meet.example.test/aspan-analytics-interview", note: "A 40-minute call with the team lead." } : null,
    cv: { fileName, sizeBytes: 150000 + Number(s.id) * 731, copiedAt: hoursBefore(50) },
    ...over,
  };
}

export { STUDENT_LONG, STUDENT_MINIMAL, VACANCY_DA };