import { useState } from "react";
import { toast } from "@/components/ui";
import { useAccountId } from "@/features/auth/hooks";
import { closeNotice, isNoticeClosed } from "./notice-dismissal";
import { useSetVisibility, useStudentProfile, useVisibilityNoticeSeen } from "./hooks";
import { VisibilityNoticeView } from "./views/VisibilityNoticeView";

/**
 * S6 — the one-time visibility notice, mounted once in the student layout. Only for a student whose profile says
 * `visibility_notice` (an account that existed before 011); a new student created the profile told and never sees it.
 * OK → POST notice (visibility unchanged). Hide → PUT visible=false. Esc / X → no request.
 */
export function VisibilityNotice() {
  const accountId = useAccountId();
  const profile = useStudentProfile();
  const seen = useVisibilityNoticeSeen();
  const hide = useSetVisibility();
  const [, rerender] = useState(0);
  const [busy, setBusy] = useState<"ok" | "hide" | undefined>();
  const [error, setError] = useState(false);

  if (accountId === undefined || !profile.data?.visibilityNotice || isNoticeClosed(accountId)) return null;

  const run = (which: "ok" | "hide") => {
    if (busy) return;
    setBusy(which);
    setError(false);
    const done = {
      onSuccess: () => { if (which === "hide") toast.success("Hidden from employers"); },
      onError: () => setError(true),
      onSettled: () => setBusy(undefined),
    };
    if (which === "ok") seen.mutate(undefined, done);
    else hide.mutate(false, done);
  };

  return (
    <VisibilityNoticeView
      open
      busy={busy}
      error={error}
      onOk={() => run("ok")}
      onHide={() => run("hide")}
      onDismiss={() => {
        if (busy) return;
        closeNotice(accountId);
        rerender((n) => n + 1);
      }}
    />
  );
}
