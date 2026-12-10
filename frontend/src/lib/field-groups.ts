/*
 * 014: the one field list is shown in two sections everywhere it is picked (design-system: grouped pickers).
 * The API gives each field a `group` (it · non_it · other). Other is the last entry of the non-IT section, so a picker
 * has two headings, never a third one with a single row. A catalog without `group` (older mocks) stays one flat list.
 */
export type FieldGroup = "it" | "non_it" | "other";

export const FIELD_SECTIONS = { it: "IT fields", nonIt: "Non-IT fields" } as const;

type Grouped = { group?: FieldGroup };

/** The section heading of a field, or undefined while the catalog carries no groups. */
export function sectionOf(o: Grouped): string | undefined {
  if (!o.group) return undefined;
  return o.group === "it" ? FIELD_SECTIONS.it : FIELD_SECTIONS.nonIt;
}

/** `[IT fields, Non-IT fields (+ Other last)]`; the second list is empty for a catalog without groups. */
export function splitSections<T extends Grouped>(options: T[]): { it: T[]; nonIt: T[]; grouped: boolean } {
  if (!options.some((o) => o.group)) return { it: options, nonIt: [], grouped: false };
  return {
    it: options.filter((o) => o.group === "it"),
    nonIt: options.filter((o) => o.group !== "it"),
    grouped: true,
  };
}
