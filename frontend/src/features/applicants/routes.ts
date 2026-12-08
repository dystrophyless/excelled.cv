/** 012 paths (design-system/ia.md): the applicant page lives under the vacancy. */
export const vacancyPath = (id: string) => `/company/vacancies/${id}`;
export const applicantPath = (vacancyId: string, applicationId: string, stage?: string) =>
  `${vacancyPath(vacancyId)}/applicants/${applicationId}${stage && stage !== "new" ? `?stage=${stage}` : ""}`;
/** "← Applicants": the vacancy page with the stage tab and the row to come back to. */
export const backToApplicantsPath = (vacancyId: string, applicationId: string, stage: string) =>
  `${vacancyPath(vacancyId)}?${stage !== "new" ? `stage=${stage}&` : ""}from=${applicationId}`;
