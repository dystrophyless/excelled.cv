/** Paths of 011 (design-system/ia.md): the list and the candidate page live under the vacancy. */
export const vacancyPath = (id: string) => `/company/vacancies/${id}`;
export const vacancyEditPath = (id: string) => `/company/vacancies/${id}/edit`;
export const candidatesPath = (id: string) => `/company/vacancies/${id}/candidates`;
/** `loaded` > 1 travels along, so Back from the candidate page restores the pages the employer had open. */
export const candidatePath = (id: string, profileId: string, loaded = 1) =>
  `${candidatesPath(id)}/${profileId}${loaded > 1 ? `?loaded=${loaded}` : ""}`;
/** "← Candidates" from a candidate: the list with the pages that were open and the row to come back to. */
export const backToListPath = (id: string, profileId: string, loaded = 1) =>
  `${candidatesPath(id)}?${loaded > 1 ? `loaded=${loaded}&` : ""}from=${profileId}`;
