import type { ComponentType } from "react";
import {
  ResetConfirmPrototype, ResetRequestPrototype, RESET_CONFIRM_STATES, RESET_REQUEST_STATES, RESET_VERIFY_STATES, ResetVerifyPrototype, SIGN_IN_STATES, SIGN_UP_STATES,
  SignInPrototype, SignUpPrototype, VERIFY_STATES, VerifyEmailPrototype,
} from "./001-user-auth";
import {
  EDIT_STATES, LIST_STATES, NEW_STATES, PAGE_STATES, VacancyEditPrototype, VacancyListPrototype, VacancyNewPrototype, VacancyPagePrototype,
} from "./002-employer-vacancies";
import {
  CompanyOnboardingPrototype, CompanyProfilePrototype, EDIT_STATES as PROFILE_EDIT_STATES, COMPANY_ONBOARDING_STATES, PROFILE_STATES, STUDENT_ONBOARDING_STATES,
  StudentOnboardingPrototype, StudentProfilePrototype,
} from "./003-profiles";
import {
  DETAILS_STATES, LIST_STATES as OPPORTUNITIES_LIST_STATES, OpportunitiesListPrototype, OpportunityDetailsPrototype,
} from "./004-student-opportunities";

import {
  AccountDetailsPrototype, DETAILS_STATES as ACCOUNT_DETAILS_STATES, LANDING_STATES, LandingPrototype, ROLE_STATES, RoleStepPrototype,
} from "./005-landing-role-choice";
import { CV_STATES, CvProfilePrototype } from "./006-cv";
import { PROFILE_STATES as SKILLS_PROFILE_STATES, SKILLS_STATES, SkillsPrototype, SkillsProfilePrototype } from "./007-cv-skills";
import {
  CATALOGUE_STATES, CataloguePrototype, DETAILS_STATES as MATCH_DETAILS_STATES, DetailsPrototype, MATCHES_STATES, MatchesPrototype,
} from "./010-opportunity-matching";
import {
  CANDIDATE_STATES, CandidatePrototype, CandidatesPrototype, LIST_STATES as CANDIDATES_LIST_STATES, ONBOARDING_STATES as CANDIDATES_ONBOARDING_STATES,
  OnboardingPrototype as CandidatesOnboardingPrototype, PROFILE_STATES as VISIBILITY_PROFILE_STATES, ProfilePrototype as VisibilityProfilePrototype,
  NOTICE_STATES, NoticePrototype, VACANCY_STATES as CANDIDATES_VACANCY_STATES, VacancyPrototype as CandidatesVacancyPrototype,
} from "./011-candidate-matching";
import {
  APPLICATIONS_STATES, ApplicationsPrototype, CATALOGUE_STATES as APPLY_CATALOGUE_STATES, CataloguePrototype as ApplyCataloguePrototype, DETAILS_STATES as APPLY_DETAILS_STATES,
  DetailsPrototype as ApplyDetailsPrototype, MATCHES_STATES as APPLY_MATCHES_STATES, MatchesPrototype as ApplyMatchesPrototype,
} from "./012-applications";
import {
  APPLICANT_STATES, ApplicantPrototype, VACANCIES_STATES, VACANCY_STATES as APPLICANTS_VACANCY_STATES, VacanciesPrototype, VacancyPrototype as ApplicantsVacancyPrototype,
} from "./012-applicants";
import { ANALYSIS_STATES, AnalysisProfilePrototype, AnalysisPrototype, PROFILE_STATES as ANALYSIS_PROFILE_STATES, REFINE_STATES, RefinePrototype } from "./008-profile-analysis";
import {
  ANALYSIS_STATES as EXPERIENCE_ANALYSIS_STATES, AnalysisPrototype as ExperienceAnalysisPrototype, CAREER_STATES as EXPERIENCE_CAREER_STATES,
  CareerPrototype as ExperienceCareerPrototype,
  PROFILE_STATES as EXPERIENCE_PROFILE_STATES, ProfilePrototype as ExperienceProfilePrototype,
} from "./015-work-experience";
import {
  AboutYouPrototype, ContactsPrototype, EXPERIENCE_ENTRY_STATES, EXPERIENCE_LIST_STATES, ExperienceEntryPrototype, ExperienceListPrototype, LanguagesPrototype,
  LookingForPrototype, PROFILE_STATES as SECTION_PROFILE_STATES, ProfilePrototype as SectionProfilePrototype, PROJECTS_STATES, PROJECT_STATES, ProjectPrototype, ProjectsPrototype, SECTION_STATES, StudiesPrototype,
} from "./016-profile-section-edit";
import { CAREER_DETAILS_STATES as CAREER_V2_DETAILS_STATES, CAREER_STATES as CAREER_V2_STATES, CareerV2DetailsPrototype, CareerV2Prototype } from "./013-career-v2";

/*
 * Feature prototypes, added by the ui-designer during /speckit-design.
 * Route: /prototypes/<id>/<screen>?state=<state>
 *
 * Example entry:
 *   import { SignInPrototype } from "./001-auth";
 *   { id: "001-auth", title: "Auth", screens: { "sign-in": { title: "Sign in", states: ["default", "error"], Component: SignInPrototype } } }
 */

export type PrototypeScreen = { title: string; states: readonly string[]; Component: ComponentType };
export type PrototypeEntry = { id: string; title: string; screens: Record<string, PrototypeScreen> };

export const PROTOTYPES: PrototypeEntry[] = [
  {
    id: "001-user-auth",
    title: "Sign up and sign in",
    screens: {
      "sign-in": { title: "Sign in", states: SIGN_IN_STATES, Component: SignInPrototype },
      "sign-up": { title: "Sign up", states: SIGN_UP_STATES, Component: SignUpPrototype },
      verify: { title: "Verify email", states: VERIFY_STATES, Component: VerifyEmailPrototype },
      "reset-password": { title: "Forgot password", states: RESET_REQUEST_STATES, Component: ResetRequestPrototype },
      "reset-verify": { title: "Enter reset code", states: RESET_VERIFY_STATES, Component: ResetVerifyPrototype },
      "reset-confirm": { title: "Set new password", states: RESET_CONFIRM_STATES, Component: ResetConfirmPrototype },
    },
  },
  {
    id: "002-employer-vacancies",
    title: "Employer vacancies",
    screens: {
      list: { title: "My vacancies", states: LIST_STATES, Component: VacancyListPrototype },
      new: { title: "Post a vacancy", states: NEW_STATES, Component: VacancyNewPrototype },
      edit: { title: "Edit vacancy", states: EDIT_STATES, Component: VacancyEditPrototype },
      vacancy: { title: "Vacancy page", states: PAGE_STATES, Component: VacancyPagePrototype },
    },
  },
  {
    id: "003-profiles",
    title: "Student and company profiles",
    screens: {
      onboarding: { title: "Student onboarding: profile", states: STUDENT_ONBOARDING_STATES, Component: StudentOnboardingPrototype },
      profile: { title: "My profile", states: PROFILE_STATES, Component: StudentProfilePrototype },
      "company-onboarding": { title: "Company onboarding", states: COMPANY_ONBOARDING_STATES, Component: CompanyOnboardingPrototype },
      "company-profile": { title: "Company profile", states: PROFILE_EDIT_STATES, Component: CompanyProfilePrototype },
    },
  },
  {
    id: "004-student-opportunities",
    title: "Student opportunities",
    screens: {
      list: { title: "Opportunities", states: OPPORTUNITIES_LIST_STATES, Component: OpportunitiesListPrototype },
      details: { title: "Opportunity details", states: DETAILS_STATES, Component: OpportunityDetailsPrototype },
    },
  },
  {
    id: "005-landing-role-choice",
    title: "Landing and role choice",
    screens: {
      landing: { title: "Landing", states: LANDING_STATES, Component: LandingPrototype },
      "choose-role": { title: "Sign up: choose role", states: ROLE_STATES, Component: RoleStepPrototype },
      "account-details": { title: "Sign up: account details", states: ACCOUNT_DETAILS_STATES, Component: AccountDetailsPrototype },
    },
  },
  {
    id: "006-cv",
    title: "Student CV",
    screens: {
      profile: { title: "My profile with CV", states: CV_STATES, Component: CvProfilePrototype },
    },
  },
  {
    id: "007-cv-skills",
    title: "CV skills",
    screens: {
      profile: { title: "My profile: Skills section and PDF-only CV", states: SKILLS_PROFILE_STATES, Component: SkillsProfilePrototype },
      skills: { title: "Skills: find, review, edit", states: SKILLS_STATES, Component: SkillsPrototype },
    },
  },
  {
    id: "010-opportunity-matching",
    title: "Opportunity matching",
    screens: {
      matches: { title: "Matches (direction B as approved in round 3)", states: MATCHES_STATES, Component: MatchesPrototype },
      catalogue: { title: "Opportunities with percents (same shell)", states: CATALOGUE_STATES, Component: CataloguePrototype },
      details: { title: "Opportunity details with match", states: MATCH_DETAILS_STATES, Component: DetailsPrototype },
      "match-details": { title: "Opportunity details opened from Matches (← Matches)", states: MATCH_DETAILS_STATES, Component: DetailsPrototype },
    },
  },
  {
    id: "008-profile-analysis",
    title: "Profile analysis",
    screens: {
      profile: { title: "My profile: the analysis entry", states: ANALYSIS_PROFILE_STATES, Component: AnalysisProfilePrototype },
      analysis: { title: "Profile analysis", states: ANALYSIS_STATES, Component: AnalysisPrototype },
      refine: { title: "AI questions: one at a time (revision 16)", states: REFINE_STATES, Component: RefinePrototype },
    },
  },
  {
    id: "011-candidate-matching",
    title: "Recommended candidates",
    screens: {
      candidates: { title: "Candidates (ranked list for one open vacancy)", states: CANDIDATES_LIST_STATES, Component: CandidatesPrototype },
      candidate: { title: "Candidate (profile, match, contacts, CV)", states: CANDIDATE_STATES, Component: CandidatePrototype },
      vacancy: { title: "Vacancy page with the Candidates section", states: CANDIDATES_VACANCY_STATES, Component: CandidatesVacancyPrototype },
      profile: { title: "My profile: Visible to employers", states: VISIBILITY_PROFILE_STATES, Component: VisibilityProfilePrototype },
      notice: { title: "One-time notice for existing students (revision 1a)", states: NOTICE_STATES, Component: NoticePrototype },
      onboarding: { title: "Onboarding, last step: one line about visibility", states: CANDIDATES_ONBOARDING_STATES, Component: CandidatesOnboardingPrototype },
    },
  },
  {
    id: "012-applications",
    title: "Applications",
    screens: {
      catalogue: { title: "Student: catalogue with the status tag in the card footer", states: APPLY_CATALOGUE_STATES, Component: ApplyCataloguePrototype },
      matches: { title: "Student: Matches with the status tag", states: APPLY_MATCHES_STATES, Component: ApplyMatchesPrototype },
      details: { title: "Student: opportunity details, Apply dialog and status", states: APPLY_DETAILS_STATES, Component: ApplyDetailsPrototype },
      applications: { title: "Student: Applications (Tracker)", states: APPLICATIONS_STATES, Component: ApplicationsPrototype },
      vacancy: { title: "Employer: vacancy page, Applicants above Candidates", states: APPLICANTS_VACANCY_STATES, Component: ApplicantsVacancyPrototype },
      applicant: { title: "Employer: applicant (Detail), stage actions and interview dialog", states: APPLICANT_STATES, Component: ApplicantPrototype },
      vacancies: { title: "Employer: vacancies list with Delete", states: VACANCIES_STATES, Component: VacanciesPrototype },
    },
  },
  {
    id: "013-career-v2",
    title: "Career recommendations, version 2 (one question, one answer)",
    screens: {
      career: { title: "Career: the question, the three directions, change answers", states: CAREER_V2_STATES, Component: CareerV2Prototype },
      details: { title: "Opportunity details opened from Career (← Career)", states: CAREER_V2_DETAILS_STATES, Component: CareerV2DetailsPrototype },
    },
  },
  {
    id: "014-non-it-fields",
    title: "Non-IT fields: the grouped field pickers and Career openings",
    screens: {
      onboarding: { title: "Student onboarding, Looking for step", states: STUDENT_ONBOARDING_STATES, Component: StudentOnboardingPrototype },
      profile: { title: "Student profile: Looking for shows non-IT fields (state non-it)", states: PROFILE_STATES, Component: StudentProfilePrototype },
      edit: { title: "Student profile edit: Looking for section, grouped Combobox", states: SECTION_STATES["looking-for"], Component: LookingForPrototype },
      "vacancy-new": { title: "Employer: post a vacancy, grouped Field (state basics-non-it)", states: NEW_STATES, Component: VacancyNewPrototype },
      "vacancy-edit": { title: "Employer: edit a vacancy, grouped Field", states: EDIT_STATES, Component: VacancyEditPrototype },
      opportunities: { title: "Student: Opportunities, Field filter in two groups (state filters-open; ?field=finance&field=sales)", states: OPPORTUNITIES_LIST_STATES, Component: OpportunitiesListPrototype },
      career: { title: "Student: Career, non-IT openings listed / none now (state non-it)", states: CAREER_V2_STATES, Component: CareerV2Prototype },
    },
  },
  {
    id: "015-work-experience",
    title: "Work experience in the student profile",
    screens: {
      profile: { title: "My profile: Work experience, filled and empty", states: EXPERIENCE_PROFILE_STATES, Component: ExperienceProfilePrototype },
      analysis: { title: "Profile analysis: readiness copy and an experience step", states: EXPERIENCE_ANALYSIS_STATES, Component: ExperienceAnalysisPrototype },
      career: { title: "Career: an experience evidence row", states: EXPERIENCE_CAREER_STATES, Component: ExperienceCareerPrototype },
      candidate: { title: "Employer: candidate (011 page) with Work experience; state minimal = none", states: CANDIDATE_STATES, Component: CandidatePrototype },
      applicant: { title: "Employer: applicant (012 page) with Work experience; state no-note / minimal = none", states: APPLICANT_STATES, Component: ApplicantPrototype },
    },
  },
  {
    id: "016-profile-section-edit",
    title: "Edit the profile by section (an Edit button per section, short forms, entry lists); walkable: My profile to section to Save and back",
    screens: {
      profile: { title: "My profile: an Edit button in every section (start of the flow)", states: SECTION_PROFILE_STATES, Component: SectionProfilePrototype },
      "about-you": { title: "Section: About you", states: SECTION_STATES["about-you"], Component: AboutYouPrototype },
      studies: { title: "Section: Studies", states: SECTION_STATES.studies, Component: StudiesPrototype },
      "looking-for": { title: "Section: Looking for", states: SECTION_STATES["looking-for"], Component: LookingForPrototype },
      languages: { title: "Section: Languages", states: SECTION_STATES.languages, Component: LanguagesPrototype },
      contacts: { title: "Section: Contacts", states: SECTION_STATES.contacts, Component: ContactsPrototype },
      projects: { title: "Projects: the list", states: PROJECTS_STATES, Component: ProjectsPrototype },
      project: { title: "Project: one entry (?entry=p1 or new)", states: PROJECT_STATES, Component: ProjectPrototype },
      experience: { title: "Work experience: the list", states: EXPERIENCE_LIST_STATES, Component: ExperienceListPrototype },
      "experience-entry": { title: "Work experience: one entry (?entry=x1 or new)", states: EXPERIENCE_ENTRY_STATES, Component: ExperienceEntryPrototype },
    },
  },
];
