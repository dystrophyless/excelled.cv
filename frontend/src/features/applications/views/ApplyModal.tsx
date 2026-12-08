import { useState } from "react";
import { Stack } from "@/components/layout";
import { Icon } from "@/components/icons";
import { Alert, Button, Modal, TextareaField } from "@/components/ui";
import { usePhone } from "@/features/candidates/views/CandidateView";
import { NOTE_MAX, fileSize, type SentCv } from "../model";
import styles from "./applications.module.css";

/*
 * Apply (ia.md flow 2, 012 US1): a Modal with the CV that will be sent (with "View", which opens the file in a new tab)
 * and an optional note. The one primary is "Send application". Presentational: `sending` and `problem` come from the page.
 *
 *   ready      CV row + note + [Cancel] [Send application]
 *   no-cv      a warning, nothing to send: [Cancel] [Go to My profile]
 *   sending    the note is locked, the button spins
 *   network    send failed: the dialog stays, the note is kept, [Try again]
 *   paused / closed   the vacancy stopped taking applications while the dialog was open; the note is kept until Close
 *   already    an application already exists (another tab): [Close] [View applications]
 *   cv-changed the CV was replaced elsewhere (409 cv_changed): the row shows the new file, the note is kept, Send is enabled
 */

export type ApplyProblem = "network" | "paused" | "closed" | "already" | "cv-changed";

export type ApplyModalProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  company: string;
  /** null = the student has no CV */
  cv: (SentCv & { uploadedOn: string }) | null;
  sending: boolean;
  problem?: ApplyProblem;
  /** the note typed before a failed send (the dialog is remounted by the page, so it can be shown again) */
  defaultNote?: string;
  onSend: (note: string) => void;
  /** opens the student's own CV in a new tab */
  onViewCv: () => void;
  profileHref: string;
  applicationsHref: string;
  onGo: (href: string) => void;
};

export function ApplyModal(p: ApplyModalProps) {
  const [note, setNote] = useState(p.defaultNote ?? "");
  const phone = usePhone();
  const size = phone ? "md" : "sm";
  const blocked = p.problem === "paused" || p.problem === "closed" || p.problem === "already";
  return (
    <Modal
      open={p.open}
      onClose={p.onClose}
      busy={p.sending}
      dismissible={false}
      title="Apply"
      description={`${p.title} · ${p.company}`}
      footerInset="content"
      data-testid="apply-modal"
      footer={
        <>
          <Button variant="ghost" size={size} onClick={p.onClose} disabled={p.sending}>{blocked ? "Close" : "Cancel"}</Button>
          {!p.cv && <Button size={size} onClick={() => p.onGo(p.profileHref)} data-testid="go-to-profile">Go to My profile</Button>}
          {p.cv && p.problem === "already" && <Button size={size} onClick={() => p.onGo(p.applicationsHref)}>View applications</Button>}
          {p.cv && !blocked && (
            <Button size={size} loading={p.sending} onClick={() => p.onSend(note)} data-testid="send-application">
              {p.sending ? "Sending…" : p.problem === "network" ? "Try again" : "Send application"}
            </Button>
          )}
        </>
      }
    >
      <Stack gap={20}>
        {p.problem === "network" && (
          <Alert tone="error" title="Couldn't send your application" data-testid="apply-error">Check your connection and try again. Your note is kept.</Alert>
        )}
        {p.problem === "paused" && (
          <Alert tone="warning" title="Not accepting applications right now" data-testid="apply-paused">The employer paused this vacancy. Your note stays here until you close this dialog.</Alert>
        )}
        {p.problem === "closed" && (
          <Alert tone="warning" title="This vacancy is closed" data-testid="apply-closed">It stopped taking applications while you were writing. Your note stays here until you close this dialog.</Alert>
        )}
        {p.problem === "cv-changed" && (
          <Alert tone="info" title="Your CV was updated" data-testid="apply-cv-changed">Check the CV below, then send again.</Alert>
        )}
        {p.problem === "already" && (
          <Alert tone="info" title="You already applied" data-testid="apply-already">You sent an application to this opportunity earlier, maybe from another tab.</Alert>
        )}
        {p.cv ? (
          <div className={styles.cvRow} data-testid="apply-cv">
            <Icon name="cv" size={20} />
            <div className={styles.cvMain}>
              <span className={styles.cvName}>{p.cv.fileName}</span>
              <span className={styles.cvMeta}>PDF · {fileSize(p.cv.sizeBytes)} · uploaded {p.cv.uploadedOn}</span>
            </div>
            <Button variant="ghost" size="sm" onClick={p.onViewCv} data-testid="view-cv">View</Button>
          </div>
        ) : (
          <Alert tone="warning" title="Upload your CV first" data-testid="apply-no-cv">
            Employers need your CV to review an application. Upload it on My profile, then come back.
          </Alert>
        )}
        {p.cv && p.problem !== "already" && (
          <TextareaField
            label="Note to the employer"
            optional
            rows={4}
            maxLength={NOTE_MAX}
            value={note}
            disabled={p.sending || blocked}
            onChange={(e) => setNote(e.target.value)}
            hint={`${note.length} / ${NOTE_MAX}`}
          />
        )}
      </Stack>
    </Modal>
  );
}
