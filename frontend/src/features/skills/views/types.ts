import {
  hasSkill, sameSkill, SKILL_LIMITS,
  type SkillAddError, type SkillsAnalysis, type SkillsCv, type SkillsError, type SkillsLoadState, type SkillsNotice,
} from "../model";

export type SkillsConfirm = "leave" | "discard" | "dismiss";

export type SkillsViewProps = {
  state: SkillsLoadState;
  /** Confirmed skills as stored (the baseline of "unsaved") */
  saved: string[];
  /** Suggestions from the CV that wait for review */
  suggestions: string[];
  cv: SkillsCv | null;
  analysis: SkillsAnalysis;
  limits?: typeof SKILL_LIMITS;
  /** Known skills offered by the "Add a skill" field (own values are allowed too) */
  options: string[];
  /** The typed text of the "Add a skill" field (also when cleared): the page searches the known skills and passes the result as `options` */
  onQuery?: (query: string) => void;
  /** The known skills for the typed text are on their way (the list keeps the previous ones meanwhile) */
  optionsLoading?: boolean;
  /** The list as the student has it now: saved, minus removed, plus added by hand (not saved until Save) */
  draft: string[];
  /** Suggestions the student selected (not saved until Save) */
  picked: string[];
  /** Why the last typed skill was not added; everything else entered stays */
  addError?: SkillAddError | null;
  /** The server's clock when this state was read (API: `now`); the elapsed time counts against it, so a reload continues truthfully */
  serverNow: string;
  /** Show the notice and "Find skills" at once (otherwise, with suggestions waiting, behind "Search again") */
  defaultSearchOpen?: boolean;
  /** Changes after every successful add: the field empties and keeps focus */
  inputKey?: number;
  busy?: "saving" | "dismissing";
  error?: SkillsError;
  notice?: SkillsNotice;
  /** The dialog that is open */
  confirm?: SkillsConfirm | null;
  routes: { profile: string; cv: string; signIn: string };
  /** The back link's label when opened from elsewhere (008: "Profile analysis"); default "My profile" */
  backLabel?: string;
  onFind: () => void;
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
  onPick: (names: string[]) => void;
  onSave: () => void;
  onAskDiscard: () => void;
  onAskLeave: () => void;
  onAskDismiss: () => void;
  onConfirm: () => void;
  onCancelConfirm: () => void;
  onClearAddError?: () => void;
  onRetryLoad?: () => void;
  onDismissError?: () => void;
  onDismissNotice?: () => void;
  onGoTo: (to: string) => void;
};

/** Draft versus stored: what Save would add and remove. */
export function skillChanges(saved: string[], draft: string[], picked: string[]) {
  const added = draft.filter((s) => !hasSkill(saved, s)).length + picked.length;
  const removed = saved.filter((s) => !hasSkill(draft, s)).length;
  const reordered = draft.length === saved.length && !draft.every((s, i) => sameSkill(s, saved[i]));
  return { added, removed, dirty: added > 0 || removed > 0 || reordered };
}
