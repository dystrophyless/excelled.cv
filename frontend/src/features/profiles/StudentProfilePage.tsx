import { useEffect } from "react";
import { useNavigate } from "react-router";
import { useMe } from "@/features/auth/hooks";
import { handleSessionError } from "@/features/cv/hooks";
import { useCvBlock } from "@/features/cv/useCvBlock";
import { useProfileAnalysis } from "@/features/profile-analysis/hooks";
import { entryStarts } from "@/features/profile-analysis/model";
import { useSkills } from "@/features/skills/hooks";
import { useQueryClient } from "@tanstack/react-query";
import { EMPTY_PROFILE_CATALOG } from "./api";
import { ANALYSIS_PATH } from "@/features/profile-analysis/returnTo";
import { ROUTES } from "./form";
import { useProfileCatalog, useStudentProfile } from "./hooks";
import type { LoadState } from "./model";
import { StudentProfileView } from "./views/StudentProfileView";

/** S2 — /app/profile: the student's own profile (profile + catalog labels). The View renders StudentLayout itself. */
export function StudentProfilePage() {
  const me = useMe();
  const profile = useStudentProfile();
  const catalog = useProfileCatalog();
  const cv = useCvBlock();
  const skills = useSkills();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const analysis = useProfileAnalysis();
  // S1 follows the existing 401 rule: the session ended, the guards send the visitor to sign-in
  useEffect(() => {
    if (skills.error) handleSessionError(queryClient, skills.error);
  }, [skills.error, queryClient]);
  useEffect(() => {
    if (analysis.error) handleSessionError(queryClient, analysis.error);
  }, [analysis.error, queryClient]);

  // 008 S1: the first analysis starts at once only while it would start (never from a failed load); the router state says it came from here
  const first = analysis.data ? entryStarts(analysis.data) : false;
  const analysisTo = `${ANALYSIS_PATH}${first ? "?start=1" : ""}`;

  const state: LoadState = profile.isPending || catalog.isPending ? "loading" : profile.isError || catalog.isError ? "error" : "ready";

  return (
    <StudentProfileView
      state={state}
      profile={profile.data}
      email={me.data?.email}
      catalog={catalog.data ?? EMPTY_PROFILE_CATALOG}
      cv={cv}
      skills={{
        state: skills.data ? "ready" : skills.isError ? "error" : "loading",
        skills: skills.data?.skills ?? [],
        suggestionCount: skills.data?.suggestions.length ?? 0,
        hasCv: Boolean(skills.data?.cv),
        routes: { skills: "/app/profile/skills" },
        onRetry: () => void skills.refetch(),
      }}
      analysis={{
        to: analysisTo,
        changed: Boolean(analysis.data?.complete && analysis.data.analysis?.outOfDate),
        onGoTo: (to) => void navigate(to, { state: to.includes("start=1") ? { fromEntry: true } : undefined }),
      }}
      routes={{ edit: ROUTES.studentEdit }}
      onRetry={() => {
        if (profile.isError) void profile.refetch();
        if (catalog.isError) void catalog.refetch();
      }}
    />
  );
}
