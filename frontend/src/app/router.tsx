import type { ComponentType, ReactNode } from "react";
import { createBrowserRouter, Navigate, useLocation, useParams } from "react-router";
import { RedirectIfSignedIn, RedirectIfSignedInKeepPage, RequireOnboarding, RequireRole } from "@/features/auth/guards";
import { ResetConfirmPage } from "@/features/auth/ResetConfirmPage";
import { ResetRequestPage } from "@/features/auth/ResetRequestPage";
import { ResetVerifyPage } from "@/features/auth/ResetVerifyPage";
import { SignInPage } from "@/features/auth/SignInPage";
import { SignUpPage } from "@/features/auth/SignUpPage";
import { VerifyEmailPage } from "@/features/auth/VerifyEmailPage";
import { CareerPage } from "@/features/career/CareerPage";
import { CandidatePage } from "@/features/candidates/CandidatePage";
import { CandidatesPage } from "@/features/candidates/CandidatesPage";
import { EditVacancyPage } from "@/features/company-vacancies/EditVacancyPage";
import { NewVacancyPage } from "@/features/company-vacancies/NewVacancyPage";
import { VacanciesListPage } from "@/features/company-vacancies/VacanciesListPage";
import { VacancyPage } from "@/features/company-vacancies/VacancyPage";
import { LandingPage } from "@/features/landing/LandingPage";
import { MatchesPage } from "@/features/matches/MatchesPage";
import { OpportunitiesPage } from "@/features/opportunities/OpportunitiesPage";
import { OpportunityPage } from "@/features/opportunities/OpportunityPage";
import { ApplicantPage } from "@/features/applicants/ApplicantPage";
import { ApplicationsPage } from "@/features/applications/ApplicationsPage";
import { ProfileAnalysisPage } from "@/features/profile-analysis/ProfileAnalysisPage";
import { CompanyOnboardingPage } from "@/features/profiles/CompanyOnboardingPage";
import { CompanyProfilePage } from "@/features/profiles/CompanyProfilePage";
import { ProfileEntriesPage } from "@/features/profiles/ProfileEntriesPage";
import { ProfileEntryPage } from "@/features/profiles/ProfileEntryPage";
import { oldEditTarget } from "@/features/profiles/sections";
import { ProfileSectionPage } from "@/features/profiles/ProfileSectionPage";
import { StudentOnboardingPage } from "@/features/profiles/StudentOnboardingPage";
import { StudentProfilePage } from "@/features/profiles/StudentProfilePage";
import { SkillsPage } from "@/features/skills/SkillsPage";
import { StyleguidePage } from "@/pages/styleguide/styleguide-page";
import { TemplateRoute, TemplatesIndex } from "@/pages/styleguide/templates/registry";
import { SettingsTemplate } from "@/pages/styleguide/templates/settings";
import { PrototypeRoute } from "@/prototypes/prototype-route";

/*
 * DEMO ROUTES — until a feature ships, its real path (design-system/ia.md) shows the reference template,
 * so the whole app can be clicked through. When /speckit-implement delivers a page, replace its demo route
 * with the real <XxxPage /> (wrapped in its role layout). Already real:
 *   - auth (001): sign-in, sign-up (+ verify), reset-password (+ verify, confirm);
 *   - company-vacancies (002): /company/vacancies, /new, /:id, /:id/edit;
 *   - cv skills (007): /app/profile/skills; profile analysis (008): /app/profile/analysis;
 *   - profiles (003): /onboarding, /app/profile, /app/profile/edit, /company/onboarding, /company/profile;
 *   - matching (010): /app/matches; career directions (013): /app/career; applications (012): /app/applications (the student's tracker);
 *   - student opportunities (004): /app/opportunities and /app/opportunities/:id. The student's old demo paths /app, /app/vacancies,
 *     /app/saved redirect there, /app/vacancies/:id to /app/opportunities/:id (research R10); their
 *     reference templates live on under /styleguide/templates/<id>.
 *   - landing (005): / (a signed-in account is sent to its home); the old public demos /employers, /vacancies and
 *     /vacancies/:id redirect to /; their reference templates live on under /styleguide/templates/<id>.
 *   - applicants (012): /company/vacancies/:id/applicants/:applicationId (the list is a section of /company/vacancies/:id);
 *   - recommended candidates (011): /company/vacancies/:id/candidates and /:profileId; the old demo /company/candidates/:id is gone (its
 *     reference template lives on under /styleguide/templates/candidate).
 * Still demos (reference templates): /app/settings, /company/settings.
 * Every role page needs the account's profile: RequireRole sends an account without one to its onboarding (003 R3);
 * the onboarding pages sit behind RequireOnboarding (only accounts of their role without a profile).
 */
function Demo({ page: Page }: { page: ComponentType }) {
  const location = useLocation();
  // remount on path/state change so each state starts from its own initial data
  return <Page key={location.pathname + location.search} />;
}

// Role-guarded demo page. The reference templates already render their own role layout (StudentLayout / EmployerLayout),
// so the guard does not wrap another one.
const guarded = (role: "student" | "employer", path: string, page: ComponentType) => ({
  path,
  element: <RequireRole role={role}><Demo page={page} /></RequireRole>,
});
const student = (path: string, page: ComponentType) => guarded("student", path, page);
const employer = (path: string, page: ComponentType) => guarded("employer", path, page);

/** Keeps the query string (and the id) when an old path moves to the opportunities. */
function ToOpportunities({ withId }: { withId?: boolean }) {
  const { search } = useLocation();
  const { id } = useParams();
  return <Navigate to={`/app/opportunities${withId && id ? `/${id}` : ""}${search}`} replace />;
}

/** 016: the old long form's address, by the hash it was opened with (`replace`, `?back=` kept). */
function OldEditRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={oldEditTarget(search, hash)} replace />;
}

const publicOnly = (path: string, page: ReactNode) => ({ path, element: <RedirectIfSignedIn>{page}</RedirectIfSignedIn> });

export const router = createBrowserRouter([
  // Public
  { path: "/", element: <RedirectIfSignedInKeepPage><LandingPage /></RedirectIfSignedInKeepPage> },
  ...["/employers", "/vacancies", "/vacancies/:id"].map((path) => ({ path, element: <Navigate to="/" replace /> })),
  publicOnly("/sign-in", <SignInPage />),
  publicOnly("/sign-up", <SignUpPage />),
  publicOnly("/sign-up/verify", <VerifyEmailPage />),
  publicOnly("/reset-password", <ResetRequestPage />),
  publicOnly("/reset-password/verify", <ResetVerifyPage />),
  publicOnly("/reset-password/confirm", <ResetConfirmPage />),
  // S1: only for a signed-in student without a profile; the View has its own wizard bar
  { path: "/onboarding", element: <RequireOnboarding role="student"><StudentOnboardingPage /></RequireOnboarding> },
  // Student
  { path: "/app/matches", element: <RequireRole role="student"><MatchesPage /></RequireRole> },
  { path: "/app/opportunities", element: <RequireRole role="student"><OpportunitiesPage /></RequireRole> },
  { path: "/app/career", element: <RequireRole role="student" allowNoProfile><CareerPage /></RequireRole> },
  { path: "/app/applications", element: <RequireRole role="student"><ApplicationsPage /></RequireRole> },
  { path: "/app/opportunities/:id", element: <RequireRole role="student"><OpportunityPage /></RequireRole> },
  ...["/app", "/app/vacancies", "/app/saved"].map((path) => ({ path, element: <ToOpportunities /> })),
  { path: "/app/vacancies/:id", element: <ToOpportunities withId /> },
  // S2: the View renders StudentLayout itself
  { path: "/app/profile", element: <RequireRole role="student"><StudentProfilePage /></RequireRole> },
  // 016: the old long form's address only forwards (old links, bookmarks); anything not named below opens My profile
  { path: "/app/profile/edit", element: <RequireRole role="student"><OldEditRedirect /></RequireRole> },
  { path: "/app/profile/edit/*", element: <RequireRole role="student"><Navigate to="/app/profile" replace /></RequireRole> },
  // 016 S2: one short form per section
  ...(["about-you", "studies", "looking-for", "languages", "contacts"] as const).map((section) => ({
    path: `/app/profile/edit/${section}`,
    element: <RequireRole role="student"><ProfileSectionPage section={section} /></RequireRole>,
  })),
  // 016 S3-S6: the entries of Projects and Work experience (a list, one entry, a new one)
  ...(["projects", "experience"] as const).flatMap((kind) => [
    { path: `/app/profile/edit/${kind}`, element: <RequireRole role="student"><ProfileEntriesPage kind={kind} /></RequireRole> },
    { path: `/app/profile/edit/${kind}/new`, element: <RequireRole role="student"><ProfileEntryPage kind={kind} mode="new" /></RequireRole> },
    { path: `/app/profile/edit/${kind}/:entryId`, element: <RequireRole role="student"><ProfileEntryPage kind={kind} mode="edit" /></RequireRole> },
  ]),
  // 007 S2: skills (find in the CV, review, edit); the View renders StudentLayout itself
  { path: "/app/profile/skills", element: <RequireRole role="student"><SkillsPage /></RequireRole> },
  // 008 S2: profile analysis; the View renders StudentLayout itself
  { path: "/app/profile/analysis", element: <RequireRole role="student"><ProfileAnalysisPage /></RequireRole> },
  student("/app/settings", SettingsTemplate),
  // Employer
  { path: "/company", element: <RequireRole role="employer"><Navigate to="/company/vacancies" replace /></RequireRole> },
  // S4: only for a signed-in employer without a company profile; the View has its own wizard bar
  { path: "/company/onboarding", element: <RequireOnboarding role="employer"><CompanyOnboardingPage /></RequireOnboarding> },
  // 002 S1 and S4: the Views render EmployerLayout themselves
  { path: "/company/vacancies", element: <RequireRole role="employer"><VacanciesListPage /></RequireRole> },
  // the wizard has its own bar; the edit View renders EmployerLayout itself, so neither is wrapped here
  { path: "/company/vacancies/new", element: <RequireRole role="employer"><NewVacancyPage /></RequireRole> },
  { path: "/company/vacancies/:id", element: <RequireRole role="employer"><VacancyPage /></RequireRole> },
  { path: "/company/vacancies/:id/edit", element: <RequireRole role="employer"><EditVacancyPage /></RequireRole> },
  // 011 S1: recommended candidates of an open vacancy; the View renders EmployerLayout itself
  { path: "/company/vacancies/:id/applicants/:applicationId", element: <RequireRole role="employer"><ApplicantPage /></RequireRole> },
  { path: "/company/vacancies/:id/candidates", element: <RequireRole role="employer"><CandidatesPage /></RequireRole> },
  // 011 S2: one candidate for one vacancy; the View renders EmployerLayout itself
  { path: "/company/vacancies/:id/candidates/:profileId", element: <RequireRole role="employer"><CandidatePage /></RequireRole> },
  // S5: view + edit in one page; the View renders EmployerLayout itself
  { path: "/company/profile", element: <RequireRole role="employer"><CompanyProfilePage /></RequireRole> },
  employer("/company/settings", SettingsTemplate),

  // Design system
  { path: "/styleguide", element: <StyleguidePage /> },
  { path: "/styleguide/templates", element: <TemplatesIndex /> },
  { path: "/styleguide/templates/:name/:id?", element: <TemplateRoute /> },
  // Feature prototypes — entries live in src/prototypes/registry.ts
  { path: "/prototypes/:feature?/:screen?", element: <PrototypeRoute /> },
  { path: "*", element: <Navigate to="/" replace /> },
]);
