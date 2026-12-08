import { useEffect, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { StudentLayout } from "@/app/layouts";
import { Cluster, PageBody, Section, Show, Stack, StickyBar, TwoColumn } from "@/components/layout";
import { FactList, MatchBreakdown, MatchPercent, SkillBreakdown, vacancyTypeTone, type Fact } from "@/components/domain";
import { Icon } from "@/components/icons";
import {
  Avatar, BackLink, Button, Card, Container, EmptyState, ExternalLink, PageHeader, Skeleton, Tag, TextLink, Tray,
} from "@/components/ui";
import { formatSalary } from "@/lib/money";
import { optionLabel } from "@/features/company-vacancies/model";
import { deadlineInfo, postedAgo, type OpportunityCatalog, type OpportunityDetail } from "../model";
import { percentOf } from "./matchParts";
import styles from "./opportunities.module.css";

/*
 * Detail archetype: one opportunity, everything the employer published.
 * Presentational: data and callbacks in, JSX out. `match`, `apply` and `save` are slots for the later matching, applying and
 * saving features: the application never passes them. Without them the decision panel is the requirements (Required and Nice to
 * have skills), the facts and the deadline, and stands on its own (research R11).
 */

export type OpportunityDetailsState = "ready" | "loading" | "unavailable" | "error";

export type OpportunityDetailsViewProps = {
  state: OpportunityDetailsState;
  opportunity?: OpportunityDetail;
  catalog: OpportunityCatalog;
  /** ISO date; the deadline is relative to it */
  today: string;
  /** The list with the search, filters, sort and page the student left (router state), else the plain list */
  backTo: string;
  /** The back link's label: "Opportunities" (default) or "Matches" when opened from the matches page (010) */
  backLabel?: string;
  onCopyLink: () => void;
  onRetry: () => void;
  /** Move focus to the title once it renders (arrival from the Matches page, 010) */
  focusHeading?: boolean;
  /** 010 — where "Add skills" goes (the no-skills note in the decision panel) */
  skillsHref?: string;
  /**
   * Later feature — Apply. Never passed by the application.
   * Applied: `appliedLabel` ("Applied on 7 Dec") and `status` (a StatusTag) replace the deadline and the button.
   * `unavailable` ("This vacancy is closed") replaces the deadline and removes the button.
   */
  apply?: { applied: boolean; onApply: () => void; appliedLabel?: string; status?: ReactNode; unavailable?: string };
  /** Later feature — bookmark. Never passed by the application. */
  save?: { saved: boolean; onToggle: () => void };
};

const paragraphs = (text: string) => text.split("\n").filter((line) => line.trim());

export function OpportunityDetailsView(p: OpportunityDetailsViewProps) {
  const ready = p.state === "ready";
  useEffect(() => {
    if (!p.focusHeading || !ready) return;
    const h = document.querySelector<HTMLElement>("[data-testid=details-header] h1");
    if (!h) return;
    h.tabIndex = -1;
    h.focus();
  }, [p.focusHeading, ready]);
  const navigate = useNavigate();
  const o = p.opportunity;
  const loading = p.state === "loading";

  if (p.state === "unavailable" || (p.state === "ready" && !o)) {
    return (
      <StudentLayout>
        <Container width="content">
          <PageBody className={styles.notFound}>
            <Tray data-testid="opportunity-unavailable">
              <EmptyState
                icon={<Icon name="vacancy" size={20} />}
                title="This opportunity is no longer available"
                description="It may have closed, been paused or been removed by the company."
                actions={<Button size="sm" onClick={() => navigate(p.backTo)}>Browse opportunities</Button>}
              />
            </Tray>
          </PageBody>
        </Container>
      </StudentLayout>
    );
  }

  if (p.state === "error") {
    return (
      <StudentLayout>
        <Container width="content">
          <PageHeader eyebrow={<BackLink to={p.backTo}>{p.backLabel ?? "Opportunities"}</BackLink>} title="Opportunity" />
          <PageBody>
            <Tray>
              <EmptyState
                tone="error"
                title="Couldn't load this opportunity"
                description="Check your connection and try again."
                actions={<Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
              />
            </Tray>
          </PageBody>
        </Container>
      </StudentLayout>
    );
  }

  if (loading || !o) {
    return (
      <StudentLayout>
        <Container>
          <PageHeader
            eyebrow={<BackLink to={p.backTo}>{p.backLabel ?? "Opportunities"}</BackLink>}
            title={<Skeleton width={320} height={24} />}
            description={<Skeleton width={220} height={14} />}
          />
          <PageBody>
            <TwoColumn
              sticky
              aside={
                <Tray header={<Skeleton width={80} height={20} radius={8} />} footer={<Skeleton width={140} height={14} />} aria-busy="true">
                  <Stack gap={14}>
                    <Skeleton width="70%" height={14} />
                    <Skeleton width="50%" height={14} />
                    <Skeleton height={1} />
                    <Skeleton width={80} height={12} />
                    <Cluster gap={6}><Skeleton width={64} height={26} radius={8} /><Skeleton width={52} height={26} radius={8} /><Skeleton width={72} height={26} radius={8} /></Cluster>
                  </Stack>
                </Tray>
              }
              main={
                <Stack gap={24} aria-busy="true">
                  <Card padding="lg"><Stack gap={12}>{[1, 2, 3, 4].map((i) => <Skeleton key={i} height={14} width={i === 4 ? "60%" : "100%"} />)}</Stack></Card>
                  <Card><Cluster gap={12} nowrap><Skeleton width={40} height={40} radius={10} /><Stack gap={6}><Skeleton width={160} height={14} /><Skeleton width={220} height={12} /></Stack></Cluster></Card>
                </Stack>
              }
            />
          </PageBody>
        </Container>
      </StudentLayout>
    );
  }

  const typeLabel = optionLabel(p.catalog.types, o.type) ?? "";
  const city = optionLabel(p.catalog.cities, o.city);
  const format = optionLabel(p.catalog.formats, o.format);
  const deadline = deadlineInfo(o.applyBy, p.today, true);
  const salaryText = formatSalary(o.salary, p.catalog.currencies);
  const facts: Fact[] = [
    o.format === "remote"
      ? { icon: "remote", label: "Remote" }
      : { icon: "location", label: [city, format].filter(Boolean).join(" · ") },
    ...(o.duration ? [{ icon: "duration" as const, label: o.duration }] : []),
    ...(salaryText ? [{ icon: "salary" as const, label: salaryText }] : []),
  ];
  const deadlineEl = (
    <span className={styles.deadline} data-soon={deadline.soon || undefined} data-testid="opportunity-deadline">
      <Icon name={deadline.soon ? "interview" : "deadline"} size={16} />
      {deadline.label}
    </span>
  );
  const m = o.match;
  const score = percentOf(m);
  // no percent (no match data, no saved skills): the published skills as a plain Required / Nice to have list (004)
  const skills = [...o.requiredSkills.map((name) => ({ name, required: true })), ...o.niceSkills.map((name) => ({ name, required: false }))];
  const c = o.company;
  const companyMeta = [optionLabel(p.catalog.industries, c.industry), optionLabel(p.catalog.companySizes, c.size), optionLabel(p.catalog.cities, c.city)].filter(Boolean);
  const host = c.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

  const ap = p.apply;
  // phones without skills or a score have no match tray: the status and the Apply button must not depend on it
  const hideTray = score === undefined && skills.length === 0;
  const canApply = Boolean(ap && !ap.applied && !ap.unavailable);
  const statusEl = ap?.applied ? (ap.status ?? <Tag tone="neutral">Applied</Tag>) : null;
  const appliedLine = (testids: boolean) =>
    ap && (
      <div className={styles.appliedNote} data-testid={testids ? "applied-note" : undefined}>
        <span className={styles.deadline}><Icon name="check" size={16} />{ap.appliedLabel ?? "Applied"}</span>
        {ap.unavailable && <span className={styles.rowMeta}>{ap.unavailable}</span>}
      </div>
    );
  // the Apply button of the tray is for desktop; below 1024 the StickyBar holds the only one
  const applyBtn = canApply && ap && (
    <Show above="lg"><Button size="sm" onClick={ap.onApply}>Apply</Button></Show>
  );
  // the footer of the decision tray: deadline + Apply, or what happened to the application
  const applyFooter = ap && (
    ap.applied ? (
      <>
        {appliedLine(true)}
        {statusEl}
      </>
    ) : ap.unavailable ? (
      <span className={styles.deadline} data-testid="vacancy-unavailable"><Icon name="deadline" size={16} />{ap.unavailable}</span>
    ) : (
      <>{deadlineEl}{applyBtn}</>
    )
  );
  // on a phone without a tray, the status line of the application sits in the summary instead of the deadline
  const phoneStatus =
    hideTray && ap && (ap.applied || ap.unavailable) ? (
      ap.applied ? (
        <>{appliedLine(false)}{statusEl}</>
      ) : (
        <span className={styles.deadline}><Icon name="deadline" size={16} />{ap.unavailable}</span>
      )
    ) : null;
  const toBreakdown = () => {
    const el = document.getElementById("match-breakdown");
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    el.focus({ preventScroll: true });
  };

  /** The one-line state of the match, used on phones above the description and as the head of the panel on desktop */
  const noMatch =
    m?.status === "not_enough_data" ? (
      <p className={styles.noMatch} data-testid="match-note">Not enough data to match — the employer listed no skills</p>
    ) : m?.status === "no_skills" ? (
      <p className={styles.noMatch} data-testid="no-skills-note">
        Add your skills to see how well you match.{" "}
        {p.skillsHref && <TextLink to={p.skillsHref}>Add skills</TextLink>}
      </p>
    ) : null;

  return (
    <StudentLayout>
      <Container>
        <PageHeader
          data-testid="details-header"
          eyebrow={<BackLink to={p.backTo}>{p.backLabel ?? "Opportunities"}</BackLink>}
          title={o.title}
          description={`${c.name} · ${postedAgo(o.publishedOn, p.today)}`}
          actions={
            p.save && (
              <Button variant="secondary" size="sm" icon={<Icon name="saved" fill={p.save.saved ? "currentColor" : "none"} />} aria-pressed={p.save.saved} onClick={p.save.onToggle}>
                {p.save.saved ? "Saved" : "Save"}
              </Button>
            )
          }
        />
        <PageBody>
          <TwoColumn
            sticky
            hideAsideOnMobile={hideTray}
            aside={
              <Tray
                id="match-breakdown"
                className={styles.breakdownTray}
                tabIndex={-1}
                aria-label="Match breakdown"
                data-testid="decision-panel"
                header={
                  <>
                    <Tag tone={vacancyTypeTone(o.type)}>{typeLabel}</Tag>
                    <span className={styles.rowMeta}>{optionLabel(p.catalog.fields, o.field)}</span>
                  </>
                }
                footer={applyFooter}
              >
                <div className={styles.asideBlock}>
                  {m && (
                    <>
                      {score !== undefined && m.required && m.nice ? (
                        <>
                          <div>
                            <MatchPercent percent={score} size="lg" />
                            <p className={styles.caption} data-testid="match-caption">Based on the skills on your profile and the fields you look for. Not a hiring estimate.</p>
                          </div>
                          {m.reason && (
                            <div data-testid="match-reason">
                              <p className={styles.reasonLabel}>Why it fits</p>
                              <p className={styles.reasonText}>{m.reason}</p>
                            </div>
                          )}
                          <div className={styles.divider} />
                          <MatchBreakdown required={m.required} nice={m.nice} />
                          <p className={styles.fieldNote} data-testid="field-match">
                            <Icon name={m.fieldMatch ? "check" : "close"} size={14} />
                            {m.fieldMatch ? "In a field you are looking for" : "Not in a field you are looking for"}
                          </p>
                        </>
                      ) : (
                        noMatch
                      )}
                    </>
                  )}
                  {score === undefined && skills.length > 0 && <SkillBreakdown skills={skills} />}
                  <Show above="lg">
                    <Stack gap={14}>
                      {(m || skills.length > 0) && <div className={styles.divider} />}
                      <FactList layout="list" facts={facts} />
                      {!ap && deadlineEl}
                    </Stack>
                  </Show>
                </div>
              </Tray>
            }
            main={
              <Stack gap={24}>
                <Show below="lg">
                  <div className={styles.mobileSummary} data-testid="mobile-summary">
                    <FactList facts={facts} />
                    {phoneStatus ?? deadlineEl}
                    {m && (
                      <div className={styles.matchLine}>
                        {score !== undefined ? (
                          <>
                            <MatchPercent percent={score} />
                            <button type="button" className={styles.inlineLink} onClick={toBreakdown}>See match breakdown</button>
                          </>
                        ) : (
                          noMatch
                        )}
                      </div>
                    )}
                  </div>
                </Show>
                <Section title="About this opportunity">
                  <Card padding="lg">
                    <div className={styles.prose} data-testid="opportunity-description">
                      {paragraphs(o.description).map((line, i) => <p key={i}>{line}</p>)}
                    </div>
                  </Card>
                </Section>
                <Section title={`About ${c.name}`}>
                  <Card padding="lg" data-testid="company-card">
                    <div className={styles.company}>
                      <Cluster gap={12} nowrap>
                        <Avatar name={c.name} shape="square" />
                        <div className={styles.rowMain}>
                          <span className={styles.rowTitle}>{c.name}</span>
                          {companyMeta.length > 0 && <span className={styles.rowMeta}>{companyMeta.join(" · ")}</span>}
                        </div>
                      </Cluster>
                      {c.description && (
                        <div className={styles.prose}>
                          {paragraphs(c.description).map((line, i) => <p key={i}>{line}</p>)}
                        </div>
                      )}
                      {c.website && host && (
                        <ExternalLink href={c.website} target="_blank" rel="noopener noreferrer">{host}</ExternalLink>
                      )}
                    </div>
                  </Card>
                </Section>
                <div>
                  <Button variant="ghost" size="sm" icon={<Icon name="copy" />} onClick={p.onCopyLink}>Copy link</Button>
                </div>
              </Stack>
            }
          />
          {canApply && ap && (
            <StickyBar mobileOnly>
              {score !== undefined ? <MatchPercent percent={score} /> : <span />}
              <Button size="md" onClick={ap.onApply}>Apply</Button>
            </StickyBar>
          )}
        </PageBody>
      </Container>
    </StudentLayout>
  );
}
