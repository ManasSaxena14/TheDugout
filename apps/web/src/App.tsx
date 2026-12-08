import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { Entry, GuestOnly, RequireUser } from './components/layout/guards';
import { prefersReducedMotion } from './components/motion/motion';
import { Spinner } from './components/ui/Spinner';
import { CrashPage } from './pages/CrashPage';

const HomePage = lazy(async () => ({ default: (await import('./pages/app/HomePage')).HomePage }));

// Each screen is its own chunk, loaded when first visited
const page = <T extends Record<string, unknown>>(load: () => Promise<T>, name: keyof T) => ({
  lazy: async () => ({ Component: (await load())[name] as React.ComponentType }),
});

function RouteFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-haze">
      <Spinner label="Loading" />
    </div>
  );
}

const router = createBrowserRouter([
  {
    errorElement: <CrashPage />,
    HydrateFallback: RouteFallback,
    children: [
      {
        element: <GuestOnly />,
        HydrateFallback: RouteFallback,
        children: [
          { path: '/sign-in', ...page(() => import('./pages/auth/SignInPage'), 'SignInPage') },
          { path: '/sign-up', ...page(() => import('./pages/auth/SignUpPage'), 'SignUpPage') },
          {
            path: '/forgot-password',
            ...page(() => import('./pages/auth/ForgotPasswordPage'), 'ForgotPasswordPage'),
          },
        ],
      },
      {
        path: '/verify-email',
        ...page(() => import('./pages/auth/VerifyEmailPage'), 'VerifyEmailPage'),
      },
      {
        path: '/invitations',
        ...page(() => import('./pages/auth/InvitationPage'), 'InvitationPage'),
      },
      { path: '/join/:code', ...page(() => import('./pages/auth/JoinRoomPage'), 'JoinRoomPage') },
      {
        path: '/',
        element: <Entry />,
        HydrateFallback: RouteFallback,
        // Not a lazy route: the router would fetch the signed-in home before drawing anything,
        // even for a visitor who only ever sees the landing page
        children: [
          {
            index: true,
            element: (
              <Suspense fallback={<RouteFallback />}>
                <HomePage />
              </Suspense>
            ),
          },
        ],
      },
      {
        element: <RequireUser />,
        children: [
          {
            path: '/auctions/new',
            ...page(() => import('./pages/app/NewAuctionPage'), 'NewAuctionPage'),
          },
          { path: '/account', ...page(() => import('./pages/app/AccountPage'), 'AccountPage') },
          { path: '/status', ...page(() => import('./pages/app/StatusPage'), 'StatusPage') },
          {
            path: '/orgs/:orgId',
            ...page(() => import('./pages/app/OrganizationLayout'), 'OrganizationLayout'),
            children: [
              { index: true, ...page(() => import('./pages/app/MembersPage'), 'MembersPage') },
              {
                path: 'auctions',
                ...page(() => import('./pages/app/AuctionsPage'), 'AuctionsPage'),
              },
              {
                path: 'activity',
                ...page(() => import('./pages/app/ActivityPage'), 'ActivityPage'),
              },
              {
                path: 'settings',
                ...page(() => import('./pages/app/SettingsPage'), 'SettingsPage'),
              },
            ],
          },
          {
            path: '/orgs/:orgId/auctions/:auctionId/room',
            ...page(() => import('./pages/auction/RoomPage'), 'RoomPage'),
          },
          {
            path: '/orgs/:orgId/auctions/:auctionId',
            ...page(() => import('./pages/auction/AuctionLayout'), 'AuctionLayout'),
            children: [
              { index: true, ...page(() => import('./pages/auction/TeamsPage'), 'TeamsPage') },
              {
                path: 'players',
                ...page(() => import('./pages/auction/PlayersPage'), 'PlayersPage'),
              },
              { path: 'rules', ...page(() => import('./pages/auction/RulesPage'), 'RulesPage') },
              {
                path: 'teams/:franchiseId',
                ...page(() => import('./pages/auction/TeamSheetPage'), 'TeamSheetPage'),
              },
              {
                path: 'lineups',
                ...page(() => import('./pages/auction/LineupsPage'), 'LineupsPage'),
              },
              {
                path: 'tournament',
                ...page(() => import('./pages/auction/TournamentPage'), 'TournamentPage'),
              },
              {
                path: 'tournament/matches/:matchId',
                ...page(() => import('./pages/auction/MatchPage'), 'MatchPage'),
              },
              {
                path: 'rating',
                ...page(() => import('./pages/auction/ReportCardsPage'), 'ReportCardsPage'),
              },
              {
                path: 'results',
                ...page(() => import('./pages/auction/ResultsPage'), 'ResultsPage'),
              },
            ],
          },
        ],
      },
      {
        element: <RequireUser bare />,
        children: [
          {
            path: '/orgs/:orgId/auctions/:auctionId/projector',
            ...page(() => import('./pages/auction/ProjectorPage'), 'ProjectorPage'),
          },
        ],
      },
      { path: '*', ...page(() => import('./pages/NotFoundPage'), 'NotFoundPage') },
    ],
  },
]);

// Every navigation, from a link or from code, morphs the page in place of a hard cut where the
// browser supports view transitions; the header keeps its own name in CSS so it holds still.
// A tab in the background gets none: the browser aborts it there, and nobody would see it.
const navigate = router.navigate.bind(router);
router.navigate = ((
  to: Parameters<typeof navigate>[0],
  options?: Parameters<typeof navigate>[1],
) =>
  typeof to === 'number'
    ? navigate(to)
    : navigate(to, {
        ...options,
        viewTransition: options?.viewTransition ?? (!prefersReducedMotion() && !document.hidden),
      })) as typeof router.navigate;

export function App() {
  return <RouterProvider router={router} />;
}
