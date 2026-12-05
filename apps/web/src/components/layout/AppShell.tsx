import type { CurrentUser } from '@leagueforge/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Activity, ChevronDown, LogOut, MailWarning, Plus, UserRound } from 'lucide-react';
import {
  Link,
  NavLink,
  Outlet,
  ScrollRestoration,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';
import { cn } from '../../lib/cn';
import { auth, endGuestSession } from '../../lib/neon';
import { useOrganizations } from '../../lib/organizations';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '../ui/Menu';
import { Paddle } from '../ui/Paddle';
import { Wordmark } from '../ui/Wordmark';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

// A section link: quiet until it is the page you are on, then marked with an accent rule
const navItem = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative inline-flex h-10 items-center gap-1.5 rounded-control px-3 text-small font-semibold transition-colors duration-150',
    'hover:bg-stand hover:text-chalk focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle data-[state=open]:bg-stand data-[state=open]:text-chalk',
    'after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:rounded-full after:bg-paddle after:opacity-0 after:transition-opacity',
    isActive ? 'text-chalk after:opacity-100' : 'text-mist',
  );

export function AppShell({ user }: { user: CurrentUser }) {
  const { orgId } = useParams();
  const navigate = useNavigate();
  const section = useLocation().pathname.split('/').slice(0, 3).join('/');
  const queryClient = useQueryClient();
  const organizations = useOrganizations();
  const current = organizations.data?.find((organization) => organization.id === orgId);

  const signOut = async () => {
    endGuestSession();
    if (!user.guest) await auth.signOut().catch(() => undefined);
    queryClient.clear();
    void navigate('/', { replace: true });
  };

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-paddle focus:px-4 focus:py-2 focus:font-bold focus:text-paddle-ink"
      >
        Skip to content
      </a>

      <header className="vt-header sticky top-0 z-30 bg-void/85 shadow-[0_1px_0_var(--color-rail)] backdrop-blur-md print:hidden">
        <div className="mx-auto flex h-16 max-w-page items-center gap-3 px-4 sm:gap-6 sm:px-8 lg:px-12">
          <Link
            to="/"
            className="rounded-control text-body focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paddle sm:text-lead"
            aria-label="LeagueForge home"
          >
            <Wordmark />
          </Link>

          <nav aria-label="Main" className="flex min-w-0 items-center gap-1">
            {/* On a phone the wordmark already leads home, so the room goes to the league menu */}
            <NavLink to="/" end className={(state) => cn(navItem(state), 'max-sm:hidden')}>
              Auctions
            </NavLink>
            <Menu>
              <MenuTrigger className={cn(navItem({ isActive: Boolean(current) }), 'min-w-0')}>
                <span className="truncate">{current?.name ?? 'Leagues'}</span>
                <ChevronDown
                  aria-hidden
                  className="size-4 shrink-0 text-haze transition-transform duration-200 ease-snap in-data-[state=open]:rotate-180"
                />
              </MenuTrigger>
              <MenuContent align="start">
                <MenuLabel>Your leagues</MenuLabel>
                {organizations.data?.map((organization) => (
                  <MenuItem
                    key={organization.id}
                    onSelect={() => void navigate(`/orgs/${organization.id}`)}
                  >
                    <span className="min-w-0 flex-1 truncate">{organization.name}</span>
                    <Paddle role={organization.role} className="h-6 px-2" />
                  </MenuItem>
                ))}
                {organizations.data?.length === 0 && (
                  <p className="px-3 py-2 text-small text-haze">None yet</p>
                )}
                <MenuSeparator />
                <MenuItem onSelect={() => void navigate('/?create=1')}>
                  <Plus aria-hidden className="size-4" /> New league
                </MenuItem>
              </MenuContent>
            </Menu>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <Link
              to="/auctions/new"
              aria-label="Create auction"
              className="inline-flex h-11 items-center gap-2 rounded-control bg-paddle px-3 text-small font-bold text-paddle-ink transition-[transform,translate,scale,rotate,background-color] duration-150 ease-snap hover:bg-paddle-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle active:scale-[0.97] sm:px-4"
            >
              <Plus aria-hidden className="size-4" />
              <span aria-hidden className="max-sm:hidden">
                Create auction
              </span>
            </Link>
            {!user.emailVerified && !user.guest && (
              <Link
                to={`/verify-email?email=${encodeURIComponent(user.email)}&optional=1`}
                className="tag hidden h-9 items-center gap-1.5 rounded-full bg-ice px-3 font-bold text-ice-ink sm:inline-flex"
              >
                <MailWarning aria-hidden className="size-3.5" /> Verify email
              </Link>
            )}
            <Menu>
              <MenuTrigger
                aria-label={`Account menu for ${user.displayName}`}
                className="flex size-11 items-center justify-center rounded-full bg-stand text-small font-bold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-[background-color,transform,translate,scale,rotate] duration-150 ease-snap hover:bg-rail focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle active:scale-95"
              >
                {initials(user.displayName)}
              </MenuTrigger>
              <MenuContent>
                <div className="px-3 py-2.5">
                  <p className="truncate font-bold text-chalk">{user.displayName}</p>
                  <p className="truncate text-small text-haze">
                    {user.guest ? 'Guest for today, nothing is emailed' : user.email}
                  </p>
                </div>
                <MenuSeparator />
                {user.guest && (
                  <MenuItem
                    onSelect={() => {
                      endGuestSession();
                      queryClient.clear();
                      void navigate('/sign-up');
                    }}
                  >
                    <UserRound aria-hidden className="size-4" /> Create an account
                  </MenuItem>
                )}
                <MenuItem onSelect={() => void navigate('/account')}>
                  <UserRound aria-hidden className="size-4" /> Account
                </MenuItem>
                <MenuItem onSelect={() => void navigate('/status')}>
                  <Activity aria-hidden className="size-4" /> System status
                </MenuItem>
                <MenuSeparator />
                <MenuItem onSelect={() => void signOut()}>
                  <LogOut aria-hidden className="size-4" /> Sign out
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
        </div>
      </header>

      <ScrollRestoration />
      <main id="main" className="mx-auto max-w-page px-5 pt-10 pb-24 sm:px-8 lg:px-12">
        {/* Keyed by section, so moving between leagues animates but switching a league's tabs does not */}
        <div key={section} className="animate-[rise_380ms_var(--ease-snap)]">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
