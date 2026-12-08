import { useEffect, useState } from "react";
import { Stack } from "@/components/layout";
import { Alert, Button, DateField, Modal, TextareaField, TextField } from "@/components/ui";
import { NOTE_MAX } from "@/features/applications/model";
import { usePhone } from "@/features/candidates/views/CandidateView";
import { LOCATION_MAX, validateInterview, type InterviewInput } from "../model";
import styles from "./applicants.module.css";

/*
 * S7 — the interview dialog (FR-011): date, time, a link or a place, and an optional note. The same dialog invites
 * ("Invite to interview" → "Send invitation") and edits ("Edit details" → "Save changes"); the student sees the details and,
 * where the stage emails, gets the mail. A Modal of four fields (patterns.md §2): footer buttons on the tray, `overflow=visible`
 * so the DateField calendar can open past the card. Presentational: `busy` and `serverError` come from the page.
 */

export type InterviewDialogProps = {
  mode: "invite" | "edit";
  /** applicant's name, in the description */
  name: string;
  /** today, ISO date: the earliest date allowed */
  today: string;
  initial?: Partial<InterviewInput>;
  busy?: boolean;
  /** the server refused the whole request (422 at in the past → on the time field; anything else → Alert) */
  serverError?: { field?: "time"; message: string };
  onCancel: () => void;
  onSubmit: (input: InterviewInput) => void;
};

const FIELD_LABEL: Record<keyof InterviewInput, string> = { date: "Date", time: "Time", location: "Link or place", note: "Note" };

/** The first invalid control of the dialog, in page order (a DateField hands focus to its button). */
function focusFirstInvalid() {
  window.setTimeout(() => {
    document.querySelector<HTMLElement>('[data-testid="interview-dialog"] [aria-invalid="true"]')?.focus();
  }, 0);
}

export function InterviewDialog(p: InterviewDialogProps) {
  const phone = usePhone();
  const size = phone ? "md" : "sm";
  const [v, setV] = useState<InterviewInput>({ date: "", time: "", location: "", note: "", ...p.initial });
  const [errors, setErrors] = useState<Partial<Record<keyof InterviewInput, string>>>({});
  // a server refusal stays until the field it concerns is edited; the page clears it when the dialog closes or opens
  const [dismissedTime, setDismissedTime] = useState(false);
  const [dismissedAlert, setDismissedAlert] = useState(false);
  const set = (patch: Partial<InterviewInput>) => {
    setV((x) => ({ ...x, ...patch }));
    setErrors((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k, undefined])) }));
    if ("date" in patch || "time" in patch) setDismissedTime(true);
    setDismissedAlert(true);
  };
  const serverTime = !dismissedTime && p.serverError?.field === "time" ? p.serverError.message : undefined;
  const serverAlert = !dismissedAlert && p.serverError && !p.serverError.field ? p.serverError.message : undefined;
  // a refused time puts the cursor on the Time field
  useEffect(() => {
    if (serverTime) focusFirstInvalid();
  }, [serverTime]);

  const submit = () => {
    const found = validateInterview(v, p.today);
    setErrors(found);
    if (Object.keys(found).length) {
      focusFirstInvalid();
      return;
    }
    setDismissedTime(false);
    setDismissedAlert(false);
    p.onSubmit({ ...v, time: v.time.trim(), location: v.location.trim(), note: v.note.trim() });
  };
  const invalid = (Object.keys(errors) as (keyof InterviewInput)[]).filter((k) => errors[k]);

  const invite = p.mode === "invite";
  return (
    <Modal
      open
      overflow="visible"
      onClose={p.onCancel}
      busy={p.busy}
      dismissible={false}
      title={invite ? "Invite to interview" : "Edit interview details"}
      description={invite ? `${p.name} sees these details in Applications and gets them by email.` : `${p.name} sees the new details and gets an updated email.`}
      footerInset="content"
      footer={
        <>
          <Button variant="ghost" size={size} onClick={p.onCancel} disabled={p.busy}>Cancel</Button>
          <Button size={size} loading={p.busy} onClick={submit} data-testid="confirm-interview">{invite ? "Send invitation" : "Save changes"}</Button>
        </>
      }
      data-testid="interview-dialog"
    >
      <Stack gap={16}>
        {invalid.length > 1 && (
          <Alert tone="error" title={`Fix ${invalid.length} fields to ${invite ? "send" : "save"}`} data-testid="error-summary">
            {invalid.map((k) => FIELD_LABEL[k]).join(" · ")}
          </Alert>
        )}
        {serverAlert && <Alert tone="error" title="Couldn't save the interview" data-testid="interview-error">{serverAlert}</Alert>}
        <div className={styles.dateTime}>
          <DateField label="Date" value={v.date} min={p.today} error={errors.date} onChange={(d) => set({ date: d })} data-testid="interview-date" />
          <TextField
            label="Time"
            placeholder="14:00"
            autoComplete="off"
            value={v.time}
            error={errors.time ?? serverTime}
            hint="24-hour, in your local time"
            onChange={(e) => set({ time: e.target.value })}
            data-testid="interview-time"
          />
        </div>
        <TextField
          label="Link or place"
          placeholder="https://meet.example.com/abc or Room 204"
          autoComplete="off"
          maxLength={LOCATION_MAX}
          value={v.location}
          error={errors.location}
          onChange={(e) => set({ location: e.target.value })}
          data-testid="interview-location"
        />
        <TextareaField
          label="Note"
          optional
          rows={3}
          maxLength={NOTE_MAX}
          value={v.note}
          hint={`${v.note.length} / ${NOTE_MAX}`}
          onChange={(e) => set({ note: e.target.value })}
          data-testid="interview-note"
        />
      </Stack>
    </Modal>
  );
}
