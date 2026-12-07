import { Stack } from "@/components/layout";
import { Alert, Button, Modal } from "@/components/ui";
import styles from "./profiles.module.css";

export type VisibilityNoticeViewProps = {
  open: boolean;
  /** which choice is being saved; both buttons wait */
  busy?: "ok" | "hide";
  /** the choice could not be saved: the notice stays open */
  error?: boolean;
  /** "OK": stay visible, notice seen */
  onOk: () => void;
  /** "Hide from employers": hide, notice seen */
  onHide: () => void;
  /** Esc or the close button: nothing is saved, the notice returns on the next visit */
  onDismiss: () => void;
};

/**
 * 011 revision 1a — a one-time notice for students who existed before the feature, shown on their next visit to any student
 * page. Kit Modal, one sentence, two choices; either choice records that it was seen. Closing without a choice records
 * nothing. Backdrop clicks do nothing (it is a decision, not a peek).
 */
export function VisibilityNoticeView(p: VisibilityNoticeViewProps) {
  return (
    <Modal
      open={p.open}
      onClose={p.onDismiss}
      title="Employers can now see your profile"
      dismissible={false}
      busy={Boolean(p.busy)}
      data-testid="visibility-notice"
      footer={
        <>
          <Button variant="secondary" loading={p.busy === "hide"} disabled={p.busy === "ok"} onClick={p.onHide} data-testid="notice-hide">Hide from employers</Button>
          <Button loading={p.busy === "ok"} disabled={p.busy === "hide"} onClick={p.onOk} data-autofocus data-testid="notice-ok">OK</Button>
        </>
      }
    >
      <Stack gap={16}>
        <p className={styles.visibilityText}>When you match one of their open vacancies, employers see your profile, contacts, sign-in email and CV.</p>
        {p.error && <Alert tone="error" title="Couldn't save">Your choice wasn't saved. Try again.</Alert>}
      </Stack>
    </Modal>
  );
}
