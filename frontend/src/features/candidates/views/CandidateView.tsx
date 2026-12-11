import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { EmployerLayout } from "@/app/layouts";
import { PageBody, Section, Stack, TwoColumn } from "@/components/layout";
import { FactList, MatchBreakdown, MatchPercent, SkillChip, type Fact } from "@/components/domain";
import { Icon } from "@/components/icons";
import { BackLink, Button, Card, Container, EmptyState, PageHeader, Skeleton, Tray } from "@/components/ui";
import { optionLabel, studyHeadline, type ProfileCatalog } from "@/features/profiles/model";
import { AboutBlock, ContactList, EducationEntry, ExperienceList, LanguageList, LookingForEntry, ProjectList } from "@/features/profiles/views/profile-parts";
import { asStudentProfile, fileSize, type CandidateProfile, type CandidateState } from "../model";
import styles from "./candidates.module.css";

export type CandidateViewProps = {
  state: CandidateState;
  candidate?: CandidateProfile;
  catalog: ProfileCatalog;
  onDownloadCv: () => void;
  /** "Download CV" is running */
  downloading?: boolean;
  onRetry?: () => void;
  routes: { list: string };
};

/**
 * S2 — /company/vacancies/:id/candidates/:profileId. Archetype: Detail (employer), reference /styleguide/templates/candidate.
 * PageHeader (BackLink "Candidates" · name · studies and city) → TwoColumn end 360 sticky: main = Card with the profile as the
 * student wrote it (About · Education · Skills · Work experience · Projects · Languages · Contacts with the sign-in email first);
 * aside = Tray (header: the vacancy · card: percent + the Required / Nice to have split · footer: the one primary, Download CV).
 * No status actions: Novio has no applications yet, the employer reaches the student outside the app.
 * Below 1024 the tray comes first.
 */
/** Phones (below 640, the stylesheet's breakpoint): a 40 px primary and no jump link. */
export function usePhone(): boolean {
  const query = "(max-width: 639.98px)";
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setPhone(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

export function CandidateView(p: CandidateViewProps) {
  const navigate = useNavigate();
  const phone = usePhone();
  const c = p.candidate;
  const back = <BackLink to={p.routes.list}>Candidates</BackLink>;

  if (p.state === "not-available" || (p.state === "ready" && !c)) {
    return (
      <EmployerLayout>
        <Container width="content">
          <PageHeader eyebrow={back} title="Candidate" />
          <PageBody>
            <Card padding="lg">
              <EmptyState
                icon={<Icon name="candidate" size={20} />}
                title="This candidate is not available"
                description="Go back to the list to see who you can open."
                actions={<Button onClick={() => navigate(p.routes.list)}>Back to candidates</Button>}
                data-testid="candidate-not-available"
              />
            </Card>
          </PageBody>
        </Container>
      </EmployerLayout>
    );
  }

  if (p.state === "error") {
    return (
      <EmployerLayout>
        <Container width="content">
          <PageHeader eyebrow={back} title="Candidate" />
          <PageBody>
            <Card padding="lg">
              <EmptyState
                tone="error"
                title="Couldn't load this candidate"
                description="Check your connection and try again."
                actions={<Button variant="secondary" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
                data-testid="candidate-error"
              />
            </Card>
          </PageBody>
        </Container>
      </EmployerLayout>
    );
  }

  if (p.state === "loading" || !c) return <CandidateSkeleton back={back} />;

  const city = optionLabel(p.catalog.cities, c.city);
  const facts: Fact[] = [
    { icon: "education", label: studyHeadline(c, p.catalog.degrees) },
    ...(city ? [{ icon: "location" as const, label: city }] : []),
  ];
  const m = c.match;

  return (
    <EmployerLayout>
      <Container>
        <PageHeader
          eyebrow={back}
          title={c.fullName}
          description={<FactList facts={facts} trailing={phone ? undefined : <ContactsJump />} />}
        />
        <PageBody>
          <TwoColumn
            sticky
            asideFirstOnMobile
            aside={
              <Tray
                data-testid="decision-panel"
                header={<span className={styles.forVacancy}>For {c.vacancy.title}</span>}
                footer={
                  c.cv ? (
                    <div className={styles.footerRow} data-testid="candidate-cv">
                      <span className={styles.cvMeta}>PDF · {fileSize(c.cv.sizeBytes)}</span>
                      <Button size={phone ? "md" : "sm"} icon={<Icon name="download" />} loading={p.downloading} onClick={() => !p.downloading && p.onDownloadCv()}>Download CV</Button>
                    </div>
                  ) : (
                    <span data-testid="candidate-no-cv">No CV uploaded</span>
                  )
                }
              >
                <div className={styles.asideBlock}>
                  <div>
                    <MatchPercent percent={m.percent} size="lg" label="candidate match" />
                    <p className={styles.caption} data-testid="match-caption">Based on the skills the student saved and the fields they look for. Not an assessment of the student.</p>
                  </div>
                  <div className={styles.divider} />
                  <MatchBreakdown required={m.required} nice={m.nice} subject="candidate" />
                  <p className={styles.fieldNote} data-testid="field-match" data-match={m.fieldMatch}>
                    <Icon name={m.fieldMatch ? "check" : "close"} size={14} />
                    {m.fieldMatch ? "In a field the candidate looks for" : "Not in a field the candidate looks for"}
                  </p>
                </div>
              </Tray>
            }
            main={
              <CandidateProfileCard candidate={c} catalog={p.catalog} />
            }
          />
        </PageBody>
      </Container>
    </EmployerLayout>
  );
}

/**
 * The profile as the student wrote it: Looking for · About · Education · Skills · Work experience (015, only when present) · Projects · Languages · Contacts (sign-in email
 * first), in one Card. Shared by the Candidate page (011) and the Applicant page (012).
 */
export function CandidateProfileCard({ candidate: c, catalog }: { candidate: CandidateProfile; catalog: ProfileCatalog }) {
  const profile = asStudentProfile(c);
  const p = { catalog };
  type Block = { key: string; node: ReactNode };
  const sections = ([
    c.lookingForFields.length > 0 || c.positionTypes.length > 0
      ? { key: "looking-for", node: <Section title="Looking for"><LookingForEntry profile={profile} fields={p.catalog.fields} types={p.catalog.types} /></Section> }
      : null,
    c.about ? { key: "about", node: <Section title="About"><AboutBlock profile={profile} editTo="" /></Section> } : null,
    { key: "education", node: <Section title="Education"><EducationEntry profile={profile} /></Section> },
    c.skills.length > 0
      ? { key: "skills", node: <Section title="Skills"><div className={styles.chips} data-testid="candidate-skills">{c.skills.map((s) => <SkillChip key={s} name={s} />)}</div></Section> }
      : null,
    // 015: the section is left out entirely when there are no entries (no empty block, no "no experience" wording)
    c.experiences && c.experiences.length > 0 ? { key: "experience", node: <Section title="Work experience"><ExperienceList experiences={c.experiences} /></Section> } : null,
    c.projects.length > 0 ? { key: "projects", node: <Section title="Projects"><ProjectList profile={profile} /></Section> } : null,
    c.languages.length > 0 ? { key: "languages", node: <Section title="Languages"><LanguageList profile={profile} levels={p.catalog.languageLevels} /></Section> } : null,
    {
      key: "contacts",
      node: (
        <Section title="Contacts" id="candidate-contacts" tabIndex={-1} className={styles.target}>
          <ContactList profile={profile} email={c.email} />
        </Section>
      ),
    },
  ] as (Block | null)[]).filter((x): x is Block => Boolean(x));
  return (
    <Card padding="lg" data-testid="candidate-profile">
      <Stack gap={24}>
        {sections.map((s, i) => (
          <Fragment key={s.key}>
            {i > 0 && <div className={styles.divider} />}
            {s.node}
          </Fragment>
        ))}
      </Stack>
    </Card>
  );
}

/** The way to the contacts from the top of the page (they close the profile): a small link beside the facts. */
export function ContactsJump() {
  return (
    <li className={styles.jumpItem}>
      <a
        className={styles.jump}
        href="#candidate-contacts"
        data-testid="contacts-jump"
        onClick={(e) => {
          e.preventDefault();
          const target = document.getElementById("candidate-contacts");
          if (!target) return;
          const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          target.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
          target.focus({ preventScroll: true });
        }}
      >
        <Icon name="email" size={14} />
        Contacts
      </a>
    </li>
  );
}

function CandidateSkeleton({ back }: { back: ReactNode }) {
  return (
    <EmployerLayout>
      <Container>
        <PageHeader eyebrow={back} title={<Skeleton width={280} height={26} />} description={<Skeleton width={320} height={14} />} />
        <PageBody aria-busy="true" data-testid="candidate-loading">
          <span className="sr-only">Loading candidate</span>
          <TwoColumn
            sticky
            asideFirstOnMobile
            aside={
              <Tray header={<Skeleton width={180} height={14} />} footer={<Skeleton width={120} height={12} />}>
                <Stack gap={14}><Skeleton width={150} height={36} /><Skeleton height={12} /><Skeleton height={1} /><Skeleton width="60%" height={14} /><Skeleton height={26} /><Skeleton height={26} /></Stack>
              </Tray>
            }
            main={
              <Card padding="lg">
                <Stack gap={24}>
                  {[1, 2, 3].map((i) => (
                    <Stack key={i} gap={12}><Skeleton width={96} height={16} /><Skeleton height={14} /><Skeleton height={14} width="80%" /></Stack>
                  ))}
                </Stack>
              </Card>
            }
          />
        </PageBody>
      </Container>
    </EmployerLayout>
  );
}
