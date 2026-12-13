import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router";
import { useAccountId } from "@/features/auth/hooks";
import { formatPeriod } from "./experience";
import { focusHeading } from "./form";
import { useStudentProfile } from "./hooks";
import { projectLinkLabel, type OwnStudentProfile } from "./model";
import { PROFILE_PATH, acceptedBack, backLabel, entryAddress, type EntryItem, type EntrySectionId } from "./sections";
import { ProfileEntriesView } from "./views/ProfileEntriesView";

/** A description's first line without its "- " bullet, for the tile's muted line */
const firstLine = (text: string | null) => (text ?? "").split("\n").map((l) => l.replace(/^-\s*/, "").trim()).find(Boolean) ?? "";

/** The tiles of one section, in the order My profile shows them (the server's: projects as stored, work experience by dates). */
export function entryItems(kind: EntrySectionId, p: OwnStudentProfile, back: string | null): EntryItem[] {
  if (kind === "projects") {
    return p.projects.map((x) => ({
      id: String(x.id), title: x.title, meta: firstLine(x.description) || (x.url ? projectLinkLabel(x.url) : ""), to: entryAddress(kind, x.id, { back }),
    }));
  }
  return p.experiences.map((x) => ({
    id: String(x.id), title: x.role, meta: `${x.organisation} · ${formatPeriod(x.start, x.end)}`, to: entryAddress(kind, x.id, { back }),
  }));
}

/** S3 / S5 — /app/profile/edit/projects, /app/profile/edit/experience: the entries of one section; a tile opens its form. */
export function ProfileEntriesPage({ kind }: { kind: EntrySectionId }) {
  const profile = useStudentProfile();
  const accountId = useAccountId();
  const [params] = useSearchParams();
  const location = useLocation();
  const back = acceptedBack(params.get("back"));
  const ready = Boolean(profile.data && accountId !== undefined);
  // arrival (contracts/edit-routes.md): the page heading takes the focus once, when the list is shown, also on the way back from an
  // entry; a refetch of the profile does not take it again
  const arrived = useRef(false);
  useEffect(() => {
    if (!ready || arrived.current) return;
    arrived.current = true;
    focusHeading();
  }, [ready]);
  return (
    <ProfileEntriesView
      kind={kind}
      state={ready ? "ready" : profile.isError ? "error" : "loading"}
      entries={profile.data ? entryItems(kind, profile.data, back) : []}
      max={10}
      // the entry page sends the student here with this note when its address named no entry of theirs
      notFound={(location.state as { notFound?: boolean } | null)?.notFound === true}
      back={{ label: backLabel(back), to: back ?? PROFILE_PATH }}
      addTo={entryAddress(kind, "new", { back })}
      onRetry={() => void profile.refetch()}
    />
  );
}
