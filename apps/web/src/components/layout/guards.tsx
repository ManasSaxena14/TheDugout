import type { CurrentUser } from '@thedugout/shared';
import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { onSessionEnded } from '../../lib/api';
import { useCurrentUser } from '../../lib/auth';
import { authConfigured, maybeSignedIn } from '../../lib/neon';
import { keys } from '../../lib/query';
import { safeNext } from '../../lib/redirect';
import { Spinner } from '../ui/Spinner';
import { NeonSetup } from './NeonSetup';

function FullPageLoader() {
  return (
    <div className="flex min-h-dvh items-center justify-center text-paddle">
      <Spinner label="Loading" />
    </div>
  );
}

// The signed-in frame (menus, organisation switcher) is its own download, so a visitor on the
// landing page never fetches it
const AppShell = lazy(async () => ({ default: (await import('./AppShell')).AppShell }));

function SignedIn({ user }: { user: CurrentUser }) {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <AppShell user={user} />
    </Suspense>
  );
}

const LandingPage = lazy(async () => ({
  default: (await import('../../pages/landing/LandingPage')).LandingPage,
}));

const ENTRY_WAIT_MS = 4000;

// The front door: the landing page for visitors, the app's home for anyone signed in
export function Entry() {
  const { data: user, isPending } = useCurrentUser();
  const [gaveUp, setGaveUp] = useState(false);
  // A returning visitor waits briefly for their session; if the server is asleep or down, the
  // landing page appears instead of a spinner that never ends
  useEffect(() => {
    const timer = window.setTimeout(() => setGaveUp(true), ENTRY_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, []);
  // A first-time visitor gets the landing page at once rather than a spinner
  if (isPending && maybeSignedIn() && !gaveUp) return <FullPageLoader />;
  if (user) return <SignedIn user={user} />;
  return (
    <Suspense fallback={<FullPageLoader />}>
      <LandingPage />
    </Suspense>
  );
}

// Signed-in pages that fill the screen on their own, such as the projector view
export function RequireUser({ bare = false }: { bare?: boolean } = {}) {
  const { data: user, isPending } = useCurrentUser();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // A session ended elsewhere (signed out on another device, expired) lands here
  useEffect(
    () =>
      onSessionEnded(() => {
        queryClient.setQueryData(keys.me, null);
        void navigate('/sign-in?expired=1', { replace: true });
      }),
    [navigate, queryClient],
  );

  if (!authConfigured) return <NeonSetup />;
  if (isPending) return <FullPageLoader />;
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/sign-in?next=${next}`} replace />;
  }
  return bare ? <Outlet /> : <SignedIn user={user} />;
}

export function GuestOnly() {
  const { data: user, isPending } = useCurrentUser();
  const location = useLocation();
  if (!authConfigured) return <NeonSetup />;
  if (isPending) return <FullPageLoader />;
  if (user)
    return <Navigate to={safeNext(new URLSearchParams(location.search).get('next'))} replace />;
  return <Outlet />;
}
