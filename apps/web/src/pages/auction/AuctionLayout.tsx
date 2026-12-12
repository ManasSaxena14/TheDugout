import { type AuctionDetail, can, formatMoney, sportLabels, squadLabel } from '@thedugout/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Copy, Gavel, LockOpen, Play, Share2 } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Notice } from '../../components/ui/Notice';
import { Sheet } from '../../components/ui/Sheet';
import { PillTabs } from '../../components/ui/PillTabs';
import { Spinner } from '../../components/ui/Spinner';
import { StatusPill } from '../../components/ui/StatusPill';
import { useToast } from '../../components/ui/toast-context';
import { api, ApiError } from '../../lib/api';
import { cn } from '../../lib/cn';
import {
  type AuctionContext,
  auctionPath,
  storeAuction,
  useAuction,
  useHeldInAuction,
} from '../../lib/auctions';
import { keys } from '../../lib/query';
import { MoneyContext } from '../../lib/money';
import { useTitle } from '../../lib/useTitle';
import { useOrganization } from '../app/organization';
import { CompetitionLogo } from '../../components/ui/CompetitionLogo';
import { StartAuctionSheet } from '../../components/room/StartAuction';

// The host's controls before the bidding: start the auction, which locks the setup first if it
// is still a draft, or take a ready room back to draft to change it
function HostActions({ orgId, auction }: { orgId: string; auction: AuctionDetail }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { notify } = useToast();
  const onError = (error: unknown) => {
    notify(error instanceof ApiError ? error.message : 'Could not change the status');
    if (error instanceof ApiError && error.status === 409) {
      void queryClient.invalidateQueries({ queryKey: keys.auction(orgId, auction.id) });
    }
  };
  const setStatus = (status: 'draft' | 'ready', version: number) =>
    api<{ auction: AuctionDetail }>('POST', `${auctionPath(orgId, auction.id)}/status`, {
      status,
      expectedVersion: version,
    });

  const [choosing, setChoosing] = useState(false);
  const start = useMutation({
    mutationFn: async (bots: string[]) => {
      if (auction.status === 'draft') {
        const { auction: ready } = await setStatus('ready', auction.version);
        storeAuction(queryClient, orgId, ready);
      }
      return api('POST', `${auctionPath(orgId, auction.id)}/live/start`, { bots });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.auction(orgId, auction.id) });
      notify('The auction is live');
      await navigate('room');
    },
    onError,
  });
  const reopen = useMutation({
    mutationFn: () => setStatus('draft', auction.version),
    onSuccess: ({ auction: updated }) => {
      storeAuction(queryClient, orgId, updated);
      notify('Back in draft');
    },
    onError,
  });

  if (auction.status !== 'draft' && auction.status !== 'ready') return null;
  return (
    <>
      {auction.status === 'ready' && (
        <Button
          variant="secondary"
          loading={reopen.isPending}
          disabled={start.isPending}
          onClick={() => reopen.mutate()}
          icon={<LockOpen className="size-4" aria-hidden />}
        >
          Back to draft
        </Button>
      )}
      <Button
        loading={start.isPending}
        disabled={reopen.isPending}
        onClick={() => setChoosing(true)}
        icon={<Play className="size-4" aria-hidden />}
      >
        Start auction
      </Button>
      <StartAuctionSheet
        auction={auction}
        open={choosing}
        onOpenChange={setChoosing}
        busy={start.isPending}
        onStart={(bots) => start.mutate(bots)}
      />
    </>
  );
}

// The room's link, for anyone in it to pass on: whoever opens it picks a name and an open team
function ShareRoom({ auction }: { auction: AuctionDetail }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { notify } = useToast();
  const link = `${window.location.origin}/join/${auction.joinCode}`;
  const openTeams = auction.franchises.filter((team) => !team.owner).length;
  const canShare = typeof navigator.share === 'function';

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('Could not copy. Select the link and copy it instead.');
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => setOpen(true)}
        icon={<Share2 className="size-4" aria-hidden />}
      >
        Invite players
      </Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Invite players"
        description={
          auction.status === 'draft' || auction.status === 'ready'
            ? `Anyone with this link can join under their own name and take one of the ${openTeams} open ${openTeams === 1 ? 'team' : 'teams'}. No account needed.`
            : 'The bidding has started, so people joining now can watch the room.'
        }
      >
        <div className="flex flex-col gap-3">
          <input
            readOnly
            value={link}
            aria-label="Room link"
            onFocus={(event) => event.currentTarget.select()}
            className="h-13 w-full rounded-control bg-pit px-4 font-mono text-small text-chalk shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              onClick={() => void copy()}
              icon={
                copied ? (
                  <Check className="size-4" aria-hidden />
                ) : (
                  <Copy className="size-4" aria-hidden />
                )
              }
              className={canShare ? undefined : 'sm:col-span-2'}
            >
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            {canShare && (
              <Button
                variant="secondary"
                icon={<Share2 className="size-4" aria-hidden />}
                onClick={() =>
                  void navigator
                    .share({ title: auction.name, text: `Join ${auction.name}`, url: link })
                    .catch(() => undefined)
                }
              >
                Share
              </Button>
            )}
          </div>
        </div>
      </Sheet>
    </>
  );
}

export function AuctionLayout() {
  const { orgId = '', auctionId = '' } = useParams();
  const { pathname } = useLocation();
  const organization = useOrganization(orgId);
  const auction = useAuction(orgId, auctionId);
  useTitle(auction.data?.name ?? 'Auction');
  const held = useHeldInAuction(orgId, auctionId);

  if (auction.isPending || organization.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading auction…
      </p>
    );
  }
  if (auction.isError || organization.isError) {
    const missing = auction.error instanceof ApiError && auction.error.status === 404;
    return (
      <div className="flex max-w-lg flex-col gap-4">
        <Notice tone="danger">
          {missing ? 'This auction does not exist.' : 'Could not load this auction.'}
        </Notice>
        <Link to={`/orgs/${orgId}/auctions`} className="text-small text-paddle hover:underline">
          Back to auctions
        </Link>
      </div>
    );
  }

  const data = auction.data;
  const base = `/orgs/${orgId}/auctions/${auctionId}`;
  const here = pathname.replace(/\/$/, '');
  // A tournament with no auction behind it is only ever its fixtures, table and scoring
  const only = data.kind === 'tournament';
  if (only && here !== `${base}/tournament` && !here.startsWith(`${base}/tournament/`)) {
    return <Navigate to={`${base}/tournament`} replace />;
  }
  // A finished auction opens on its line-ups, not on the team list it started from
  if (
    data.status === 'completed' &&
    pathname.replace(/\/$/, '') === `/orgs/${orgId}/auctions/${auctionId}`
  ) {
    return <Navigate to="lineups" replace relative="path" />;
  }
  const canManage = can(organization.data.role, 'auctions:manage');
  const context: AuctionContext = { orgId, auction: data, canManage };
  const stats = only
    ? ([
        ['Sport', sportLabels[data.sport]],
        ['Teams', data.franchises.length],
      ] as const)
    : ([
        ['Purse', formatMoney(data.rules.purse, data.rules.currency)],
        ['Teams', data.franchises.length],
        ['Pool', data.pool.total],
        data.rules.overseasMax < data.rules.squadMax
          ? ['Overseas', `${data.rules.overseasMax} max`]
          : ['Squad', squadLabel(data.sport, data.rules.squadMin, data.rules.squadMax)],
      ] as const);

  return (
    <div>
      {!held && (
        <Link
          to={`/orgs/${orgId}/auctions`}
          className="inline-flex items-center gap-2 text-small font-semibold text-haze transition-colors hover:text-chalk"
        >
          <ArrowLeft className="size-4" aria-hidden /> {organization.data.name}
        </Link>
      )}

      <header className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <StatusPill status={data.status} kind={data.kind} />
            {!only && (
              <span className="tag text-ice">
                Squads {squadLabel(data.sport, data.rules.squadMin, data.rules.squadMax)}
              </span>
            )}
          </div>
          <div className="mt-4 flex items-center gap-4">
            <CompetitionLogo
              src={data.competitionLogoUrl}
              name={data.name}
              className="size-14 sm:size-18"
            />
            <h1 className="shout headline-sheen min-w-0 text-[clamp(2rem,6.5vw,4.25rem)] leading-[0.92] break-words">
              {data.name}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!only && <ShareRoom auction={data} />}
          {canManage && <HostActions orgId={orgId} auction={data} />}
          {data.status !== 'draft' && !only && (
            <Link
              to="room"
              className="sheen shout inline-flex h-11 items-center gap-2 rounded-control bg-ice px-5 text-small text-ice-ink shadow-[0_6px_0_var(--color-ice-deep)] transition-[transform,translate,scale,rotate,box-shadow] duration-150 ease-snap hover:brightness-110 active:translate-y-[5px] active:shadow-[0_1px_0_var(--color-ice-deep)]"
            >
              <Gavel className="size-4" aria-hidden />
              {data.status === 'live' ? 'Enter live room' : 'Open room'}
            </Link>
          )}
        </div>
      </header>

      <dl
        className={cn('stagger mt-8 grid grid-cols-2 gap-3', only ? 'max-w-xl' : 'md:grid-cols-4')}
      >
        {stats.map(([label, value]) => (
          <div key={label} className="glass spotlight relative rounded-card px-5 py-4">
            <dt className="tag text-haze">{label}</dt>
            <dd className="shout mt-2 text-h3 whitespace-nowrap text-paddle tabular sm:text-h2">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {!only && (
        <div className="mt-10">
          <PillTabs
            label="Auction"
            tabs={
              data.status === 'completed'
                ? [
                    { to: 'lineups', label: 'Line-ups' },
                    { to: 'rating', label: 'AI rating' },
                    { to: 'results', label: 'Overview' },
                    ...(data.tournament || canManage
                      ? [{ to: 'tournament', label: 'Tournament' }]
                      : []),
                  ]
                : [
                    { to: '', label: 'Teams', end: true },
                    { to: 'players', label: 'Players' },
                    { to: 'rules', label: 'Rules' },
                    ...(data.status === 'draft' ? [] : [{ to: 'results', label: 'Results' }]),
                    ...(data.tournament ? [{ to: 'tournament', label: 'Tournament' }] : []),
                  ]
            }
          />
        </div>
      )}

      <div key={pathname} className="mt-8 animate-[rise_320ms_var(--ease-snap)]">
        <MoneyContext value={data.rules.currency}>
          <Outlet context={context} />
        </MoneyContext>
      </div>
    </div>
  );
}
