import type { ReactNode } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router";
import type { Role } from "./api";
import { homeFor, profileHomeFor, profilePageFor, safeNext, useMe } from "./hooks";

/**
 * Renders children only for a signed-in account with `role` that has its profile; otherwise redirects
 * (signed out → sign-in, other role → its home, no profile → its onboarding, research R3). Loading renders nothing.
 * `allowNoProfile` lets an account without a profile in (the page shows its own prompt; used only by Career, 013 P0).
 */
export function RequireRole({ role, allowNoProfile = false, children }: { role: Role; allowNoProfile?: boolean; children: ReactNode }) {
  const { data: account, isPending } = useMe();
  const location = useLocation();
  if (isPending) return null;
  const next = encodeURIComponent(location.pathname + location.search + location.hash);
  if (!account) return <Navigate to={`/sign-in?next=${next}`} replace />;
  if (account.role !== role) return <Navigate to={homeFor(account.role)} replace />;
  if (!account.has_profile && !allowNoProfile) return <Navigate to={`${profileHomeFor(role)}?next=${next}`} replace />;
  return <>{children}</>;
}

/**
 * For the onboarding pages: renders only for a signed-in account of `role` WITHOUT a profile. With a profile → its
 * profile page; other role → its home; signed out → sign-in (back here afterwards).
 */
export function RequireOnboarding({ role, children }: { role: Role; children: ReactNode }) {
  const { data: account, isPending } = useMe();
  const location = useLocation();
  if (isPending) return null;
  if (!account) {
    const next = encodeURIComponent(location.pathname + location.search + location.hash);
    return <Navigate to={`/sign-in?next=${next}`} replace />;
  }
  if (account.role !== role) return <Navigate to={homeFor(account.role)} replace />;
  if (account.has_profile) return <Navigate to={profilePageFor(role)} replace />;
  return <>{children}</>;
}

/**
 * For the landing page (005 research R3): the page is always rendered, also while the session check is pending or has
 * failed; only a known account is redirected, to its role's home.
 */
export function RedirectIfSignedInKeepPage({ children }: { children: ReactNode }) {
  const { data: account } = useMe();
  if (account) return <Navigate to={homeFor(account.role)} replace />;
  return <>{children}</>;
}

/** For the public auth pages: a signed-in visitor goes straight to `next` (same-origin only) or their home. */
export function RedirectIfSignedIn({ children }: { children: ReactNode }) {
  const { data: account, isPending } = useMe();
  const [params] = useSearchParams();
  if (isPending) return null;
  if (account) return <Navigate to={safeNext(params.get("next")) ?? homeFor(account.role)} replace />;
  return <>{children}</>;
}
