import { STUDENT, STUDENT_NEWER } from "./mocks";
import { sortExperiences, type StudentExperience } from "./experience";
import type { StudentProfile } from "./model";

/*
 * Invented work experience for the 015 prototypes (Maya, the 003 student). The mock "today" is December 2026.
 * The lists are in the server's canonical order: current first, then end date newest first.
 */

const TUTOR: StudentExperience = {
  role: "Math tutor", organisation: "Self-employed", kind: "part_time", start: "2025-09", end: null,
  description: "Tutor school students in algebra and geometry, two sessions a week.\nPrepared four students for the entrance test; all four passed.",
};
const QA: StudentExperience = {
  role: "QA intern", organisation: "Brightline Soft", kind: "internship", start: "2026-06", end: "2026-08",
  description: "Wrote and ran test cases for the checkout flow of the mobile app.\n- Reported 23 bugs, 4 of them blocking\n- Set up a regression checklist the team still uses",
};
const LIBRARY: StudentExperience = {
  role: "Volunteer", organisation: "City Library No. 4", kind: "volunteering", start: "2025-01", end: "2025-03", description: null,
};

export const EXPERIENCES: StudentExperience[] = sortExperiences([QA, LIBRARY, TUTOR]);
export const ONE_EXPERIENCE: StudentExperience[] = [{ ...QA, description: null }];

const LONG: StudentExperience[] = sortExperiences([
  {
    role: "Junior researcher in public budget analysis and regional policy evaluation", organisation: "Institute for Regional Development of the Eurasia Steppe National University",
    kind: "job", start: "2025-02", end: null,
    description:
      "I maintain the institute's open budget database and prepare quarterly briefs for regional administrations.\n\nWhat I do:\n- clean and merge spreadsheets from 14 regions\n- review other researchers' queries\n- present findings to non-specialists\n\nA typical brief answers one question in two pages, with one chart and a short methodology note.",
  },
  QA,
]);

const TEN_BASE: StudentExperience[] = [
  TUTOR, QA, LIBRARY,
  { role: "Sales assistant", organisation: "Mart 24", kind: "part_time", start: "2024-06", end: "2024-09", description: "Weekend shifts at the till and on the shelves." },
  { role: "Event volunteer", organisation: "Almaty Tech Week", kind: "volunteering", start: "2024-10", end: "2024-10", description: "Guided visitors and handled registration." },
  { role: "Web developer", organisation: "Self-employed", kind: "freelance", start: "2024-01", end: "2024-02", description: null },
  { role: "Camp counselor", organisation: "Summer Science Camp", kind: "job", start: "2023-07", end: "2023-08", description: null },
  { role: "Library assistant", organisation: "University Library", kind: "part_time", start: "2023-09", end: "2024-05", description: null },
  { role: "Delivery courier", organisation: "QuickBox", kind: "job", start: "2022-06", end: "2022-08", description: null },
  { role: "Translator", organisation: "Self-employed", kind: "freelance", start: "2022-01", end: "2022-04", description: null },
];
export const TEN_EXPERIENCES: StudentExperience[] = sortExperiences(TEN_BASE);

export const STUDENT_WITH_EXPERIENCE: StudentProfile = { ...STUDENT, experiences: EXPERIENCES };
export const STUDENT_NO_EXPERIENCE: StudentProfile = { ...STUDENT, experiences: [] };
export const STUDENT_ONE_EXPERIENCE: StudentProfile = { ...STUDENT, experiences: ONE_EXPERIENCE };
export const STUDENT_LONG_EXPERIENCE: StudentProfile = { ...STUDENT, experiences: LONG };
export const STUDENT_TEN_EXPERIENCES: StudentProfile = { ...STUDENT, experiences: TEN_EXPERIENCES };
/** Saved from another tab meanwhile: one more entry */
export const STUDENT_EXPERIENCE_NEWER: StudentProfile = {
  ...STUDENT_NEWER,
  experiences: sortExperiences([...EXPERIENCES, { role: "Python tutor", organisation: "Code Club", kind: "volunteering", start: "2026-10", end: null, description: null }]),
};

/** The prototype's "server": entries saved on the edit screen, read by My profile (?state=saved) */
export const SAVED_KEY = "proto-015-experiences";
