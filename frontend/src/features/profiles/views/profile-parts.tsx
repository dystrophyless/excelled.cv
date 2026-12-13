import { Fragment, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { Stack } from "@/components/layout";
import { BrandIcon, Icon } from "@/components/icons";
import { Button, ExternalLink, Skeleton } from "@/components/ui";
import { contactRows, formatGpa, optionLabel, projectLinkLabel, type Option, type StudentContacts, type StudentProfile } from "../model";
import { experienceKindLabel, formatPeriod, type StudentExperience } from "../experience";
import { findUniversity } from "../universities";
import styles from "./profiles.module.css";

/*
 * Blocks of S2 "My profile" (round 7 layout, extended in round 13). Each fact appears once on the page:
 * identity = name + "{Major} · {Degree}, {n} year" + city · Looking for = fields + position types ·
 * Education = university + its city, GPA on the right · Projects · Languages · Contacts.
 * Empty optional sections are not drawn in the card; the owner panel lists them with "Add" (About keeps its prompt).
 */

/** 016: the Edit button at the right of a section's title (ghost sm, like "Edit skills"); its name says which section. */
export function SectionEdit({ label, to, beside }: { label: string; to: string; /** next to the name at the top, not on a section title */ beside?: boolean }) {
  const navigate = useNavigate();
  return (
    <span className={beside ? styles.editActionName : styles.editAction}>
      <Button variant="ghost" size="sm" icon={<Icon name="edit" />} aria-label={`Edit ${label.toLowerCase()}`} onClick={() => navigate(to)} data-testid="section-edit">
        Edit
      </Button>
    </span>
  );
}

/** 016: what an "Add" button adds; the page decides the address (new editors) or falls back to `edit#<target>` (old long form). */
export type AddTarget = "city" | "about" | "gpa" | "projects" | "experience" | "languages" | "contacts";
export type ProfileBlockProps = { profile: StudentProfile; editTo: string; addTo?: (target: AddTarget) => string };

/** Education entry: 40px icon tile + title row (university · GPA on the right) + one meta line — 20 + 20 = 40. */
export function EducationEntry({ profile: pr }: { profile: StudentProfile }) {
  const uni = findUniversity(pr.university);
  return (
    <div className={styles.entry} data-testid="profile-education">
      <span className={styles.iconTile} aria-hidden="true"><Icon name="education" size={20} /></span>
      <span className={styles.entryText}>
        <span className={styles.entryHead}>
          <span className={styles.entryTitle}>{pr.university}</span>
          {pr.gpa && <span className={styles.entryAside} data-testid="profile-gpa">GPA <strong>{formatGpa(pr.gpa)}</strong></span>}
        </span>
        {uni && <span className={styles.entryMeta}>{uni.city}</span>}
      </span>
    </div>
  );
}

/**
 * Looking for: the same entry shape as Education — fields of work as the title, position types as the meta.
 * No field ("I'm not sure yet") reads as a choice, not a gap: "Open to any field" · "Still exploring · Internship".
 */
export function LookingForEntry({ profile: pr, fields, types }: { profile: StudentProfile; fields: Option[]; types: Option[] }) {
  // "Internship", "Internship or research", "Internship, full-time or research" (up to four types)
  const typeNames = pr.positionTypes.map((t) => optionLabel(types, t)).map((t, i) => (i === 0 ? t : t.toLowerCase()));
  const typeText = typeNames.length > 2 ? `${typeNames.slice(0, -1).join(", ")} or ${typeNames[typeNames.length - 1]}` : typeNames.join(" or ");
  const exploring = pr.lookingForFields.length === 0; // "I'm not sure yet"
  return (
    <div className={styles.entry} data-testid="profile-looking-for" data-exploring={exploring || undefined}>
      <span className={styles.iconTile} aria-hidden="true"><Icon name={exploring ? "search" : "vacancy"} size={20} /></span>
      <span className={styles.entryText}>
        <span className={styles.entryTitle}>
          {exploring ? "Open to any field" : pr.lookingForFields.map((f) => optionLabel(fields, f)).join(", ")}
        </span>
        <span className={styles.entryMeta}>{exploring ? `Still exploring · ${typeText}` : typeText}</span>
      </span>
    </div>
  );
}

type ProseBlock = { kind: "p"; lines: string[] } | { kind: "ul"; items: string[] };

/**
 * Plain text → display blocks (display only, the stored text is never changed). CRLF is normalised, a run of blank lines
 * is one paragraph break, a run of lines starting with "- " is a list, every other newline is a line break.
 * No Markdown or HTML: the result is rendered as React text.
 */
export function parseProse(text: string): ProseBlock[] {
  const blocks: ProseBlock[] = [];
  let cur: ProseBlock | null = null;
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (line.trim() === "") { cur = null; continue; }
    const item = line.startsWith("- ") ? line.slice(2).trim() : null;
    if (item) {
      if (cur?.kind !== "ul") { cur = { kind: "ul", items: [] }; blocks.push(cur); }
      cur.items.push(item);
    } else {
      if (cur?.kind !== "p") { cur = { kind: "p", lines: [] }; blocks.push(cur); }
      cur.lines.push(line);
    }
  }
  return blocks;
}

/** The shared reader for short free texts (About, project descriptions): paragraphs, line breaks and "- " lists. */
export function Prose({ text, className, ...rest }: { text: string; className?: string; "data-testid"?: string }) {
  return (
    <div className={[styles.prose, className].filter(Boolean).join(" ")} {...rest}>
      {parseProse(text).map((b, i) =>
        b.kind === "ul" ? (
          <ul key={i} className={styles.proseList}>
            {b.items.map((it, j) => <li key={j}>{it}</li>)}
          </ul>
        ) : (
          <p key={i} className={styles.proseParagraph}>
            {b.lines.map((l, j) => (j === 0 ? l : <Fragment key={j}><br />{l}</Fragment>))}
          </p>
        ),
      )}
    </div>
  );
}

/**
 * Projects: a native list, one block per project — title (h3), what it does (Prose), link. The tile sits beside the title;
 * on phones the description and the link start at the card's content edge. A missing field takes no space.
 */
export function ProjectList({ profile: pr }: { profile: StudentProfile }) {
  return (
    <ul className={styles.projects} data-testid="profile-projects">
      {pr.projects.map((p, i) => (
        <li key={i} className={styles.project}>
          <span className={styles.projectTile} aria-hidden="true"><Icon name="project" size={20} /></span>
          <h3 className={styles.projectTitle}>{p.title}</h3>
          {p.description && <Prose className={styles.projectText} text={p.description} />}
          {p.url && (
            <ExternalLink className={styles.projectLink} href={p.url}>
              <span className={styles.projectLinkLabel}>{projectLinkLabel(p.url)}</span>
              <Icon name="external" size={14} className={styles.projectLinkIcon} />
              <span className="sr-only"> — {p.title} (opens in a new tab)</span>
            </ExternalLink>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * 015 Work experience: one block per entry, in the order given (the server's canonical order: current first, then newest).
 * Same shape as a project: tile beside the role (h3); the period sits on the right of the role line like the GPA in Education
 * (under it on phones); organisation and kind on the next line; the description as Prose. A missing description takes no space.
 */
export function ExperienceList({ experiences }: { experiences: StudentExperience[] }) {
  return (
    <ul className={styles.experiences} data-testid="profile-experience">
      {experiences.map((x, i) => (
        <li key={i} className={styles.experience} data-testid="experience-entry">
          <span className={styles.projectTile} aria-hidden="true"><Icon name="experience" size={20} /></span>
          <div className={styles.experienceHead}>
            <h3 className={styles.experienceRole}>{x.role}</h3>
            <span className={styles.experiencePeriod}>{formatPeriod(x.start, x.end)}</span>
          </div>
          <p className={styles.experienceMeta}>
            {x.organisation}
            <span className={styles.experienceKind}> · {experienceKindLabel(x.kind)}</span>
          </p>
          {x.description && <Prose className={styles.experienceText} text={x.description} />}
        </li>
      ))}
    </ul>
  );
}

/**
 * The empty section on My profile: one neutral sentence and one secondary action, like About. It names what counts, never says
 * that something is missing, and is not part of "Complete your profile".
 */
export function ExperienceEmpty({ editTo, addTo }: { editTo: string; addTo?: ProfileBlockProps["addTo"] }) {
  const navigate = useNavigate();
  return (
    <div className={styles.emptyPrompt} data-testid="profile-experience-empty">
      <p className={styles.emptyText}>Internships, part-time jobs, volunteering and freelance work go here, if you have any.</p>
      <Button variant="secondary" size="sm" icon={<Icon name="add" />} onClick={() => navigate(addTo ? addTo("experience") : `${editTo}#experience`)}>Add work experience</Button>
    </div>
  );
}

export function LanguageList({ profile: pr, levels }: { profile: StudentProfile; levels: Option[] }) {
  return (
    <dl className={styles.pairs} data-lead="term" data-testid="profile-languages">
      {pr.languages.map((l) => (
        <div key={l.language} className={styles.pair}>
          <dt>{l.language}</dt>
          <dd>{optionLabel(levels, l.level)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Real logos for brand channels (BrandIcon, brand colour); Lucide for phone and website. */
function ContactGlyph({ id }: { id: keyof StudentContacts }) {
  switch (id) {
    case "whatsapp": return <BrandIcon name="whatsapp" size={20} />;
    case "telegram": return <BrandIcon name="telegram" size={20} />;
    case "linkedinUrl": return <BrandIcon name="linkedin" size={20} />;
    case "githubUrl": return <BrandIcon name="github" size={20} />;
    case "websiteUrl": return <Icon name="website" size={20} className={styles.contactLucide} />;
    default: return <Icon name="phone" size={20} className={styles.contactLucide} />;
  }
}

/**
 * Contacts as ONE block (round 15): a hairline-bordered list, one row per channel = logo · label · value · external
 * cue. The whole row is the link (hover fill, kit focus ring). Phone → tel: (same tab); WhatsApp → wa.me, Telegram →
 * t.me, LinkedIn / GitHub / website open in a new tab with a screen-reader cue. Below 640 the label sits above the value.
 */
export function ContactList({ profile: pr, email }: { profile: StudentProfile; /** 011: the candidate's sign-in email, the first row */ email?: string }) {
  return (
    <ul className={styles.contacts} data-testid="profile-contacts">
      {email && (
        <li className={styles.contactItem}>
          <a className={styles.contactRow} href={`mailto:${email}`} data-testid="contact-email">
            <span className={styles.contactGlyph} aria-hidden="true"><Icon name="email" size={20} className={styles.contactLucide} /></span>
            <span className={styles.contactLabel}>Email<span className="sr-only">: </span></span>
            <span className={styles.contactValue}>{email}</span>
          </a>
        </li>
      )}
      {contactRows(pr.contacts).map((c) => {
        const external = c.id !== "phone";
        return (
          <li key={c.id} className={styles.contactItem}>
            <a
              className={styles.contactRow}
              href={c.href}
              {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
              data-testid={`contact-${c.id}`}
            >
              <span className={styles.contactGlyph} aria-hidden="true"><ContactGlyph id={c.id} /></span>
              <span className={styles.contactLabel}>{c.label}<span className="sr-only">: </span></span>
              <span className={styles.contactValue}>{c.value}</span>
              {external && (
                <>
                  <Icon name="external" size={14} className={styles.contactIcon} />
                  <span className="sr-only"> (opens in a new tab)</span>
                </>
              )}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export const hasContacts = (pr: StudentProfile) => contactRows(pr.contacts).length > 0;

/** About me, or a prompt that reads as an invitation, not as a hole. */
export function AboutBlock({ profile: pr, editTo, addTo }: ProfileBlockProps) {
  const navigate = useNavigate();
  if (pr.about) return <Prose className={styles.about} text={pr.about} data-testid="profile-about" />;
  return (
    <div className={styles.emptyPrompt} data-testid="profile-about-empty">
      <p className={styles.emptyText}>Say what you study, what you enjoy and what you're looking for. Two or three sentences are enough.</p>
      <Button variant="secondary" size="sm" icon={<Icon name="add" />} onClick={() => navigate(addTo ? addTo("about") : `${editTo}#about`)}>Write about yourself</Button>
    </div>
  );
}

/**
 * Optional items the student can add on the profile page, in card order. Required facts are always there, so they
 * don't count. `section` = the Edit profile section the "Add" button opens (`#id`).
 */
export const optionalItems = (pr: StudentProfile) => [
  { id: "city", label: "City", aria: "Add city", section: "city", done: Boolean(pr.city) },
  { id: "about", label: "About me", aria: "Add about me", section: "about", done: Boolean(pr.about) },
  { id: "gpa", label: "GPA", aria: "Add GPA", section: "gpa", done: Boolean(pr.gpa) },
  { id: "projects", label: "Projects", aria: "Add projects", section: "projects", done: pr.projects.length > 0 },
  { id: "languages", label: "Languages", aria: "Add languages", section: "languages", done: pr.languages.length > 0 },
  { id: "contacts", label: "Contacts", aria: "Add contacts", section: "contacts", done: hasContacts(pr) },
];

/** Features that don't exist yet: listed so the student knows what's next, never as working controls. */
/**
 * Owner panel content: "Complete your profile · n of 6 added" + every optional item (added = muted with a check,
 * missing = "Add" → its Edit profile section) while anything is missing. A finished profile shows no completeness
 * block at all (FR-006a). The CV block (006) sits below it.
 */
export function ProfileChecklist({ profile, editTo, addTo, cv, visibility }: ProfileBlockProps & { cv: ReactNode; visibility?: ReactNode }) {
  const navigate = useNavigate();
  const items = optionalItems(profile);
  const done = items.filter((i) => i.done).length;
  const complete = done === items.length;
  return (
    <Stack gap={16} data-testid="profile-checklist">
      {visibility && (
        <>
          {visibility}
          <div className={styles.divider} />
        </>
      )}
      {!complete && (
        <>
          <Stack gap={8} data-testid="profile-completeness">
            <p className={styles.checkHead}>
              <span>Complete your profile</span>
              <span className={styles.rowMeta}>{done} of {items.length} added</span>
            </p>
            <ul className={styles.checkList}>
              {items.map((i) => (
                <li key={i.id} className={styles.checkRow} data-done={i.done || undefined}>
                  <span className={styles.lineIcon} data-tone={i.done ? "success" : undefined} aria-hidden="true">
                    <Icon name={i.done ? "success" : "add"} size={16} />
                  </span>
                  <span className={styles.checkLabel}>
                    {i.label}
                    {i.done && <span className="sr-only"> (added)</span>}
                  </span>
                  {!i.done && (
                    <Button variant="ghost" size="sm" onClick={() => navigate(addTo ? addTo(i.section as AddTarget) : `${editTo}#${i.section}`)} aria-label={i.aria}>Add</Button>
                  )}
                </li>
              ))}
            </ul>
          </Stack>
          <div className={styles.divider} />
        </>
      )}
      {/* 006: the CV block sits below the checklist, so the checklist never jumps when it changes height */}
      {cv}
    </Stack>
  );
}

/** The privacy line on the owner panel header. */
export function PrivateNote() {
  return <span className={styles.trayLabel}><Icon name="lock" size={14} />Only you can see your profile for now</span>;
}

/** 011: the owner's visibility setting. One action, saved at once; the header label and the button always agree. */
export type VisibilityProps = {
  visible: boolean;
  /** the save is running */
  busy?: boolean;
  onChange: (visible: boolean) => void;
};

/** The owner panel's header: what employers can do with the profile right now (replaces "Only you can see your profile"). */
export function VisibilityStatus({ visible }: { visible: boolean }) {
  return (
    <span className={styles.trayLabel} data-testid="visibility-status" data-visible={visible}>
      <Icon name={visible ? "show" : "hide"} size={14} />
      {visible ? "Visible to employers" : "Hidden from employers"}
    </span>
  );
}

/** What employers see, and the one button that changes it. */
export function VisibilityBlock({ visible, busy, onChange }: VisibilityProps) {
  return (
    <div className={styles.visibility} data-testid="visibility-block">
      <p className={styles.visibilityText}>
        {visible
          ? "Employers whose open vacancies you match see your profile, contacts, sign-in email and CV."
          : "Employers can't see your profile, contacts, email or CV. Your matches stay the same."}
      </p>
      <Button
        variant="secondary"
        size="sm"
        icon={<Icon name={visible ? "hide" : "show"} />}
        loading={busy}
        onClick={() => !busy && onChange(!visible)}
        data-testid="visibility-toggle"
      >
        {visible ? "Hide from employers" : "Show to employers"}
      </Button>
    </div>
  );
}

export function LinesSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <Stack gap={10}>
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} height={14} width={i === lines - 1 ? "60%" : "100%"} />)}
    </Stack>
  );
}
