import { useSkillsPage } from "./useSkillsPage";
import { SkillsView } from "./views/SkillsView";

/** S2 — /app/profile/skills: find skills in the CV, review them and edit the list. The View renders StudentLayout itself. */
export function SkillsPage() {
  return <SkillsView {...useSkillsPage()} />;
}
