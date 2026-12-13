import { useNavigate } from "react-router";
import { StudentLayout } from "@/app/layouts";
import { PageBody } from "@/components/layout";
import { Icon } from "@/components/icons";
import { Alert, BackLink, Button, Card, Container, EmptyState, PageHeader } from "@/components/ui";
import type { LoadState } from "../model";
import { ENTRY_NOUN, type EntryItem, type EntrySectionId } from "../sections";
import { Tile, TileSkeleton, type BackTo } from "./edit-parts";
import styles from "./edit-sections.module.css";

export type ProfileEntriesViewProps = {
  kind: EntrySectionId;
  state: LoadState;
  /** In the order My profile shows them: projects as stored, work experience by dates */
  entries: EntryItem[];
  /** 10: at this count the Add button is gone and the header says why */
  max: number;
  /** The address of an entry that does not exist was opened: one quiet note, the list below it */
  notFound?: boolean;
  /** "Profile" (My profile) by default, or "Profile analysis" / "Career" */
  back: BackTo;
  /** The new-entry form */
  addTo: string;
  onRetry?: () => void;
};

const COPY = {
  projects: {
    icon: "project" as const,
    emptyTitle: "No projects added",
    emptyText: "A course project, a bot or a site you built can go here.",
    notFound: "That project wasn't found. It may have been removed.",
  },
  experience: {
    icon: "experience" as const,
    emptyTitle: "No work experience added",
    emptyText: "Internships, jobs, volunteering and freelance work can go here.",
    notFound: "That work experience entry wasn't found. It may have been removed.",
  },
};

/**
 * S3 / S5 — /app/profile/edit/projects, /app/profile/edit/experience. Archetype: Form (index of one section's entries).
 * PageHeader (back link · section name · the one primary "Add …") → entries as tiles, one per line (a tile opens its form).
 * Empty: one Card with an EmptyState and the primary there (the header has none). At 10 entries the button is gone and the
 * description says what to do.
 */
export function ProfileEntriesView(p: ProfileEntriesViewProps) {
  const navigate = useNavigate();
  const noun = ENTRY_NOUN[p.kind];
  const copy = COPY[p.kind];
  const ready = p.state === "ready";
  const full = ready && p.entries.length >= p.max;
  const addButton = (
    <Button size="sm" icon={<Icon name="add" />} onClick={() => navigate(p.addTo)} data-testid="add-entry">{noun.add}</Button>
  );

  return (
    <StudentLayout>
      <Container width="content">
        <PageHeader
          eyebrow={<BackLink to={p.back.to}>{p.back.label}</BackLink>}
          title={noun.listTitle}
          description={full ? `You've added ${p.max}, the maximum. Open one to remove it before adding another.` : undefined}
          actions={ready && p.entries.length > 0 && !full ? addButton : undefined}
        />
        <PageBody aria-busy={p.state === "loading" || undefined}>
          {p.notFound && <Alert tone="info" data-testid="entry-not-found">{copy.notFound}</Alert>}
          {p.state === "error" ? (
            <Card>
              <EmptyState
                tone="error"
                title="Couldn't load your profile"
                description="Check your connection and try again."
                actions={<Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
              />
            </Card>
          ) : p.state === "loading" ? (
            <ul className={styles.tiles} data-single>
              {[0, 1, 2].map((i) => <TileSkeleton key={i} />)}
            </ul>
          ) : p.entries.length === 0 ? (
            <Card>
              <EmptyState icon={<Icon name={copy.icon} size={20} />} title={copy.emptyTitle} description={copy.emptyText} actions={addButton} />
            </Card>
          ) : (
            <ul className={styles.tiles} data-single aria-label={noun.listTitle} data-testid="entry-list">
              {p.entries.map((e) => (
                <Tile key={e.id} to={e.to} icon={copy.icon} title={e.title} value={e.meta} entry oneLine={p.kind === "projects"} testId="entry-tile" dataId={e.id} />
              ))}
            </ul>
          )}
        </PageBody>
      </Container>
    </StudentLayout>
  );
}
