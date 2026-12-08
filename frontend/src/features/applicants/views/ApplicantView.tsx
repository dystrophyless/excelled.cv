import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { EmployerLayout } from "@/app/layouts";
import { PageBody, Section, Stack, TwoColumn } from "@/components/layout";
import { FactList, MatchBreakdown, MatchPercent, StatusTag, type Fact } from "@/components/domain";
import { Icon } from "@/components/icons";
import { Alert, BackLink, Button, Card, Container, DropdownMenu, EmptyState, ExternalLink, Modal, PageHeader, Skeleton, Tray, type MenuItem } from "@/components/ui";
import { useRestoreFocus } from "@/lib/focus";
import { dayOf, fileSize, isUrl, whenOf, type Stage } from "@/features/applications/model";
import { ContactsJump, CandidateProfileCard, usePhone } from "@/features/candidates/views/CandidateView";
import { optionLabel, studyHeadline, type ProfileCatalog } from "@/features/profiles/model";
import {
  NEXT_STEP, STAGES, STAGE_LABEL, isWithdrawn,
  type Applicant, type ApplicantProfile, type ApplicantState, type InterviewInput, type WithdrawnApplicant,
} from "../model";
import { InterviewDialog, type InterviewDialogProps } from "./InterviewDialog";
import styles from "./applicants.module.css";

/*
 * S6 — /company/vacancies/:id/applicants/:applicationId. Archetype: Detail (employer), reference /styleguide/templates/candidate.
 * PageHeader (BackLink "Applicants" · name · studies, city, applied date) → TwoColumn end 360 sticky:
 *   main  = Section "Application" (Card: the note + the CV that was sent with Download CV) · the profile Card shared with 011
 *   aside = Tray (header: the vacancy · stage tag | card: percent + Required / Nice to have split, the interview when there is
 *           one | footer: "⋯" other stages + the one primary: the next step)
 * A stage change is at once (no confirmation); Interview opens the dialog (date, time, link or place, note). Withdrawn = one
 * reduced card. Below 1024 the tray comes first. The student's own CV changes never touch the copy sent.
 */

export type ApplicantViewProps = {
  state: ApplicantState;
  applicant?: Applicant;
  catalog: ProfileCatalog;
  vacancy: { id: string; title: string };
  /** a stage change was refused because the applicant changed since the page loaded (409 application_changed) */
  stale?: boolean;
  onReload?: () => void;
  /** the stage a running change is moving to: its button spins, the others wait */
  moving?: Stage;
  /** "Download CV" is running */
  downloading?: boolean;
  /** stage change without a dialog (everything but Interview) */
  onMove: (to: Exclude<Stage, "interview" | "withdrawn">) => void;
  /** invite (from another stage) or edit (already in Interview) */
  /** may return a promise: the dialog stays open (and shows `interviewError`) until it resolves to true */
  onSaveInterview: (input: InterviewInput, mode: "invite" | "edit") => void | Promise<boolean>;
  interviewBusy?: boolean;
  interviewError?: InterviewDialogProps["serverError"];
  /** the interview dialog opened or closed: a refusal belongs to the session it happened in */
  onInterviewReset?: () => void;
  /** today, ISO date: the earliest interview date */
  today: string;
  onDownloadCv: () => void;
  onRetry?: () => void;
  routes: { vacancy: string };
  /** prototype: open the interview dialog on first render */
  initialDialog?: "invite" | "edit" | "reject";
};

export function ApplicantView(p: ApplicantViewProps) {
  const navigate = useNavigate();
  const phone = usePhone();
  const [dialog, setDialog] = useState<"invite" | "edit" | null>(p.initialDialog === "invite" || p.initialDialog === "edit" ? p.initialDialog : null);
  const [confirmReject, setConfirmReject] = useState(p.initialDialog === "reject");
  const focus = useRestoreFocus();
  const openDialog = (kind: "invite" | "edit") => {
    focus.remember();
    p.onInterviewReset?.();
    setDialog(kind);
  };
  const closeDialog = () => {
    p.onInterviewReset?.();
    setDialog(null);
    focus.restore();
  };
  const openReject = () => {
    focus.remember();
    setConfirmReject(true);
  };
  const closeReject = () => {
    setConfirmReject(false);
    focus.restore();
  };
  const size = phone ? "md" : "sm";
  const back = <BackLink to={p.routes.vacancy}>Applicants</BackLink>;

  if (p.state === "not-available" || (p.state === "ready" && !p.applicant)) {
    return (
      <Shell>
        <PageHeader eyebrow={back} title="Applicant" />
        <PageBody>
          <Card padding="lg">
            <EmptyState
              icon={<Icon name="candidate" size={20} />}
              title="This applicant is not available"
              description="Go back to the vacancy to see who you can open."
              actions={<Button onClick={() => navigate(p.routes.vacancy)}>Back to applicants</Button>}
              data-testid="applicant-not-available"
            />
          </Card>
        </PageBody>
      </Shell>
    );
  }

  if (p.state === "error") {
    return (
      <Shell>
        <PageHeader eyebrow={back} title="Applicant" />
        <PageBody>
          <Card padding="lg">
            <EmptyState
              tone="error"
              title="Couldn't load this applicant"
              description="Check your connection and try again."
              actions={<Button variant="secondary" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
              data-testid="applicant-error"
            />
          </Card>
        </PageBody>
      </Shell>
    );
  }

  if (p.state === "loading" || !p.applicant) return <ApplicantSkeleton back={back} />;

  if (isWithdrawn(p.applicant)) return <WithdrawnView a={p.applicant} back={back} />;

  const a = p.applicant;
  const city = optionLabel(p.catalog.cities, a.city);
  const facts: Fact[] = [
    { icon: "education", label: studyHeadline(a, p.catalog.degrees) },
    ...(city ? [{ icon: "location" as const, label: city }] : []),
  ];
  const m = a.match;
  const busy = p.moving !== undefined;
  const next = NEXT_STEP[a.stage];

  const request = (to: Stage) => {
    if (to === "interview") openDialog("invite");
    else if (to === "rejected") openReject();
    else if (to !== "withdrawn") p.onMove(to);
  };
  const menu: MenuItem[] = [];
  STAGES.filter((s) => s !== a.stage && s !== next?.to && s !== "withdrawn").forEach((s) => {
    if (s === "rejected" && menu.length > 0) menu.push("separator");
    menu.push({ id: s, label: s === "interview" ? "Invite to interview" : `Move to ${STAGE_LABEL[s]}`, onSelect: () => request(s) });
  });

  const stageBlock = (
    <Tray
      data-testid="decision-panel"
      header={
        <div className={styles.headerRow}>
          <span className={styles.forVacancy}>For {a.vacancy.title}</span>
          <StatusTag status={a.stage === "new" ? "applied" : a.stage} label={STAGE_LABEL[a.stage]} />
        </div>
      }
      footer={
        <div className={styles.footerRow} data-testid="stage-actions">
          <span className={styles.footerNote}>{a.stage === "new" ? "Waiting for you" : `Since ${dayOf(a.stageChangedAt)}`}</span>
          <span className={styles.footerActions}>
            <DropdownMenu
              trigger={(t) => <Button {...t} variant="secondary" size={size} icon={<Icon name="more" />} aria-label="Move to another stage" disabled={busy || p.stale} />}
              items={menu}
            />
            {next && (
              <Button
                size={size}
                loading={p.moving === next.to}
                disabled={(busy && p.moving !== next.to) || p.stale}
                onClick={() => request(next.to)}
                data-testid="next-step"
              >
                {next.label}
              </Button>
            )}
          </span>
        </div>
      }
    >
      <div className={styles.asideBlock}>
        {m ? (
          <>
            <div>
              <MatchPercent percent={m.percent} size="lg" label="candidate match" />
              <p className={styles.caption} data-testid="match-caption">Based on the skills the student saved and the fields they look for. Not an assessment of the student.</p>
            </div>
            <div className={styles.divider} />
            <MatchBreakdown required={m.required} nice={m.nice} subject="candidate" />
            <p className={styles.fieldNote} data-testid="field-match" data-match={m.fieldMatch}>
              <Icon name={m.fieldMatch ? "check" : "close"} size={14} />
              {m.fieldMatch ? "In a field the candidate looks for" : "Not in a field the candidate looks for"}
            </p>
          </>
        ) : (
          <p className={styles.caption} data-testid="no-match">No match percent: this vacancy lists no skills to compare.</p>
        )}
        {a.stage === "interview" && a.interview && (
          <>
            <div className={styles.divider} />
            <div className={styles.interviewBlock} data-testid="interview-details">
              <div className={styles.interviewLabel}>
                <span className={styles.label}>Interview</span>
                <Button variant="ghost" size="sm" icon={<Icon name="edit" />} disabled={busy || p.stale} onClick={() => openDialog("edit")} data-testid="edit-interview">Edit details</Button>
              </div>
              <p className={styles.interviewLine}><Icon name="interview" size={16} /><span>{whenOf(a.interview.at)}</span></p>
              <p className={styles.interviewLine}>
                <Icon name={isUrl(a.interview.location) ? "link" : "location"} size={16} />
                <span>{isUrl(a.interview.location) ? <ExternalLink href={a.interview.location}>{a.interview.location.replace(/^https?:\/\//i, "")}</ExternalLink> : a.interview.location}</span>
              </p>
              {a.interview.note && <p className={styles.interviewNote}>{a.interview.note}</p>}
            </div>
          </>
        )}
      </div>
    </Tray>
  );

  return (
    <Shell>
      <PageHeader eyebrow={back} title={a.fullName} description={<FactList facts={facts} trailing={phone ? undefined : <ContactsJump />} />} />
      <PageBody>
        {p.stale && (
          <Alert
            tone="warning"
            title="This applicant was updated"
            data-testid="stale-notice"
            action={<Button variant="secondary" size="sm" onClick={p.onReload}>Reload</Button>}
          >
            Reload to see the current stage.
          </Alert>
        )}
        <TwoColumn
          sticky
          asideFirstOnMobile
          aside={stageBlock}
          main={
            <Stack gap={24}>
              <Section title="Application" actions={<span className={styles.label} data-testid="applied-on">Applied {dayOf(a.appliedAt)}</span>}>
                <Card padding="lg" data-testid="application-card">
                  <div className={styles.application}>
                    <Stack gap={6}>
                      <span className={styles.label}>Note from the student</span>
                      {a.note ? <p className={styles.noteText} data-testid="applicant-note">{a.note}</p> : <p className={`${styles.noteText} ${styles.noteMuted}`} data-testid="applicant-note">No note.</p>}
                    </Stack>
                    <Stack gap={6}>
                      <span className={styles.label}>CV sent on {dayOf(a.cv.copiedAt)}</span>
                      <div className={styles.cvRow} data-testid="applicant-cv">
                        <Icon name="cv" size={20} />
                        <div className={styles.cvMain}>
                          <span className={styles.cvName}>{a.cv.fileName}</span>
                          <span className={styles.cvMeta}>PDF · {fileSize(a.cv.sizeBytes)}</span>
                        </div>
                        <Button variant="secondary" size="sm" icon={<Icon name="download" />} loading={p.downloading} onClick={() => !p.downloading && p.onDownloadCv()}>Download CV</Button>
                      </div>
                    </Stack>
                  </div>
                </Card>
              </Section>
              <CandidateProfileCard candidate={{ ...a, profileId: a.id, cv: null, match: a.match ?? NO_MATCH }} catalog={p.catalog} />
            </Stack>
          }
        />
      </PageBody>
      {confirmReject && (
        <Modal
          open
          onClose={closeReject}
          title="Mark as Not selected?"
          description={`${a.fullName} will get an email saying they were not selected for ${a.vacancy.title}. The email can't be taken back. You can still move them to another stage later.`}
          footer={
            <>
              <Button variant="secondary" size={size} data-autofocus onClick={closeReject}>Keep as {STAGE_LABEL[a.stage]}</Button>
              <Button size={size} data-testid="confirm-reject" onClick={() => { closeReject(); p.onMove("rejected"); }}>Mark as Not selected</Button>
            </>
          }
          data-testid="reject-dialog"
        />
      )}
      {dialog && (
        <InterviewDialog
          key={dialog}
          mode={dialog}
          name={a.fullName}
          today={p.today}
          busy={p.interviewBusy}
          serverError={p.interviewError}
          initial={dialog === "edit" && a.interview ? initialOf(a.interview) : undefined}
          onCancel={closeDialog}
          onSubmit={(input) => {
            const done = p.onSaveInterview(input, dialog);
            if (done) void done.then((ok) => { if (ok) { setDialog(null); focus.restore(); } });
            else { setDialog(null); focus.restore(); }
          }}
        />
      )}
    </Shell>
  );
}

/** the profile card does not read the match; this only satisfies its type when the server sent none */
const NO_MATCH = { percent: 0, fieldMatch: false, required: null, nice: null };

/** Edit starts from what the student sees now (the viewer's local date and time). */
function initialOf(iv: NonNullable<ApplicantProfile["interview"]>): InterviewInput {
  const d = new Date(iv.at);
  const two = (n: number) => String(n).padStart(2, "0");
  return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}`, location: iv.location, note: iv.note ?? "" };
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <EmployerLayout>
      <Container>{children}</Container>
    </EmployerLayout>
  );
}

/** A withdrawn application: name and dates only. No contacts, CV, note or actions (FR-012). */
function WithdrawnView({ a, back }: { a: WithdrawnApplicant; back: ReactNode }) {
  return (
    <EmployerLayout>
      <Container width="content">
        <PageHeader
          eyebrow={back}
          title={a.fullName}
          description={
            <span className={styles.withdrawn}>
              <span><StatusTag status="withdrawn" /></span>
              <span>Applied {dayOf(a.appliedAt)} · withdrew {dayOf(a.withdrawnAt)}</span>
            </span>
          }
        />
        <PageBody>
          <Card padding="lg">
            <EmptyState
              icon={<Icon name="candidate" size={20} />}
              title="This applicant withdrew"
              description="Their profile, contacts, CV and note are no longer shared. The row stays in Withdrawn so your counts add up."
              data-testid="applicant-withdrawn"
            />
          </Card>
        </PageBody>
      </Container>
    </EmployerLayout>
  );
}

function ApplicantSkeleton({ back }: { back: ReactNode }) {
  return (
    <Shell>
      <PageHeader eyebrow={back} title={<Skeleton width={280} height={26} />} description={<Skeleton width={320} height={14} />} />
      <PageBody aria-busy="true" data-testid="applicant-loading">
        <span className="sr-only">Loading applicant</span>
        <TwoColumn
          sticky
          asideFirstOnMobile
          aside={
            <Tray header={<Skeleton width={180} height={14} />} footer={<Skeleton width={120} height={12} />}>
              <Stack gap={14}><Skeleton width={150} height={36} /><Skeleton height={12} /><Skeleton height={1} /><Skeleton width="60%" height={14} /><Skeleton height={26} /><Skeleton height={26} /></Stack>
            </Tray>
          }
          main={
            <Stack gap={24}>
              <Card padding="lg"><Stack gap={12}><Skeleton width={160} height={16} /><Skeleton height={14} /><Skeleton height={14} width="80%" /><Skeleton height={48} /></Stack></Card>
              <Card padding="lg">
                <Stack gap={24}>
                  {[1, 2, 3].map((i) => (
                    <Stack key={i} gap={12}><Skeleton width={96} height={16} /><Skeleton height={14} /><Skeleton height={14} width="80%" /></Stack>
                  ))}
                </Stack>
              </Card>
            </Stack>
          }
        />
      </PageBody>
    </Shell>
  );
}
