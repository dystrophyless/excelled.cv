import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { Icon } from "@/components/icons";
import { AppShell, Avatar, Button, NotificationCenter, ProfileMenu, type NavItem } from "@/components/ui";
import { useMe, useSignOut } from "@/features/auth/hooks";
import { useCompanyProfile, useStudentProfile } from "@/features/profiles/hooks";
import { VisibilityNotice } from "@/features/profiles/VisibilityNotice";
import { EMPLOYER_NOTIFICATIONS } from "@/mocks/data";
import styles from "./layouts.module.css";

/*
 * Role layouts — the shells every page sits in (design-system/ia.md § Navigation).
 * Pages never build their own header.
 */

// 004: Home and Saved stay hidden until their features are real (the templates keep them as references)
// 010: Matches comes first; 013: Career follows Opportunities; 012: Applications comes last
export const STUDENT_NAV: NavItem[] = [
  { to: "/app/matches", label: "Matches", icon: "match" },
  { to: "/app/opportunities", label: "Opportunities", icon: "vacancy" },
  { to: "/app/career", label: "Career", icon: "analytics" },
  { to: "/app/applications", label: "Applications", icon: "application" },
];

/** Details opened from Matches carry `?from=matches`: "Matches" stays the current section there (FR-011e). */
export function studentNavFor(pathname: string, search: string): NavItem[] {
  // 012 prototype: the Applications screen keeps "Applications" current (its real route is /app/applications)
  if (pathname.startsWith("/prototypes/012-applications/applications")) {
    return STUDENT_NAV.map((item) => (item.to === "/app/applications" ? { ...item, also: [pathname] } : item));
  }
  // 013 prototype: the same "Career" item, pointing at the prototype's own page
  if (pathname.startsWith("/prototypes/013-career-v2")) {
    return STUDENT_NAV.map((item) => (item.to === "/app/career" ? { ...item, to: "/prototypes/013-career-v2/career", also: [pathname] } : item));
  }
  // 013: a posting opened from a Career direction keeps "Career" current
  if (pathname.startsWith("/app/opportunities/") && new URLSearchParams(search).get("from") === "career") {
    return [
      STUDENT_NAV[0],
      { ...STUDENT_NAV[1], end: true },
      { ...STUDENT_NAV[2], also: [pathname] },
      ...STUDENT_NAV.slice(3),
    ];
  }
  if (!pathname.startsWith("/app/opportunities/") || new URLSearchParams(search).get("from") !== "matches") return STUDENT_NAV;
  return [
    { ...STUDENT_NAV[0], also: [pathname] },
    { ...STUDENT_NAV[1], end: true },
    ...STUDENT_NAV.slice(2),
  ];
}

export const EMPLOYER_NAV: NavItem[] = [
  { to: "/company", label: "Home", icon: "home", end: true },
  { to: "/company/vacancies", label: "Vacancies", icon: "vacancy" },
];

type Account = { name: string; email: string; setup?: { done: number; total: number; next?: string } };

/** Avatar button that opens affect ProfileMenu in a popover. */
export function AccountMenu({ account, items }: { account: Account; items: { id: string; label: string; icon: ReactNode; to?: string; onSelect?: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className={styles.account}>
      <button
        type="button"
        className={styles.avatarButton}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="account-menu"
      >
        <Avatar name={account.name} size="sm" decorative />
        <span className="sr-only">Account menu</span>
      </button>
      {open && (
        <div className={styles.popover}>
          <ProfileMenu
            name={account.name}
            email={account.email}
            setup={account.setup && { ...account.setup, onContinue: () => navigate("/app/profile/edit") }}
            items={items.map((i) => ({
              id: i.id,
              label: i.label,
              icon: i.icon,
              onSelect: () => {
                setOpen(false);
                if (i.to) navigate(i.to);
                i.onSelect?.();
              },
            }))}
          />
        </div>
      )}
    </div>
  );
}


// Mock account shown when nobody of the layout's role is signed in (styleguide templates / prototypes). Signed in: name = the
// profile name (["student-profile"] / ["company-profile"]), the sign-in email while it loads or if it fails
// (003-profiles ui-spec § Account menu). No setup progress until a real checklist exists.
const STUDENT: Account = { name: "Maya Akhmetova", email: "maya@sdu.edu.kz" };
const EMPLOYER: Account = { name: "Aruzhan Bekova", email: "aruzhan@kaspi.kz" };

/** The account menu's name and email: profile name → sign-in email (loading / failed) → the mock account (signed out). */
function menuAccount(me: { email: string } | null | undefined, profileName: string | undefined, mock: Account): Account {
  if (!me) return mock;
  return { name: profileName || me.email, email: me.email };
}

export function StudentLayout({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  // only a student with a profile has one to read (the layout also renders in the styleguide and prototypes)
  const profile = useStudentProfile({ enabled: me?.role === "student" && me.has_profile });
  const account = menuAccount(me, me?.role === "student" ? profile.data?.fullName : undefined, STUDENT);
  const signOut = useSignOut();
  const { pathname, search } = useLocation();
  const nav = studentNavFor(pathname, search);
  return (
    <AppShell
      home={nav[0].to}
      nav={nav}
      actions={
        <>
          {/* no demo bell for students: its items point to hidden pages (004) */}
          <AccountMenu
            account={account}
            items={[
              { id: "profile", label: "Profile", icon: <Icon name="profile" size={20} />, to: "/app/profile" },
              { id: "settings", label: "Settings", icon: <Icon name="settings" size={20} />, to: "/app/settings" },
              { id: "logout", label: "Log out", icon: <Icon name="logout" size={20} />, onSelect: () => signOut.mutate() },
            ]}
          />
        </>
      }
    >
      {children}
      {/* 011 S6: once, for a student who existed before the feature */}
      {me?.role === "student" && me.has_profile && <VisibilityNotice />}
    </AppShell>
  );
}

export function EmployerLayout({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const profile = useCompanyProfile({ enabled: me?.role === "employer" && me.has_profile });
  const account = menuAccount(me, me?.role === "employer" ? profile.data?.name : undefined, EMPLOYER);
  const signOut = useSignOut();
  return (
    <AppShell
      home="/company"
      nav={EMPLOYER_NAV}
      actions={
        <>
          <NotificationCenter items={EMPLOYER_NOTIFICATIONS} settingsTo="/company/settings" />
          <AccountMenu
            account={account}
            items={[
              { id: "company", label: "Company profile", icon: <Icon name="company" size={20} />, to: "/company/profile" },
              { id: "settings", label: "Settings", icon: <Icon name="settings" size={20} />, to: "/company/settings" },
              { id: "logout", label: "Log out", icon: <Icon name="logout" size={20} />, onSelect: () => signOut.mutate() },
            ]}
          />
        </>
      }
    >
      {children}
    </AppShell>
  );
}

export type PublicLayoutProps = {
  children: ReactNode;
  /** Where the logo, "Log in" and "Create account" go; the prototypes point them at their own screens */
  homeTo?: string;
  signInTo?: string;
  signUpTo?: string;
};

/** The landing header (005): no navigation, "Log in" and "Create account" always visible, also on mobile. */
export function PublicLayout({ children, homeTo = "/", signInTo = "/sign-in", signUpTo = "/sign-up" }: PublicLayoutProps) {
  const navigate = useNavigate();
  return (
    <AppShell
      home={homeTo}
      nav={[]}
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={() => navigate(signInTo)}>Log in</Button>
          <Button size="sm" onClick={() => navigate(signUpTo)}>Create account</Button>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
