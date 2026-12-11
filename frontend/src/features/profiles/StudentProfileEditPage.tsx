import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router";
import { toast } from "@/components/ui";
import { useAccountId } from "@/features/auth/hooks";
import { dropAnalysis } from "@/features/profile-analysis/api";
import { dropOpportunities } from "@/features/opportunities/api";
import { backLabelOf, savedReturn, sectionOfHash, validBack } from "@/features/profile-analysis/returnTo";
import { EMPTY_PROFILE_CATALOG, studentProfileKey, toStudentProfile, updateStudent, type ApiStudentProfile } from "./api";
import { useEditForm, useSectionFromHash } from "./edit";
import { ROUTES, isApiError, studentErrorsFrom } from "./form";
import { useProfileCatalog, useStudentProfile } from "./hooks";
import {
  EMPTY_STUDENT, PROFILE_TOASTS, toStudentValues, validateStudent,
  type ProfileCatalog, type StudentErrors, type StudentProfile, type StudentValues,
} from "./model";
import { StudentProfileEditView } from "./views/StudentProfileEditView";

const noop = () => {};

/**
 * Opened from an analysis step (008, research R12): `?back=` is used only for the exact analysis path, the back link says
 * "Profile analysis", and a successful Save returns there with `edited=<section>` (the section of the `#hash`).
 */
function useAnalysisReturn() {
  const { search, hash } = useLocation();
  const back = validBack(new URLSearchParams(search).get("back"));
  return { back, section: sectionOfHash(hash), backLabel: back ? backLabelOf(back) : undefined, profileRoute: back ?? ROUTES.studentProfile };
}

/** S3 — /app/profile/edit. Loads the profile and the catalog, then hands over to `EditForm`, which owns the form. */
export function StudentProfileEditPage() {
  const profile = useStudentProfile();
  const catalog = useProfileCatalog();
  const ret = useAnalysisReturn();
  useSectionFromHash(Boolean(profile.data && catalog.data));

  if (profile.data && catalog.data) return <EditForm loaded={profile.data} catalog={catalog.data} />;

  return (
    <StudentProfileEditView
      state={profile.isError || catalog.isError ? "error" : "loading"}
      values={EMPTY_STUDENT}
      dirty={false}
      catalog={EMPTY_PROFILE_CATALOG}
      backLabel={ret.backLabel}
      routes={{ profile: ret.profileRoute }}
      onChange={noop}
      onSave={noop}
      onDiscard={noop}
      onLeaveCancel={noop}
      onLeaveConfirm={noop}
      onRetry={() => {
        if (profile.isError) void profile.refetch();
        if (catalog.isError) void catalog.refetch();
      }}
    />
  );
}

function EditForm({ loaded, catalog }: { loaded: StudentProfile; catalog: ProfileCatalog }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const ret = useAnalysisReturn();
  const f = useEditForm<StudentProfile, StudentValues, StudentErrors>({
    loaded,
    toValues: toStudentValues,
    validate: validateStudent,
    save: async (values, version, base) => {
      const saved = await updateStudent(values, version, base.experiencesLoaded);
      queryClient.setQueryData(studentProfileKey(accountId), saved);
      // 008: the analysis may now be out of date (or the profile incomplete): drop it, the page reads it again
      dropAnalysis(queryClient, accountId);
      dropOpportunities(queryClient); // 010: the matches are computed from the profile
      return saved;
    },
    conflictProfile: (error) => {
      const current = isApiError(error) ? (error.detail?.profile as ApiStudentProfile | undefined) : undefined;
      if (!current) return undefined;
      const p = toStudentProfile(current);
      queryClient.setQueryData(studentProfileKey(accountId), p);
      dropOpportunities(queryClient);
      return p;
    },
    // "experiences not loaded" stays so after a conflict: a form that never saw the entries must not send (and so replace) them
    baseAfterConflict: (current, base) => ({ ...current, experiencesLoaded: !!current.experiencesLoaded && !!base.experiencesLoaded }),
    serverErrors: studentErrorsFrom,
    onSaved: (_before, _after, leave) => {
      // from an analysis step: one toast "Saved" and back to the step, with the section marked as edited (even without changes)
      toast.success(ret.back ? "Saved" : PROFILE_TOASTS.saved);
      leave();
      navigate(ret.back ? savedReturn(ret.back, ret.section) : ROUTES.studentProfile);
    },
  });

  return (
    <StudentProfileEditView
      state="ready"
      values={f.values}
      dirty={f.dirty}
      errors={f.errors}
      formAlert={f.alert}
      saving={f.saving}
      leaveOpen={f.leaveOpen}
      catalog={catalog}
      backLabel={ret.backLabel}
      routes={{ profile: ret.profileRoute }}
      onChange={f.onChange}
      onSave={f.onSave}
      onDiscard={f.onDiscard}
      onLeaveCancel={f.onLeaveCancel}
      onLeaveConfirm={f.onLeaveConfirm}
      onLoadLatest={f.onLoadLatest}
    />
  );
}
