import { useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router";
import { useAccountId } from "@/features/auth/hooks";
import { toExperienceIn, toExperienceValues, validateExperience, EXPERIENCE_PARTS, type ExperienceValues } from "./experience";
import { useArrivalFocus, useClearOfHeader, useInertWhile } from "./edit";
import { useEntryForm, type EntryAdapter } from "./entry-form";
import { useStudentProfile } from "./hooks";
import {
  emptyExperience, emptyProject, toProjectIn, toProjectValues, validateProject, type OwnStudentProfile, type ProjectValues,
} from "./model";
import { ENTRY_NOUN, PROFILE_PATH, acceptedBack, backLabel, sectionAddress, type EntrySectionId } from "./sections";
import { ProfileEntryView } from "./views/ProfileEntryView";

const PROJECT: EntryAdapter<ProjectValues> = {
  kind: "projects",
  section: "projects",
  empty: emptyProject,
  fromProfile: (p, id) => { const x = p.projects.find((e) => e.id === id); return x && toProjectValues(x); },
  count: (p) => p.projects.length,
  validate: validateProject,
  body: toProjectIn,
  errorKey: (loc) => (loc[0] === "body" && ["title", "description", "url"].includes(String(loc[1])) ? String(loc[1]) : undefined),
  fallback: { title: "Enter the project title", url: "Enter a link like github.com/you/project", description: "Use 1500 characters or fewer" },
};

const EXPERIENCE: EntryAdapter<ExperienceValues> = {
  kind: "experience",
  section: "experience",
  empty: emptyExperience,
  fromProfile: (p, id) => { const x = p.experiences.find((e) => e.id === id); return x && toExperienceValues(x, String(x.id)); },
  count: (p) => p.experiences.length,
  validate: (v) => validateExperience(v),
  body: toExperienceIn,
  // a rule joining two fields answers on one: `end`
  errorKey: (loc) => (loc[0] === "body" && (EXPERIENCE_PARTS as readonly string[]).includes(String(loc[1])) ? String(loc[1]) : undefined),
  fallback: {
    role: "Enter your role", organisation: "Enter the organisation", kind: "Choose a kind", start: "Choose a start month and year",
    end: "Choose an end month and year, not later than this month", description: "Use 1500 characters or fewer",
  },
};

const MAX = 10;
const count = (kind: EntrySectionId, p: OwnStudentProfile) => (kind === "projects" ? p.projects.length : p.experiences.length);

/**
 * S4 / S6 — /app/profile/edit/projects/:entryId|new, /experience/:entryId|new. Loads the profile, then `EntryGate` decides once,
 * with the loaded data, whether the address names an entry of the student's (and, for a new one, whether there is room); only then
 * the form is shown. The form is keyed by account, kind and entry: another entry is a new form.
 */
export function ProfileEntryPage({ kind, mode }: { kind: EntrySectionId; mode: "new" | "edit" }) {
  const accountId = useAccountId();
  const profile = useStudentProfile();
  const { entryId } = useParams();
  const [params] = useSearchParams();
  const back = acceptedBack(params.get("back"));

  if (profile.data && accountId !== undefined) {
    const key = `${accountId}:${kind}:${mode === "new" ? "new" : entryId}`;
    return <EntryGate key={key} kind={kind} mode={mode} rawId={entryId} accountId={accountId} profile={profile.data} back={back} />;
  }
  const loading = {
    state: profile.isError ? ("error" as const) : ("loading" as const),
    mode, back: mode === "edit" ? { label: ENTRY_NOUN[kind].listTitle, to: sectionAddress(kind, { back }) } : { label: backLabel(back), to: back ?? PROFILE_PATH }, entryName: "",
    onSave: () => {}, onCancel: () => {}, onAskRemove: () => {}, onKeep: () => {}, onConfirmRemove: () => {},
    onLeaveCancel: () => {}, onLeaveConfirm: () => {}, onRetry: () => void profile.refetch(),
  };
  return kind === "projects"
    ? <ProfileEntryView kind="projects" values={emptyProject()} onChange={() => {}} {...loading} />
    : <ProfileEntryView kind="experience" values={emptyExperience()} onChange={() => {}} {...loading} />;
}

type GateProps = { kind: EntrySectionId; mode: "new" | "edit"; rawId?: string; accountId: number; profile: OwnStudentProfile; back: string | null };

function EntryGate(p: GateProps) {
  // decided once, from the data the page opened with: fresh data afterwards never moves the student (research R11)
  const [decision] = useState(() => {
    if (p.mode === "new") return count(p.kind, p.profile) >= MAX ? { to: sectionAddress(p.kind, { back: p.back }), notFound: false } : null;
    const id = p.rawId && /^\d+$/.test(p.rawId) ? Number(p.rawId) : undefined;
    const found = id !== undefined && (p.kind === "projects" ? p.profile.projects : p.profile.experiences).some((e) => e.id === id);
    return found ? null : { to: sectionAddress(p.kind, { back: p.back }), notFound: true };
  });
  if (decision) return <Navigate to={decision.to} replace state={decision.notFound ? { notFound: true } : undefined} />;
  return p.kind === "projects" ? <ProjectForm {...p} /> : <ExperienceForm {...p} />;
}

const FORM = "form[data-section-form]";

function useEntryPage<V extends object>(p: GateProps, adapter: EntryAdapter<V>) {
  const f = useEntryForm<V>({
    adapter, accountId: p.accountId, entryId: p.mode === "edit" ? Number(p.rawId) : undefined, back: p.back, profile: p.profile,
  });
  useClearOfHeader();
  useInertWhile(f.saving, FORM);
  // a new entry opens on its first field, an existing one on the heading
  useArrivalFocus(() => (p.mode === "new" ? document.querySelector<HTMLElement>(`${FORM} input`) : null));
  const noun = ENTRY_NOUN[p.kind];
  // the list while the section has entries, else where the student came from
  const backTo = f.hasEntries || !p.back ? (f.hasEntries ? { label: noun.listTitle, to: f.listAddress } : { label: backLabel(null), to: PROFILE_PATH }) : { label: backLabel(p.back), to: p.back };
  const onCancel = () => {
    if (f.gone) return f.toList();
    // Cancel: the list while the section has entries, else back, else My profile; a form with text meets the leave guard
    f.goTo(f.hasEntries ? f.listAddress : (p.back ?? PROFILE_PATH));
  };
  return { f, backTo, onCancel };
}

function ProjectForm(p: GateProps) {
  const { f, backTo, onCancel } = useEntryPage(p, PROJECT);
  return (
    <ProfileEntryView
      kind="projects" mode={p.mode} state="ready" values={f.values} errors={f.errors} formAlert={f.alert} gone={f.gone}
      saving={f.saving} leaveOpen={f.leaveOpen} removeOpen={f.removeOpen} removing={f.removing} back={backTo}
      entryName={f.base.projects.find((x) => String(x.id) === p.rawId)?.title || "This project"}
      onChange={f.onChange} onSave={f.onSave} onCancel={onCancel} onAskRemove={f.onAskRemove} onKeep={f.onKeep}
      onConfirmRemove={f.onConfirmRemove} onLeaveCancel={f.onLeaveCancel} onLeaveConfirm={f.onLeaveConfirm} onLoadLatest={f.onLoadLatest}
    />
  );
}

function ExperienceForm(p: GateProps) {
  const { f, backTo, onCancel } = useEntryPage(p, EXPERIENCE);
  const entry = f.base.experiences.find((x) => String(x.id) === p.rawId);
  return (
    <ProfileEntryView
      kind="experience" mode={p.mode} state="ready" values={f.values} errors={f.errors} formAlert={f.alert} gone={f.gone}
      saving={f.saving} leaveOpen={f.leaveOpen} removeOpen={f.removeOpen} removing={f.removing} back={backTo}
      entryName={entry ? `${entry.role}, ${entry.organisation}` : "This entry"}
      onChange={f.onChange} onSave={f.onSave} onCancel={onCancel} onAskRemove={f.onAskRemove} onKeep={f.onKeep}
      onConfirmRemove={f.onConfirmRemove} onLeaveCancel={f.onLeaveCancel} onLeaveConfirm={f.onLeaveConfirm} onLoadLatest={f.onLoadLatest}
    />
  );
}
