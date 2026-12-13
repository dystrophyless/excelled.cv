import { useNavigate } from "react-router";
import { Section, Stack } from "@/components/layout";
import { SkillChip } from "@/components/domain";
import { Icon } from "@/components/icons";
import { Alert, Button, Skeleton } from "@/components/ui";
import { plural } from "../model";
import styles from "./skills.module.css";

export type ProfileSkillsProps = {
  /** Skills load on their own (GET /student/skills); the rest of the profile stays usable */
  state: "loading" | "error" | "ready";
  /** Confirmed skills, in the student's order */
  skills: string[];
  /** Suggestions from the CV that wait for review (never shown as skills) */
  suggestionCount: number;
  /** A CV is stored: the empty prompt may mention finding skills in it */
  hasCv: boolean;
  routes: { skills: string };
  onRetry?: () => void;
};

/**
 * S1 — the Skills section of the profile card (/app/profile), between Education and Projects.
 * Saved skills as plain chips. Suggestions waiting for review are only a pointer to the Skills page — never chips here,
 * so nothing looks saved before it is. Empty: an invitation, not a hole. Load error: inline retry, never "no skills".
 */
export function ProfileSkillsSection({ state, skills, suggestionCount, hasCv, routes, onRetry }: ProfileSkillsProps) {
  const navigate = useNavigate();
  const go = () => navigate(routes.skills);

  let body;
  if (state === "loading") {
    body = (
      <div className={styles.chips} aria-hidden="true" data-testid="profile-skills-loading">
        {[72, 96, 64, 84, 76, 56].map((w, i) => <Skeleton key={i} width={w} height={26} radius="var(--radius-pill)" />)}
      </div>
    );
  } else if (state === "error") {
    body = (
      <Alert
        tone="error"
        title="Couldn't load your skills"
        data-testid="profile-skills-error"
        action={<Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={onRetry}>Try again</Button>}
      >
        Check your connection and try again.
      </Alert>
    );
  } else {
    body = (
      <Stack gap={16}>
        {skills.length > 0 && (
          <ul className={styles.chips} aria-label="Skills" data-testid="profile-skills">
            {skills.map((s) => <li key={s} className={styles.chipItem}><SkillChip name={s} /></li>)}
          </ul>
        )}
        {suggestionCount > 0 && (
          <Alert
            tone="info"
            title={`${plural(suggestionCount, "skill", "skills")} found in your CV`}
            data-testid="profile-skills-waiting"
            action={<Button variant="secondary" size="sm" onClick={go}>Review skills</Button>}
          >
            They aren't on your profile until you review and save them.
          </Alert>
        )}
        {skills.length === 0 && suggestionCount === 0 && (
          <div className={styles.emptyPrompt} data-testid="profile-skills-empty">
            <p className={styles.emptyText}>
              {hasCv
                ? "Add the skills you'd be happy to use at work. Type them yourself, or let Novio suggest some from your CV."
                : "Add the skills you'd be happy to use at work. There are no levels, just yes or no."}
            </p>
            <Button variant="secondary" size="sm" icon={<Icon name="add" />} onClick={go}>Add skills</Button>
          </div>
        )}
      </Stack>
    );
  }

  return (
    <Section
      key="skills"
      title="Skills"
      data-testid="profile-skills-section"
      aria-busy={state === "loading" || undefined}
      actions={state === "ready" && skills.length > 0 ? <span className={styles.editAction}><Button variant="ghost" size="sm" icon={<Icon name="edit" />} aria-label="Edit skills" onClick={go}>Edit</Button></span> : undefined}
    >
      {body}
    </Section>
  );
}
