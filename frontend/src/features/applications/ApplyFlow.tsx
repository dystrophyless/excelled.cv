import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "@/components/ui";
import { useAccountId } from "@/features/auth/hooks";
import { endDownload, startDownload } from "@/features/candidates/downloads";
import { cvKey, currentCvOf, downloadCv, getCv, type CvState } from "@/features/cv/api";
import { handleSessionError } from "@/features/cv/hooks";
import { dropOpportunities } from "@/features/opportunities/api";
import { matchesKey } from "@/features/matches/api";
import { ApiError } from "@/lib/api";
import { useRestoreFocus } from "@/lib/focus";
import { privateToast } from "@/lib/private-toasts";
import { applicationsKey, applyTo } from "./api";
import { currentEpoch, isCurrent, trackEmptyTab } from "./session";
import { dayOf } from "./model";
import { ApplyModal, type ApplyProblem } from "./views/ApplyModal";

/*
 * S3 container: the Apply dialog of one opportunity. Server data only through TanStack Query; the dialog's own state (open, the
 * CV it shows, what went wrong) is local. One request per send: a second click while one is in flight is ignored. The 409 bodies
 * drive the states (contracts/applications-api.md): vacancy_not_accepting + status, cv_required, cv_changed + the current CV,
 * already_applied. Error bodies are `{"detail": {...}}` (ApiError.code / ApiError.detail).
 */

export const PROFILE_PATH = "/app/profile";
export const APPLICATIONS_PATH = "/app/applications";

type Cv = { id: string; fileName: string; sizeBytes: number; uploadedOn: string };
const toDialogCv = (c: NonNullable<CvState["cv"]>): Cv => ({ id: c.id, fileName: c.fileName, sizeBytes: c.sizeBytes, uploadedOn: dayOf(c.uploadedAt) });

type Session = { n: number; cv: Cv | null; problem?: ApplyProblem };

/**
 * A new tab with the student's own CV. The tab is opened at once (a popup blocker allows only a click's own turn), the file fills it in.
 * The download is in 011's abort registry and the empty tab is closed by the session reset, so a sign-out (here or in another tab)
 * never loads the PDF into the tab, never shows a toast and never leaves the tab open.
 */
async function viewCv(id: string) {
  const epoch = currentEpoch();
  const tab = window.open("", "_blank");
  if (!tab) {
    toast.error("Couldn't open your CV", { description: "Allow pop-ups for Novio, or open it from My profile." });
    return;
  }
  tab.opener = null;
  const release = trackEmptyTab(tab);
  const request = startDownload();
  const dropped = () => request.signal.aborted || !isCurrent(epoch);
  try {
    const blob = await downloadCv(id, request.signal);
    if (dropped()) {
      tab.close();
      return;
    }
    const url = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
    tab.location.href = url;
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    tab.close();
    if (!dropped()) toast.error("Couldn't open your CV", { description: "Check your connection and try again." });
  } finally {
    release();
    endDownload(request);
  }
}

export function useApplyFlow(opportunity: { id: string; title: string; company: string } | undefined): { start: () => void; dialog: ReactNode } {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const accountId = useAccountId();
  const [session, setSession] = useState<Session | null>(null);
  const [sending, setSending] = useState(false);
  const busy = useRef(false); // the request in flight, also between two clicks of one render
  const opening = useRef(false);
  const count = useRef(0);
  const focus = useRestoreFocus();
  // once applied the button is gone: focus goes to the decision tray (when it is on screen), else the title
  const toTray = () => {
    const tray = document.getElementById("match-breakdown");
    return tray && tray.getClientRects().length > 0 ? tray : null;
  };
  const close = () => {
    setSession(null);
    focus.restore({ fallback: toTray });
  };

  const refresh = () => {
    dropOpportunities(queryClient); // details and catalogue
    void queryClient.invalidateQueries({ queryKey: matchesKey(accountId) });
    void queryClient.invalidateQueries({ queryKey: applicationsKey(accountId) });
  };

  const start = async () => {
    if (opening.current || !opportunity) return;
    opening.current = true;
    focus.remember();
    const epoch = currentEpoch();
    try {
      // fresh every time: the dialog sends the id of the CV it showed, so it must show the CV that is on the profile now
      const state = await queryClient.fetchQuery({ queryKey: cvKey(accountId), queryFn: ({ signal }) => getCv(signal), staleTime: 0 });
      if (!isCurrent(epoch)) return;
      setSession({ n: ++count.current, cv: state.cv ? toDialogCv(state.cv) : null });
    } catch (error) {
      if (!isCurrent(epoch)) return;
      if (!handleSessionError(queryClient, error)) {
        toast.error("Couldn't open the application", { description: "Check your connection and try again." });
      }
    } finally {
      opening.current = false;
    }
  };

  /** What a refused send changes in the dialog; "gone" closes it (the opportunity is not there any more). */
  const refusal = (e: unknown): Partial<Session> | "gone" => {
    if (!(e instanceof ApiError)) return { problem: "network" };
    switch (e.code) {
      case "vacancy_not_accepting":
        refresh();
        return { problem: e.detail?.status === "paused" ? "paused" : "closed" };
      case "cv_required":
        queryClient.setQueryData<CvState>(cvKey(accountId), (s0) => (s0 ? { ...s0, cv: null } : s0));
        return { cv: null, problem: undefined };
      case "cv_changed": {
        const fresh = currentCvOf(e.detail);
        queryClient.setQueryData<CvState>(cvKey(accountId), (s0) => (s0 ? { ...s0, cv: fresh ?? null } : s0));
        return fresh ? { cv: toDialogCv(fresh), problem: "cv-changed" } : { cv: null, problem: undefined };
      }
      case "already_applied":
        refresh();
        return { problem: "already" };
      case "opportunity_not_found":
        refresh();
        return "gone";
      default:
        return { problem: "network" };
    }
  };

  const send = async (note: string) => {
    if (busy.current || !session?.cv || !opportunity) return;
    busy.current = true;
    setSending(true);
    const epoch = currentEpoch();
    try {
      await applyTo(opportunity.id, { note, cvId: session.cv.id });
      // a send that finished after the session ended shows nothing and touches nothing
      if (!isCurrent(epoch)) return;
      close();
      refresh();
      privateToast(() =>
        toast.success("Application sent", {
          description: `${opportunity.company} will see it in their applicants.`,
          action: { label: "View applications", onClick: () => navigate(APPLICATIONS_PATH) },
        }));
    } catch (error) {
      if (!isCurrent(epoch)) return;
      if (handleSessionError(queryClient, error)) return;
      const next = refusal(error);
      if (next === "gone") {
        close();
        toast.error("This opportunity is no longer available");
      } else {
        setSession((s) => (s ? { ...s, ...next } : s));
      }
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  const dialog = session && opportunity && (
    <ApplyModal
      key={session.n}
      open
      onClose={() => !busy.current && close()}
      title={opportunity.title}
      company={opportunity.company}
      cv={session.cv}
      sending={sending}
      problem={session.problem}
      onSend={(note) => void send(note)}
      onViewCv={() => session.cv && void viewCv(session.cv.id)}
      profileHref={PROFILE_PATH}
      applicationsHref={APPLICATIONS_PATH}
      onGo={(href) => navigate(href)}
    />
  );

  return { start: () => void start(), dialog };
}
