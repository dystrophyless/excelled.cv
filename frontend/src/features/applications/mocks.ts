import type { StudentApplication } from "./model";

/*
 * Mock data for the 012 student screens. Everything is invented. "Today" is 8 Dec 2026; times carry +05:00 and are shown
 * in the viewer's zone (the prototype snapshots run in Asia/Almaty).
 */

export const TODAY = "2026-12-08";
export const BASE = "/prototypes/012-applications";
export const APPLICATIONS_PATH = `${BASE}/applications`;
export const DETAILS_PATH = `${BASE}/details`;
export const CATALOGUE_PATH = `${BASE}/catalogue`;
export const PROFILE_PATH = "/prototypes/003-profiles/profile";

/** The student's CV as it is on My profile now */
export const MY_CV = { fileName: "Maya_Akhmetova_CV.pdf", sizeBytes: 493568, uploadedOn: "25 Nov" };

const cv = (fileName = MY_CV.fileName, sizeBytes = MY_CV.sizeBytes) => ({ fileName, sizeBytes });

const app = (
  a: Pick<StudentApplication, "id" | "stage" | "appliedAt"> & Partial<StudentApplication> & { o: [string, string, string, StudentApplication["opportunity"]["state"]?] },
): StudentApplication => {
  const { o, ...rest } = a;
  return {
    version: 2, stageChangedAt: a.appliedAt, withdrawnAt: null, note: null, cv: cv(), interview: null,
    ...rest,
    opportunity: { id: o[0], title: o[1], company: o[2], state: o[3] ?? "accepting" },
  };
};

/** One application in every stage and every vacancy state */
export const APPLICATIONS: StudentApplication[] = [
  app({
    id: "a1", stage: "interview", appliedAt: "2026-12-02T10:15:00+05:00", version: 4, stageChangedAt: "2026-12-07T16:40:00+05:00",
    note: "I built a FastAPI service for my diploma project and would like to keep working with Python after graduation.",
    interview: { at: "2026-12-10T15:00:00+05:00", location: "https://meet.example.test/tulpar-python-interview", note: "A 40-minute call with the team lead. Have your diploma project at hand." },
    o: ["o10", "Python Developer (part-time)", "Tulpar Bank"],
  }),
  app({
    id: "a2", stage: "interview", appliedAt: "2026-12-01T18:02:00+05:00", version: 3, stageChangedAt: "2026-12-06T12:10:00+05:00",
    interview: { at: "2026-12-11T11:30:00+05:00", location: "Room 204, Alatau Telecom office, 12 Tauelsizdik Ave, Astana", note: null },
    o: ["o14", "DevOps Intern", "Alatau Telecom"],
  }),
  app({ id: "a3", stage: "shortlisted", appliedAt: "2026-12-02T09:40:00+05:00", version: 3, o: ["o8", "Junior Data Engineer", "Kokshe Mobile", "paused"] }),
  app({
    id: "a4", stage: "new", appliedAt: "2026-12-05T21:12:00+05:00", version: 1, note: "I am in my final semester and can start in January.",
    o: ["o5", "QA Engineer Intern", "Orbita Software Kazakhstan"],
  }),
  app({ id: "a5", stage: "new", appliedAt: "2026-11-30T08:55:00+05:00", version: 1, o: ["o3", "Data Analyst Intern", "Steppe Bank", "closed"] }),
  app({ id: "a6", stage: "offer", appliedAt: "2026-11-25T14:20:00+05:00", version: 5, stageChangedAt: "2026-12-07T09:05:00+05:00", o: ["o6", "Student Researcher, Satellite Imagery for Crop Monitoring", "SEDS Lab"] }),
  app({ id: "a7", stage: "hired", appliedAt: "2026-11-20T11:00:00+05:00", version: 6, stageChangedAt: "2026-12-03T17:30:00+05:00", o: ["o22", "Android Developer Intern", "Dala Mobile"] }),
  app({ id: "a8", stage: "rejected", appliedAt: "2026-11-24T19:25:00+05:00", version: 3, stageChangedAt: "2026-12-04T10:00:00+05:00", o: ["o2", "Research Assistant, Kazakh Language Models", "ILT"] }),
  app({
    id: "a9", stage: "withdrawn", appliedAt: "2026-11-26T13:05:00+05:00", version: 3, stageChangedAt: "2026-11-29T20:12:00+05:00", withdrawnAt: "2026-11-29T20:12:00+05:00",
    o: ["o12", "Research Assistant, Physics of Materials", "Saryarka University"],
  }),
];

/** One application shown without a note and a CV that has since been replaced on the profile */
export const LONG_TITLE_APPLICATION: StudentApplication = app({
  id: "a10", stage: "interview", appliedAt: "2026-12-03T10:00:00+05:00", version: 2,
  note: "Dear hiring team, I study applied data analysis for public administration and social policy at the Eurasia Steppe National University and have just finished a thesis on eight years of open regional budget data. I would be glad to talk about how I could help your analysts.",
  cv: cv("Aigerim_Abdrakhmanova-Sultanbekova_CV_2026_final.pdf", 211_000),
  interview: { at: "2026-12-12T10:00:00+05:00", location: "https://meet.example.test/very-long-address/interview-with-the-research-and-analytics-team-room-3?pwd=0123456789abcdef", note: null },
  o: ["o13", "Junior Research and Analytics Specialist, Regional Policy and Public Administration Programme", "Eurasia Steppe National University"],
});
