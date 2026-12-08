import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { StudentLayout } from "@/app/layouts";
import { PageBody, Stack } from "@/components/layout";
import { StatusTag } from "@/components/domain";
import { Icon } from "@/components/icons";
import { Avatar, Button, Card, Container, DropdownMenu, EmptyState, ExternalLink, Modal, PageHeader, SegmentedControl, Skeleton } from "@/components/ui";
import { usePhone } from "@/features/candidates/views/CandidateView";
import { useRestoreFocus } from "@/lib/focus";
import {
  GROUPS, VACANCY_STATE_TEXT, WITHDRAWABLE, dayOf, fileSize, isUrl, studentStatus, whenOf,
  type Group, type StudentApplication,
} from "../model";
import styles from "./applications.module.css";

/*
 * S3 — /app/applications. Archetype: Tracker (list), reference /styleguide/templates/tracker.
 * PageHeader → SegmentedControl underline (Active · Interviews · Offers · Closed, with counts) → one Card padding=sm of rows:
 * logo · title link + "Company · Applied 27 Nov" + the next step (interview: date, time, link or place) + the vacancy's state ·
 * StatusTag · "⋯" (Open opportunity · View application · Withdraw application).
 * Presentational: rows, the chosen tab and the callbacks come from the page (the tab lives in `?group=`).
 */

export type ApplicationsViewState = "loading" | "ready" | "error";

export type ApplicationsViewProps = {
  state: ApplicationsViewState;
  rows: StudentApplication[];
  group: Group;
  onGroupChange: (group: Group) => void;
  /** where each opportunity opens */
  opportunityHref: (opportunityId: string) => string;
  browseHref: string;
  /** the student confirmed "Withdraw" in the dialog */
  onWithdraw: (row: StudentApplication) => void;
  withdrawing?: boolean;
  onRetry?: () => void;
  /** prototype: open a dialog on first render */
  initialDialog?: { kind: "withdraw" | "details"; id: string };
};

type Dialog = { kind: "withdraw" | "details"; id: string } | null;

export function ApplicationsView(p: ApplicationsViewProps) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Dialog>(p.initialDialog ?? null);
  const phone = usePhone();
  const size = phone ? "md" : "sm";
  const focus = useRestoreFocus();
  const current = GROUPS.find((g) => g.value === p.group) ?? GROUPS[0];
  const shown = p.rows.filter((a) => current.stages.includes(a.stage));
  const target = dialog ? p.rows.find((r) => r.id === dialog.id) : undefined;
  const open = (next: NonNullable<Dialog>) => {
    focus.remember();
    setDialog(next);
  };
  // a closed dialog gives focus back to its opener; a withdrawn row is gone, so focus goes to the next row (else the title)
  const close = (withdrawn?: StudentApplication) => {
    setDialog(null);
    if (!withdrawn) {
      focus.restore();
      return;
    }
    const i = shown.findIndex((r) => r.id === withdrawn.id);
    const next = shown[i + 1] ?? shown[i - 1];
    focus.restore({
      gone: true,
      fallback: () => (next ? document.querySelector<HTMLElement>(`[data-testid="application-row"][data-id="${next.id}"] a`) : null),
    });
  };

  return (
    <StudentLayout>
      <Container width="content">
        <PageHeader title="Applications" />
        <PageBody>
          {p.state === "loading" ? (
            <Stack gap={16} aria-busy="true" data-testid="applications-loading">
              <span className="sr-only">Loading applications</span>
              <Skeleton width={360} height={32} />
              <Card padding="sm">
                <div className={styles.rows}>
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className={styles.rowItem}>
                      <Skeleton width={32} height={32} />
                      <div className={styles.rowMain}><Skeleton width={`${[48, 62, 40, 55][i]}%`} height={16} /><Skeleton width={`${[34, 30, 38, 28][i]}%`} height={13} /></div>
                      <Skeleton width={72} height={22} />
                      <Skeleton width={32} height={32} />
                    </div>
                  ))}
                </div>
              </Card>
            </Stack>
          ) : p.state === "error" ? (
            <Card>
              <EmptyState
                tone="error"
                title="Couldn't load your applications"
                description="Check your connection and try again."
                actions={<Button variant="secondary" size="sm" icon={<Icon name="retry" />} onClick={p.onRetry}>Try again</Button>}
                data-testid="applications-error"
              />
            </Card>
          ) : p.rows.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Icon name="application" size={20} />}
                title="No applications yet"
                description="When you apply, you'll follow each step here."
                actions={<Button size="sm" icon={<Icon name="search" />} onClick={() => navigate(p.browseHref)}>Browse opportunities</Button>}
                data-testid="applications-empty"
              />
            </Card>
          ) : (
            <Stack gap={16}>
              <SegmentedControl
                aria-label="Status"
                variant="underline"
                value={p.group}
                onChange={(v) => p.onGroupChange(v as Group)}
                options={GROUPS.map((g) => ({ value: g.value, label: g.label, count: p.rows.filter((a) => g.stages.includes(a.stage)).length }))}
              />
              <Card padding="sm" data-testid="applications-list" data-group={p.group}>
                {shown.length === 0 ? (
                  <EmptyState className={styles.rowsEmpty} icon={<Icon name="application" size={20} />} title={current.empty.title} description={current.empty.description} data-testid="group-empty" />
                ) : (
                  <div className={styles.rows}>
                    {shown.map((a) => (
                      <Row key={a.id} a={a} href={p.opportunityHref(a.opportunity.id)} onDetails={() => open({ kind: "details", id: a.id })} onWithdraw={() => open({ kind: "withdraw", id: a.id })} />
                    ))}
                  </div>
                )}
              </Card>
            </Stack>
          )}
        </PageBody>
      </Container>

      {dialog?.kind === "withdraw" && target && (
        <Modal
          open
          onClose={() => close()}
          busy={p.withdrawing}
          title="Withdraw application?"
          description={`${target.opportunity.company} will no longer see your application for ${target.opportunity.title}. You can undo this for 10 seconds.`}
          footer={
            <>
              <Button variant="secondary" size={size} data-autofocus onClick={() => close()} disabled={p.withdrawing}>Keep it</Button>
              <Button
                variant="destructive"
                size={size}
                loading={p.withdrawing}
                data-testid="confirm-withdraw"
                onClick={() => { p.onWithdraw(target); close(target); }}
              >
                Withdraw
              </Button>
            </>
          }
          data-testid="withdraw-dialog"
        />
      )}
      {dialog?.kind === "details" && target && (
        <Modal
          open
          onClose={() => close()}
          title="Your application"
          description={`${target.opportunity.title} · ${target.opportunity.company}`}
          footer={<Button variant="secondary" size={size} onClick={() => close()}>Close</Button>}
          data-testid="application-dialog"
        >
          <Stack gap={20}>
            <div className={styles.detailBlock}>
              <span className={styles.rowMeta}>CV sent on {dayOf(target.appliedAt)}</span>
              <div className={styles.cvRow}>
                <Icon name="cv" size={20} />
                <div className={styles.cvMain}>
                  <span className={styles.cvName}>{target.cv.fileName}</span>
                  <span className={styles.cvMeta}>PDF · {fileSize(target.cv.sizeBytes)}</span>
                </div>
              </div>
            </div>
            <div className={styles.detailBlock}>
              <span className={styles.rowMeta}>Your note</span>
              {target.note ? <p className={styles.detailText} data-testid="sent-note">{target.note}</p> : <p className={styles.detailMuted} data-testid="sent-note">You didn't add a note.</p>}
            </div>
          </Stack>
        </Modal>
      )}
    </StudentLayout>
  );
}

/* ── One row ───────────────────────────────────────────── */

function Row({ a, href, onDetails, onWithdraw }: { a: StudentApplication; href: string; onDetails: () => void; onWithdraw: () => void }) {
  const o = a.opportunity;
  const inProgress = WITHDRAWABLE.includes(a.stage);
  const stateText = o.state !== "accepting" && inProgress ? VACANCY_STATE_TEXT[o.state] : undefined;
  const meta = a.stage === "withdrawn" && a.withdrawnAt ? `${o.company} · Applied ${dayOf(a.appliedAt)} · Withdrawn ${dayOf(a.withdrawnAt)}` : `${o.company} · Applied ${dayOf(a.appliedAt)}`;
  const iv = a.stage === "interview" ? a.interview : null;
  return (
    <div className={styles.rowItem} data-testid="application-row" data-status={a.stage} data-id={a.id}>
      <Avatar name={o.company} shape="square" />
      <div className={styles.rowMain}>
        <span className={styles.rowTitle}><Link to={href}>{o.title}</Link></span>
        <span className={styles.rowMeta}>{meta}</span>
        {iv && (
          <>
            <span className={styles.rowNext} data-testid="interview-line">
              <Icon name="interview" size={14} />
              <span>
                {whenOf(iv.at)} · {isUrl(iv.location) ? <ExternalLink href={iv.location}>{iv.location.replace(/^https?:\/\//i, "")}</ExternalLink> : iv.location}
              </span>
            </span>
            {iv.note && <p className={styles.rowNote}>{iv.note}</p>}
          </>
        )}
        {stateText && (
          <span className={styles.rowSub} data-testid="vacancy-state" data-state={o.state}>
            <Icon name="info" size={14} />
            {stateText}
          </span>
        )}
      </div>
      <StatusTag status={studentStatus(a.stage)} />
      <DropdownMenu
        trigger={(t) => <Button {...t} variant="ghost" size="sm" icon={<Icon name="more" />} aria-label={`Actions for ${o.title}`} />}
        items={[
          { id: "open", label: "Open opportunity", icon: "external", to: href },
          { id: "details", label: "View application", icon: "application", onSelect: onDetails },
          ...(inProgress ? ["separator" as const, { id: "withdraw", label: "Withdraw application", icon: "delete" as const, danger: true, onSelect: onWithdraw }] : []),
        ]}
      />
    </div>
  );
}
