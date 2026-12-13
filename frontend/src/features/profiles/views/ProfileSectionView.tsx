import type { FormEvent } from "react";
import { StudentLayout } from "@/app/layouts";
import { PageBody } from "@/components/layout";
import { Icon } from "@/components/icons";
import { BackLink, Button, Card, Container, EmptyState, PageHeader } from "@/components/ui";
import {
  studentErrorLabels, type LoadState, type ProfileCatalog, type ProfileFormAlert, type StudentErrors, type StudentValues,
} from "../model";
import { sectionTitle, type FormSectionId } from "../sections";
import { AboutField, CityField, ContactFields, ErrorSummary, FullNameField, LanguageRows, LeaveDialog, LookingForFields, StudyFields } from "./parts";
import { FieldsSkeleton, FormActions, SaveAlert, type BackTo } from "./edit-parts";
import styles from "./edit-sections.module.css";

export type ProfileSectionViewProps = {
  section: FormSectionId;
  state: LoadState;
  /** The whole form's values; the section shows only its own fields */
  values: StudentValues;
  errors?: StudentErrors;
  /** 409 version_conflict → "conflict"; network / 5xx → "save-error" */
  formAlert?: ProfileFormAlert;
  saving?: boolean;
  /** The "Leave without saving?" dialog is open (router blocker or Cancel with changes) */
  leaveOpen?: boolean;
  catalog: ProfileCatalog;
  /** Where Cancel and the back link lead: My profile ("Profile"), or the page that sent the student ("Profile analysis", "Career") */
  back: BackTo;
  onChange: (patch: Partial<StudentValues>) => void;
  onSave: () => void;
  onCancel: () => void;
  onLeaveCancel: () => void;
  onLeaveConfirm: () => void;
  onLoadLatest?: () => void;
  onRetry?: () => void;
};

const SKELETON_FIELDS: Record<FormSectionId, number> = { "about-you": 3, studies: 5, "looking-for": 3, languages: 2, contacts: 6 };

/**
 * S2 — /app/profile/edit/<section>. Archetype: Form, reference /styleguide/templates/form (one Card of fields).
 * PageHeader (back link · section name) → one Card padding=lg: the section's fields, a message when a save was refused, then
 * Cancel (secondary) and Save (the one primary) in the flow of the page. Nothing floats, nothing sticks.
 * Ids: `city` and `about` (About you), `gpa` (Studies): "Add" links on My profile focus them.
 */
export function ProfileSectionView(p: ProfileSectionViewProps) {
  const title = sectionTitle(p.section);
  const header = <PageHeader eyebrow={<BackLink to={p.back.to}>{p.back.label}</BackLink>} title={title} />;

  if (p.state !== "ready") {
    return (
      <StudentLayout>
        <Container width="content">
          {header}
          <PageBody aria-busy={p.state === "loading" || undefined}>
            <Card padding={p.state === "loading" ? "lg" : undefined}>
              {p.state === "loading" ? (
                <FieldsSkeleton fields={SKELETON_FIELDS[p.section]} />
              ) : (
                <EmptyState
                  tone="error"
                  title="Couldn't load this section"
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

  const common = { values: p.values, errors: p.errors, onChange: p.onChange };
  const only = {
    "about-you": ["fullName", "city", "about"],
    studies: ["university", "major", "degree", "studyYear", "gpa"],
    "looking-for": ["positionTypes", "fieldChoice", "fields"],
    languages: [],
    contacts: ["phone", "whatsapp", "telegram", "linkedin", "github", "website"],
  }[p.section] as (keyof StudentValues)[];
  const labels = p.section === "languages"
    ? studentErrorLabels(p.errors).filter((l) => l.startsWith("Language"))
    : studentErrorLabels(p.errors, only as Parameters<typeof studentErrorLabels>[1]);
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
            <form className={styles.formStack} onSubmit={submit} aria-label={title} noValidate data-testid="section-form" data-section-form={p.section}>
              {p.section === "about-you" && (
                <>
                  <FullNameField {...common} />
                  <div id="city"><CityField value={p.values.city} error={p.errors?.city} cities={p.catalog.cities} onChange={(city) => p.onChange({ city })} testId="student-city" /></div>
                  <div id="about"><AboutField {...common} /></div>
                </>
              )}
              {p.section === "studies" && <StudyFields {...common} catalog={p.catalog} />}
              {p.section === "looking-for" && <LookingForFields {...common} catalog={p.catalog} />}
              {p.section === "languages" && <LanguageRows {...common} catalog={p.catalog} />}
              {p.section === "contacts" && <ContactFields {...common} />}
              <SaveAlert alert={p.formAlert} onLoadLatest={p.onLoadLatest} />
              <FormActions saving={p.saving} onCancel={p.onCancel} />
            </form>
          </Card>
        </PageBody>
      </Container>
      <LeaveDialog open={Boolean(p.leaveOpen)} onCancel={p.onLeaveCancel} onConfirm={p.onLeaveConfirm} />
    </StudentLayout>
  );
}
