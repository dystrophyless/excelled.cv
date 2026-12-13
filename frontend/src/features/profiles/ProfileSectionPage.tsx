import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { toast } from "@/components/ui";
import { useAccountId } from "@/features/auth/hooks";
import { EMPTY_PROFILE_CATALOG, profileFromConflict, saveStudentSection } from "./api";
import { showRefusal, useArrivalFocus, useClearOfHeader, useEditForm, useInertWhile } from "./edit";
import { focusInvalid, sectionErrorsFrom } from "./form";
import { useProfileCatalog, useStudentProfile, useStudentProfileWrite } from "./hooks";
import {
  EMPTY_STUDENT, PROFILE_TOASTS, toSectionIn, toStudentValues, validateSection,
  type ProfileCatalog, type OwnStudentProfile, type StudentErrors, type StudentValues,
} from "./model";
import {
  PROFILE_PATH, acceptedBack, backLabel, returnAfterChange, returnOnCancel, returnUnchanged, type FormSectionId,
} from "./sections";
import { ProfileSectionView } from "./views/ProfileSectionView";

const noop = () => {};
/** The form of a section page (the View puts `data-section-form` on it) */
const FORM = "form[data-section-form]";

/** The page the student came from (`?back=`, ui-spec S2): where Cancel and the back link lead, and what the link says. */
function useBack() {
  const [params] = useSearchParams();
  const back = acceptedBack(params.get("back"));
  return { back, to: back ?? PROFILE_PATH, label: backLabel(back) };
}

/** The control the address points at (contracts/edit-routes.md, "Focus on arrival"); none → the page heading. */
function arrivalTarget(section: FormSectionId, hash: string, fromAdd: boolean): HTMLElement | null {
  const field = (el: Element | null) => el?.querySelector<HTMLElement>("input:not([type=hidden]), textarea, [role=combobox]") ?? (el as HTMLElement | null);
  const id = hash.replace(/^#/, "");
  if (section === "about-you" && (id === "city" || id === "about")) return field(document.getElementById(id));
  if (section === "studies" && id === "gpa") return field(document.getElementById("gpa"));
  if (section === "languages" && fromAdd) {
    return document.querySelector<HTMLElement>('[data-testid="language-row"] input, [data-testid="language-row"] [role=combobox]')
      ?? document.querySelector<HTMLElement>('[data-testid="add-language"]');
  }
  if (section === "contacts" && fromAdd) return document.querySelector<HTMLElement>('[data-testid="contact-fields"] input');
  return null;
}

/**
 * S2 — /app/profile/edit/{about-you, studies, looking-for, languages, contacts}. Loads the profile and the catalog, then hands over to
 * `SectionForm`, which owns the form. The form is keyed by account and section: another account or another section is a new form.
 */
export function ProfileSectionPage({ section }: { section: FormSectionId }) {
  const accountId = useAccountId();
  const profile = useStudentProfile();
  const catalog = useProfileCatalog();
  const where = useBack();

  if (profile.data && catalog.data && accountId !== undefined) {
    return <SectionForm key={`${accountId}:${section}`} accountId={accountId} section={section} loaded={profile.data} catalog={catalog.data} />;
  }

  return (
    <ProfileSectionView
      section={section}
      state={profile.isError || catalog.isError ? "error" : "loading"}
      values={EMPTY_STUDENT}
      catalog={EMPTY_PROFILE_CATALOG}
      back={{ label: where.label, to: where.to }}
      onChange={noop}
      onSave={noop}
      onCancel={noop}
      onLeaveCancel={noop}
      onLeaveConfirm={noop}
      onRetry={() => {
        if (profile.isError) void profile.refetch();
        if (catalog.isError) void catalog.refetch();
      }}
    />
  );
}

function SectionForm({ accountId, section, loaded, catalog }: { accountId: number; section: FormSectionId; loaded: OwnStudentProfile; catalog: ProfileCatalog }) {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const where = useBack();
  const write = useStudentProfileWrite();
  // a refusal that arrives after the request has no render of its own yet: the focus waits for the messages to be on the fields
  const focusServerErrors = useRef(false);
  // the student may leave while a save runs (browser Back, a link): the answer still goes into the cache, but nobody is moved
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const f = useEditForm<OwnStudentProfile, StudentValues, StudentErrors>({
    loaded,
    // the page reads the profile again now and then: an untouched form follows a newer copy (research R7)
    follow: loaded,
    toValues: toStudentValues,
    validate: (v) => validateSection(section, v),
    // "changed?" is judged on what would be sent: trimmed, https:// added (a Save of equal data stores nothing and moves no version)
    scope: (v) => toSectionIn(section, v),
    singleFlight: true,
    onRefused: showRefusal,
    save: (values, version) => write(() => saveStudentSection(section, values, version, accountId)),
    conflictProfile: profileFromConflict,
    serverErrors: (error, values, clientErrors) => {
      const mapped = sectionErrorsFrom(error, values, clientErrors);
      if (mapped) focusServerErrors.current = true;
      return mapped;
    },
    onSaved: (_before, _after, leave, held) => {
      toast.success(PROFILE_TOASTS.saved);
      if (held) return; // the student chose another place while it saved: the hook goes there
      leave();
      if (mounted.current) void navigate(returnAfterChange(where.back, section, PROFILE_PATH));
    },
    onUnchanged: (leave) => {
      leave();
      void navigate(returnUnchanged(where.back, PROFILE_PATH));
    },
  });

  useClearOfHeader();
  useInertWhile(f.saving, FORM);
  useEffect(() => {
    if (!focusServerErrors.current || !f.errors) return;
    focusServerErrors.current = false;
    focusInvalid();
  }, [f.errors]);
  useArrivalFocus(() => arrivalTarget(section, hash, where.back === PROFILE_PATH), hash);

  return (
    <ProfileSectionView
      section={section}
      state="ready"
      values={f.values}
      errors={f.errors}
      formAlert={f.alert}
      saving={f.saving}
      leaveOpen={f.leaveOpen}
      catalog={catalog}
      back={{ label: where.label, to: where.to }}
      onChange={f.onChange}
      onSave={f.onSave}
      // a form with changes meets the leave guard (a navigation to another path is blocked and asks)
      onCancel={() => void navigate(returnOnCancel(where.back))}
      onLeaveCancel={f.onLeaveCancel}
      onLeaveConfirm={f.onLeaveConfirm}
      onLoadLatest={f.onLoadLatest}
    />
  );
}
