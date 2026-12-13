import type { FormEvent } from "react";
import { StudentLayout } from "@/app/layouts";
import { PageBody } from "@/components/layout";
import { Icon } from "@/components/icons";
import { BackLink, Button, Card, Container, EmptyState, PageHeader } from "@/components/ui";
import type { ExperiencePart, ExperienceValues } from "../experience";
import type { LoadState, ProjectPart, ProjectValues } from "../model";
import { ENTRY_NOUN, type EntrySectionId } from "../sections";
import { ErrorSummary, ExperienceFields, LeaveDialog, ProjectFields } from "./parts";
import { FieldsSkeleton, FormActions, RemoveDialog, SaveAlert, type EntryAlert, type BackTo } from "./edit-parts";
import styles from "./edit-sections.module.css";

type Common = {
  mode: "new" | "edit";
  state: LoadState;
  /** 409 → "conflict" · network → "save-error" · removed elsewhere → "gone" · 10 reached meanwhile → "limit" */
  formAlert?: EntryAlert;
  /** The entry is gone, whichever message shows (a refused Save as new may show "Couldn't save" or the limit): labels and Remove follow it. Default: `formAlert === "gone"` */
  gone?: boolean;
  saving?: boolean;
  leaveOpen?: boolean;
  removeOpen?: boolean;
  removing?: boolean;
  /** The list ("Projects", "Work experience") when the section has entries; otherwise where the student came from */
  back: BackTo;
  /** The entry's name for the Remove dialog: the project title, or "QA intern, Brightline Soft" */
  entryName: string;
  onSave: () => void;
  onCancel: () => void;
  onAskRemove: () => void;
  onKeep: () => void;
  onConfirmRemove: () => void;
  onLeaveCancel: () => void;
  onLeaveConfirm: () => void;
  onLoadLatest?: () => void;
  onRetry?: () => void;
};

export type ProfileEntryViewProps = Common & (
  | { kind: "projects"; values: ProjectValues; errors?: Partial<Record<ProjectPart, string>>; onChange: (patch: Partial<ProjectValues>) => void }
  | { kind: "experience"; values: ExperienceValues; errors?: Partial<Record<ExperiencePart, string>>; onChange: (patch: Partial<ExperienceValues>) => void }
);

const ERROR_LABEL: Record<EntrySectionId, Record<string, string>> = {
  projects: { title: "Title", description: "What it does", url: "Link" },
  experience: { role: "Role", organisation: "Organisation", kind: "Kind", start: "Start", end: "End", description: "What you did" },
};

const COPY = {
  projects: {
    edit: "Edit project", new: "New project", remove: "Remove project", removeTitle: "Remove this project?", removeLabel: "Remove project",
    goneTitle: "This project was removed elsewhere", goneSave: "Save as new project", goneBack: "Back to projects",
    goneText: "What you typed is still here. Save it as a new project, or go back to your projects.",
  },
  experience: {
    edit: "Edit work experience", new: "New work experience", remove: "Remove entry", removeTitle: "Remove this work experience?", removeLabel: "Remove entry",
    goneTitle: "This entry was removed elsewhere", goneSave: "Save as new entry", goneBack: "Back to work experience",
    goneText: "What you typed is still here. Save it as a new entry, or go back to your work experience.",
  },
} as const;

/**
 * S4 / S6 — /app/profile/edit/projects/:id|new, /experience/:id|new. Archetype: Form, reference /styleguide/templates/form.
 * PageHeader (back link · "Edit project" / "New project") → one Card padding=lg: the entry's fields, a message when a save was
 * refused, Cancel and Save in the flow of the page. "Remove …" sits below the card, left, apart from Cancel and Save, and asks first.
 * "gone" (removed elsewhere): the typed text stays; Remove disappears; Cancel becomes "Back to …", Save becomes "Save as new …".
 */
export function ProfileEntryView(p: ProfileEntryViewProps) {
  const copy = COPY[p.kind];
  const noun = ENTRY_NOUN[p.kind];
  const gone = p.gone ?? p.formAlert === "gone";
  const title = p.mode === "new" ? copy.new : copy.edit;
  const header = <PageHeader eyebrow={<BackLink to={p.back.to}>{p.back.label}</BackLink>} title={title} />;

  if (p.state !== "ready") {
    return (
      <StudentLayout>
        <Container width="content">
          {header}
          <PageBody aria-busy={p.state === "loading" || undefined}>
            <Card padding={p.state === "loading" ? "lg" : undefined}>
              {p.state === "loading" ? (
                <FieldsSkeleton fields={p.kind === "projects" ? 3 : 5} />
              ) : (
                <EmptyState
                  tone="error"
                  title={`Couldn't load this ${p.kind === "projects" ? "project" : "entry"}`}
                  description="Check your connection and try again."
                  actions={<Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
                />
              )}
            </Card>
          </PageBody>
        </Container>
      </StudentLayout>
    );
  }

  const labels = Object.keys(p.errors ?? {}).filter((k) => (p.errors as Record<string, string | undefined>)[k]).map((k) => ERROR_LABEL[p.kind][k]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!p.saving) p.onSave();
  };

  return (
    <StudentLayout>
      <Container width="content">
        {header}
        <PageBody>
          <ErrorSummary labels={labels} />
          <Card padding="lg">
            <form className={styles.formStack} onSubmit={submit} aria-label={title} noValidate data-testid="entry-form" data-section-form={p.kind}>
              {p.kind === "projects" ? (
                <ProjectFields value={p.values} errors={p.errors} onChange={p.onChange} />
              ) : (
                <ExperienceFields value={p.values} errors={p.errors} onChange={p.onChange} />
              )}
              <SaveAlert alert={p.formAlert} onLoadLatest={p.mode === "new" ? undefined : p.onLoadLatest} conflictText={p.mode === "new" ? "Nothing was saved. Save again to add it." : undefined} goneTitle={copy.goneTitle} goneText={copy.goneText} limitTitle={noun.limit} />
              <FormActions cancelLabel={gone ? copy.goneBack : "Cancel"} saveLabel={gone ? copy.goneSave : "Save"} saving={p.saving} onCancel={p.onCancel} />
            </form>
          </Card>
          {p.mode === "edit" && !gone && (
            <div className={styles.removeZone}>
              <Button variant="ghost" size="sm" icon={<Icon name="delete" />} onClick={p.onAskRemove} data-testid="remove-entry">{copy.remove}</Button>
            </div>
          )}
        </PageBody>
      </Container>
      <RemoveDialog
        open={Boolean(p.removeOpen)}
        title={copy.removeTitle}
        description={`“${p.entryName}” will be removed from your profile. This can't be undone.`}
        confirmLabel={copy.removeLabel}
        removing={p.removing}
        onKeep={p.onKeep}
        onConfirm={p.onConfirmRemove}
      />
      <LeaveDialog open={Boolean(p.leaveOpen)} onCancel={p.onLeaveCancel} onConfirm={p.onLeaveConfirm} />
    </StudentLayout>
  );
}
