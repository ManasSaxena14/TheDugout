import { useMoney } from '../../lib/money';
import {
  type AuctionReport,
  playerRoleLabels,
  playerRoles,
  type ReportTeam,
} from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { Download, Plane, Printer, Share2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Crest } from '../../components/ui/Crest';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '../../components/ui/Menu';
import { Notice } from '../../components/ui/Notice';
import { PlayerPhoto } from '../../components/ui/PlayerPhoto';
import { type ShareCardChoice, ShareCardSheet } from '../../components/ui/ShareCard';
import { Spinner } from '../../components/ui/Spinner';
import { api, ApiError, download } from '../../lib/api';
import { auctionPath, useAuctionContext } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { auctionCard, squadCard } from '../../lib/share-cards';

const roleShort: Record<string, string> = {
  batter: 'BAT',
  wicket_keeper: 'WK',
  all_rounder: 'AR',
  bowler: 'BOWL',
};

// The organiser's view of how the auction went: money, squads and the biggest buys, live while
// the auction runs and final once it ends. It exports to a spreadsheet and prints to PDF.
export function ResultsPage() {
  const { format: money } = useMoney();
  const { orgId, auction } = useAuctionContext();
  const path = auctionPath(orgId, auction.id);
  const [exportError, setExportError] = useState<string | null>(null);
  const [sharing, setSharing] = useState<ShareCardChoice | null>(null);
  const report = useQuery({
    queryKey: ['report', orgId, auction.id],
    queryFn: async () => (await api<{ report: AuctionReport }>('GET', `${path}/report`)).report,
    // Results move while the auction is live
    refetchInterval: auction.status === 'live' ? 5000 : false,
  });

  if (report.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Adding up the results…
      </p>
    );
  }
  if (report.isError) {
    return <Notice tone="danger">Could not load the results. Refresh to try again.</Notice>;
  }

  const data = report.data;
  // Only teams that took part: a side nobody ran and that bought nobody is left out
  const teams = data.teams.filter(
    (team) => team.squad.length > 0 || auction.status !== 'completed',
  );
  const finished = auction.status === 'completed';
  const teamsById = new Map(teams.map((team) => [team.id, team]));
  const mostSpent = Math.max(1, ...teams.map((team) => team.spent + team.purseRemaining));
  const totals = [
    ['Sold', data.totals.sold],
    ['Unsold', data.totals.unsold],
    ['Total spent', money(data.totals.spent)],
    ['Bids placed', data.totals.bids],
  ] as const;
  const shown = finished
    ? totals
    : [
        ...totals.slice(0, 2),
        ['Still in the pool', data.totals.available] as const,
        ...totals.slice(2),
      ];

  async function exportCsv() {
    setExportError(null);
    try {
      await download(`${path}/report.csv`);
    } catch (error) {
      setExportError(error instanceof ApiError ? error.message : 'Could not download the file');
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-xl text-body text-mist">
          {auction.status === 'completed'
            ? 'How the auction went: where the money went and the players who cost the most.'
            : 'The story so far. This page keeps up with the room while the bidding runs.'}
        </p>
        <div className="flex gap-2 print:hidden">
          {data.totals.sold > 0 && (
            <Menu>
              <MenuTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Share2 className="size-4" aria-hidden />}
                >
                  Share
                </Button>
              </MenuTrigger>
              <MenuContent>
                <MenuItem
                  onSelect={() =>
                    setSharing({
                      spec: auctionCard(data, money),
                      message: `${data.auction.name}: ${data.totals.sold} players sold for ${money(data.totals.spent)}`,
                    })
                  }
                >
                  The auction
                </MenuItem>
                <MenuLabel>A squad</MenuLabel>
                {teams
                  .filter((team) => team.squad.length > 0)
                  .map((team) => (
                    <MenuItem
                      key={team.id}
                      onSelect={() =>
                        setSharing({
                          spec: squadCard(data, team, money),
                          message: `${team.name}'s squad from ${data.auction.name}`,
                        })
                      }
                    >
                      {team.name}
                    </MenuItem>
                  ))}
              </MenuContent>
            </Menu>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void exportCsv()}
            icon={<Download className="size-4" aria-hidden />}
          >
            Spreadsheet
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => window.print()}
            icon={<Printer className="size-4" aria-hidden />}
          >
            Print or PDF
          </Button>
        </div>
      </div>
      {exportError && <Notice tone="danger">{exportError}</Notice>}
      <ShareCardSheet card={sharing} onClose={() => setSharing(null)} />

      <dl className="stagger grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        {shown.map(([label, value]) => (
          <div
            key={label}
            className="rounded-card bg-deck px-5 py-4 shadow-[inset_0_0_0_1px_var(--color-rail)]"
          >
            <dt className="tag text-haze">{label}</dt>
            <dd className="shout mt-2 text-h3 whitespace-nowrap text-chalk tabular">{value}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="spend-heading" className="flex flex-col gap-4">
        <h2 id="spend-heading" className="shout text-h3">
          Purse used
        </h2>
        <ul className="flex flex-col gap-2">
          {[...teams]
            .sort((a, b) => b.spent - a.spent)
            .map((team) => (
              <SpendRow key={team.id} team={team} scale={mostSpent} />
            ))}
        </ul>
      </section>

      {data.topBuys.length > 0 && (
        <section aria-labelledby="top-heading" className="flex flex-col gap-4">
          <h2 id="top-heading" className="shout text-h3">
            Biggest buys
          </h2>
          <ol className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {data.topBuys.map((player, index) => {
              const team = teamsById.get(player.franchiseId);
              return (
                <li
                  key={player.id}
                  className="relative flex items-center gap-3 overflow-hidden rounded-card bg-deck p-3 shadow-[inset_0_0_0_1px_var(--color-rail)] break-inside-avoid"
                >
                  <span className="shout absolute -right-1 -bottom-4 text-[4.5rem] leading-none text-chalk/[0.04] tabular">
                    {index + 1}
                  </span>
                  <PlayerPhoto
                    name={player.name}
                    imageUrl={player.imageUrl}
                    accent={team?.primaryColor ?? null}
                    className="size-14 shrink-0 rounded-control"
                  />
                  <div className="relative min-w-0">
                    <p className="truncate font-semibold text-chalk">{player.name}</p>
                    <p className="shout text-body text-paddle tabular">
                      {money(player.price ?? 0)}
                    </p>
                    {team && <p className="truncate text-small text-haze">{team.name}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {!finished && (
        <section aria-labelledby="squads-heading" className="flex flex-col gap-4">
          <h2 id="squads-heading" className="shout text-h3">
            Squads
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {teams.map((team) => (
              <SquadCard key={team.id} team={team} />
            ))}
          </div>
        </section>
      )}

      {data.unsold.length > 0 && (
        <section aria-labelledby="unsold-heading" className="flex flex-col gap-3">
          <h2 id="unsold-heading" className="shout text-h3">
            Unsold <span className="text-haze tabular">{data.unsold.length}</span>
          </h2>
          <p className="text-body text-mist">
            {data.unsold.map((player) => player.name).join(', ')}
          </p>
        </section>
      )}
    </div>
  );
}

function SpendRow({ team, scale }: { team: ReportTeam; scale: number }) {
  const { format: money } = useMoney();
  const total = team.spent + team.purseRemaining;
  return (
    <li className="grid grid-cols-[2.5rem_minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 break-inside-avoid">
      <Crest franchise={team} className="size-9" />
      <span className="truncate text-small font-semibold text-chalk">{team.name}</span>
      <span
        className="relative h-3 overflow-hidden rounded-full bg-stand"
        style={{ width: `${(total / scale) * 100}%` }}
        role="img"
        aria-label={`${money(team.spent)} of ${money(total)} used`}
      >
        <span
          className="absolute inset-y-0 left-0 origin-left animate-[grow_700ms_var(--ease-snap)] rounded-full"
          style={{
            width: `${total ? (team.spent / total) * 100 : 0}%`,
            backgroundColor: team.primaryColor,
          }}
        />
      </span>
      <span className="text-small whitespace-nowrap text-mist tabular">
        <span className="font-semibold text-chalk">{money(team.spent)}</span>
        <span className="max-sm:hidden"> · {money(team.purseRemaining)} left</span>
      </span>
    </li>
  );
}

function SquadCard({ team }: { team: ReportTeam }) {
  const { format: money } = useMoney();
  return (
    <article
      className="flex flex-col gap-4 rounded-card bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] break-inside-avoid"
      style={{
        backgroundImage: `linear-gradient(135deg, ${team.primaryColor}1f, transparent 45%)`,
      }}
    >
      <header className="flex items-center gap-3">
        <Crest franchise={team} className="size-11" />
        <div className="min-w-0 flex-1">
          <h3 className="shout truncate text-body">{team.name}</h3>
          <p className="text-small text-haze tabular">
            {team.squad.length} players · {team.overseas} overseas · {money(team.purseRemaining)}{' '}
            left
          </p>
        </div>
      </header>
      <div className="flex flex-wrap gap-1.5">
        {playerRoles.map((role) => (
          <span
            key={role}
            title={playerRoleLabels[role]}
            className={cn(
              'tag rounded-full px-2.5 py-1',
              team.byRole[role] ? 'bg-stand text-mist' : 'bg-transparent text-smoke',
            )}
          >
            {roleShort[role]} {team.byRole[role]}
          </span>
        ))}
      </div>
      {team.squad.length === 0 ? (
        <p className="text-small text-haze">No players yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-[var(--color-rail)]">
          {team.squad.map((player) => (
            <li
              key={player.id}
              className="flex items-center justify-between gap-3 py-1.5 text-small"
            >
              <span className="min-w-0 truncate text-chalk">
                {player.name}
                {player.overseas && (
                  <Plane className="ml-1.5 inline size-3 text-ice" aria-label="Overseas" />
                )}
              </span>
              <span className="shrink-0 text-mist tabular">{money(player.price ?? 0)}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
