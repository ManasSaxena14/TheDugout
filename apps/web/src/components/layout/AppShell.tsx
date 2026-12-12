import type { CurrentUser } from '@thedugout/shared';
import { roleLabels } from '@thedugout/shared/roles';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Check,
  ChevronDown,
  LogOut,
  MailWarning,
  Plus,
  Trophy,
  UserRound,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Link,
  NavLink,
  Outlet,
  ScrollRestoration,
  useLocation,
  useBlocker,
  useNavigate,
  useParams,
} from 'react-router';
import { useHeldInAuction } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { auth, endGuestSession } from '../../lib/neon';
import { useOrganizations } from '../../lib/organizations';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '../ui/Menu';
import { useToast } from '../ui/toast-context';
import { RoleBadge } from '../ui/RoleBadge';
import { Wordmark } from '../ui/Wordmark';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

// A section link: quiet until it is the page you are on, then it sits in a lit pill with an
// accent dot, the way a broadcast menu marks the channel that is on air
const navItem = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-small font-semibold transition-[background-color,color,box-shadow] duration-150',
    'hover:text-chalk focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle data-[state=open]:bg-stand data-[state=open]:text-chalk',
    isActive
      ? 'bg-stand text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong),inset_0_1px_0_rgb(255_255_255/0.06)]'
      : 'text-mist hover:bg-stand/60',
  );

// A league's badge: its first letter on a tile tinted from its name, so each league is told
// apart at a glance in the switcher
const leagueHue = (name: string) =>
  [...name].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 360, 7);
function LeagueBadge({ name, className }: { name: string; className?: string }) {
  const hue = leagueHue(name);
  return (
    <span
      aria-hidden
      className={cn(
        'shout grid size-6 shrink-0 place-items-center rounded-[7px] text-[0.7rem] text-chalk shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]',
        className,
      )}
      style={{
        background: `linear-gradient(140deg, hsl(${hue} 70% 46%), hsl(${(hue + 40) % 360} 60% 28%))`,
      }}
    >
      {name.trim()[0]?.toUpperCase() ?? '?'}
    </span>
  );
}

// The header firms up once the page moves under it
function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  return scrolled;
}

// While held, the browser's Back button and any other way out of the auction do nothing, and
// closing the tab asks first
function useHoldInAuction(orgId: string, auctionId: string) {
  const held = useHeldInAuction(orgId, auctionId);
  const { notify } = useToast();
  const home = `/orgs/${orgId}/auctions/${auctionId}`;
  const blocker = useBlocker(
    ({ nextLocation }) =>
      held &&
      nextLocation.pathname !== '/sign-in' &&
      nextLocation.pathname !== home &&
      !nextLocation.pathname.startsWith(`${home}/`),
  );

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    blocker.reset();
    notify('The auction is still on. You can leave once it ends.');
  }, [blocker, notify]);

  useEffect(() => {
    if (!held) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [held]);

  return held;
}

export function AppShell({ user }: { user: CurrentUser }) {
  const { orgId, auctionId } = useParams();
  const navigate = useNavigate();
  const section = useLocation().pathname.split('/').slice(0, 3).join('/');
  const queryClient = useQueryClient();
  const organizations = useOrganizations();
  const current = organizations.data?.find((organization) => organization.id === orgId);
  const scrolled = useScrolled();
  const held = useHoldInAuction(orgId ?? '', auctionId ?? '');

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

      {/* House lights: a low crimson glow from one corner and champagne from the other, fixed
          behind every page so the black reads as a lit room rather than an empty screen */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-[70vh] bg-[radial-gradient(60%_80%_at_0%_0%,rgb(255_61_90/0.09),transparent_70%),radial-gradient(50%_70%_at_100%_0%,rgb(236_213_168/0.06),transparent_70%)] print:hidden"
      />

      <header
        data-scrolled={scrolled || undefined}
        className="group/header vt-header sticky top-0 z-30 print:hidden"
      >
        {/* The bar firms up under scrolled content; only its opacity changes */}
        <span
          aria-hidden
          className="absolute inset-0 bg-void/85 backdrop-blur-xl backdrop-saturate-150 transition-opacity duration-300 sm:opacity-60 sm:group-data-scrolled/header:opacity-100"
        />
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-px bg-[linear-gradient(90deg,transparent,var(--color-rail-strong)_18%,rgb(255_61_90/0.45)_50%,var(--color-rail-strong)_82%,transparent)]"
        />
        <div className="relative mx-auto flex h-16 max-w-page items-center gap-2 px-4 sm:gap-5 sm:px-8 lg:px-12">
          {held ? (
            <Wordmark className="text-body sm:text-lead" />
          ) : (
            <>
              <Link
                to="/"
                className="shrink-0 rounded-control text-body focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paddle sm:text-lead"
                aria-label="The Dugout home"
              >
                <Wordmark className="max-[400px]:[&>span:last-child]:hidden" />
              </Link>

              <span aria-hidden className="h-6 w-px shrink-0 bg-rail-strong max-sm:hidden" />

              <nav aria-label="Main" className="flex min-w-0 items-center gap-1">
                {/* On a phone the wordmark already leads home, so the room goes to the league menu */}
                <NavLink to="/" end className={(state) => cn(navItem(state), 'max-sm:hidden')}>
                  Auctions
                </NavLink>
                <Menu>
                  <MenuTrigger
                    className={cn(navItem({ isActive: Boolean(current) }), 'min-w-0 pl-2')}
                    aria-label={current ? `League: ${current.name}. Switch league` : 'Your leagues'}
                  >
                    {current ? (
                      <LeagueBadge name={current.name} />
                    ) : (
                      <Trophy aria-hidden className="ml-1 size-4 shrink-0 text-haze" />
                    )}
                    <span className="max-w-[9rem] truncate sm:max-w-[14rem]">
                      {current?.name ?? 'Leagues'}
                    </span>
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
                        <LeagueBadge name={organization.name} />
                        <span className="min-w-0 flex-1 truncate">{organization.name}</span>
                        {organization.id === orgId && (
                          <Check aria-label="Current" className="size-4 shrink-0 text-paddle" />
                        )}
                        <RoleBadge role={organization.role} className="h-6 px-2" />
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

              <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
                {!user.emailVerified && !user.guest && (
                  <Link
                    to={`/verify-email?email=${encodeURIComponent(user.email)}&optional=1`}
                    className="tag hidden h-9 items-center gap-1.5 rounded-full bg-ice/10 px-3 font-bold text-ice shadow-[inset_0_0_0_1px_rgb(236_213_168/0.35)] hover:bg-ice/20 lg:inline-flex"
                  >
                    <MailWarning aria-hidden className="size-3.5" /> Verify email
                  </Link>
                )}
                <Link
                  to="/auctions/new"
                  aria-label="Create auction"
                  className="sheen inline-flex h-10 items-center gap-2 rounded-full bg-[linear-gradient(180deg,var(--color-paddle-bright),var(--color-paddle))] px-3 text-small font-bold text-paddle-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_8px_24px_-8px_rgb(255_61_90/0.7)] transition-[transform,translate,scale,rotate,filter] duration-150 ease-snap hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle active:scale-[0.97] sm:px-4"
                >
                  <Plus aria-hidden className="size-4" strokeWidth={2.5} />
                  <span aria-hidden className="max-sm:hidden">
                    Create auction
                  </span>
                </Link>
                <span aria-hidden className="h-6 w-px bg-rail-strong max-sm:hidden" />
                <Menu>
                  <MenuTrigger
                    aria-label={`Account menu for ${user.displayName}`}
                    className="group/account flex h-11 items-center gap-2.5 rounded-full p-1 transition-[background-color,transform,translate,scale,rotate] duration-150 ease-snap hover:bg-stand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle active:scale-[0.97] data-[state=open]:bg-stand lg:pr-3"
                  >
                    <span className="grid size-9 place-items-center rounded-full bg-[conic-gradient(from_200deg,var(--color-paddle),var(--color-ice),var(--color-paddle))] p-[1.5px]">
                      <span className="grid size-full place-items-center rounded-full bg-tier text-caption font-bold text-chalk">
                        {initials(user.displayName)}
                      </span>
                    </span>
                    <span className="hidden min-w-0 flex-col items-start text-left leading-tight lg:flex">
                      <span className="max-w-[10rem] truncate text-small font-semibold text-chalk">
                        {user.displayName}
                      </span>
                      <span className="text-caption text-haze">
                        {user.guest ? 'Guest' : current ? roleLabels[current.role] : 'Account'}
                      </span>
                    </span>
                    <ChevronDown
                      aria-hidden
                      className="hidden size-4 text-haze transition-transform duration-200 ease-snap group-data-[state=open]/account:rotate-180 lg:block"
                    />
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
            </>
          )}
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
