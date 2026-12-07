import {
  type AuctionDetail,
  type FranchiseSummary,
  type AuctionReport,
  type LiveSnapshot,
  type PlayerRole,
  playerRoleLabels,
  rolesBySport,
  managerSeats,
} from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { auctionPath } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { useMoney } from '../../lib/money';
import { Crest } from '../ui/Crest';
import { runBy } from '../../lib/run-by';
import { SquadAdvice } from './SquadAdvice';
import { PlayerPhoto } from '../ui/PlayerPhoto';

const short: Record<PlayerRole, string> = {
  batter: 'BAT',
  wicket_keeper: 'WK',
  all_rounder: 'AR',
  bowler: 'BOWL',
  goalkeeper: 'GK',
  defender: 'DEF',
  midfielder: 'MID',
  forward: 'FWD',
  coach: 'MGR',
  raider: 'RAID',
  kabaddi_defender: 'DEF',
  kabaddi_all_rounder: 'AR',
  point_guard: 'PG',
  shooting_guard: 'SG',
  small_forward: 'SF',
  power_forward: 'PF',
  center: 'C',
  powerhouse: 'PWR',
  high_flyer: 'FLY',
  technician: 'TEC',
  brawler: 'BRW',
};

// Every team taking part at a glance: who runs it, what it has left to spend and the squad it
// has built so far, by role. Purses come live from the room; squads are read again after each sale.
export function TeamsPanel({
  orgId,
  auction,
  teams,
  snapshot,
  biddable,
}: {
  orgId: string;
  auction: AuctionDetail;
  teams: FranchiseSummary[];
  snapshot: LiveSnapshot | null;
  biddable: Set<string>;
}) {
  const { format: money } = useMoney();
  const lastSale = snapshot?.lastResult?.seq ?? 0;
  const report = useQuery({
    queryKey: ['report', orgId, auction.id, lastSale],
    queryFn: async () =>
      (await api<{ report: AuctionReport }>('GET', `${auctionPath(orgId, auction.id)}/report`))
        .report,
    placeholderData: (previous) => previous,
  });
  const squads = new Map(report.data?.teams.map((team) => [team.id, team]) ?? []);
  const roles = rolesBySport[auction.sport];
  const leader = snapshot?.lot?.leaderId;
  // Cards start closed, your own included; opening yours brings up advice on the squad
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string, isOpen: boolean) =>
    setOpen((current) => {
      const next = new Set(current);
      if (isOpen) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <ol className="flex flex-col gap-2">
      {teams.map((team) => {
        const live = snapshot?.teams[team.id];
        const purse = live?.purse ?? team.purseRemaining;
        const squad = squads.get(team.id);
        // A football squad counts its manager in a place of its own
        const size = live ? live.squad + live.coaches : team.squadSize + team.coachCount;
        const leading = leader === team.id;
        const yours = biddable.has(team.id) && biddable.size === 1;
        return (
          <li
            key={team.id}
            className={cn(
              'overflow-hidden rounded-card bg-deck transition-[box-shadow,transform,translate,scale,rotate] duration-300 ease-snap',
              leading ? 'scale-[1.02]' : 'shadow-[inset_0_0_0_1px_var(--color-rail)]',
            )}
            style={
              leading
                ? {
                    boxShadow: `inset 0 0 0 2px ${team.primaryColor}, 0 10px 40px -12px ${team.primaryColor}`,
                  }
                : undefined
            }
          >
            <details
              className="group"
              onToggle={(event) => toggle(team.id, event.currentTarget.open)}
            >
              <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-paddle [&::-webkit-details-marker]:hidden">
                <Crest franchise={team} className="size-10 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-small font-semibold text-chalk">
                    <span className="truncate">{team.name}</span>
                    {yours && (
                      <span className="tag rounded-full bg-ice px-1.5 text-ice-ink">You</span>
                    )}
                  </p>
                  <p className="flex min-w-0 items-center gap-1.5 text-small text-haze">
                    <span className="truncate">{runBy(team)}</span>
                    <span aria-hidden>·</span>
                    {leading ? (
                      <span className="shrink-0 font-semibold text-ice">Leading</span>
                    ) : (
                      <span className="shrink-0 tabular">
                        {size}/{auction.rules.squadMax + managerSeats(auction.sport)}
                      </span>
                    )}
                  </p>
                </div>
                <span
                  key={purse}
                  className="shout inline-block shrink-0 text-body text-chalk tabular motion-safe:animate-[tick_360ms_var(--ease-snap)]"
                >
                  {money(purse)}
                </span>
                <ChevronDown
                  aria-hidden
                  className="size-4 shrink-0 text-haze transition-transform duration-200 group-open:rotate-180"
                />
              </summary>
              <div className="flex flex-col gap-3 border-t border-rail px-3 py-3">
                {yours && open.has(team.id) && (
                  <SquadAdvice
                    orgId={orgId}
                    auction={auction}
                    franchiseId={team.id}
                    purse={purse}
                    version={lastSale}
                  />
                )}
                <dl className="flex flex-wrap gap-1.5">
                  {roles.map((role) => (
                    <div
                      key={role}
                      title={playerRoleLabels[role]}
                      className={cn(
                        'flex items-center gap-1 rounded-full px-2 py-0.5 text-small tabular',
                        squad?.byRole[role] ? 'bg-stand text-chalk' : 'text-smoke',
                      )}
                    >
                      <dt className="font-bold">{short[role]}</dt>
                      <dd>{squad?.byRole[role] ?? 0}</dd>
                    </div>
                  ))}
                </dl>
                {squad && squad.squad.length > 0 ? (
                  roles.map((role) => {
                    const players = squad.squad.filter((player) => player.role === role);
                    if (players.length === 0) return null;
                    return (
                      <div key={role}>
                        <p className="text-small text-haze">{playerRoleLabels[role]}s</p>
                        <ul className="mt-1 flex flex-col">
                          {players.map((player) => (
                            <li
                              key={player.id}
                              className="flex items-center gap-2.5 py-1 text-small"
                            >
                              <PlayerPhoto
                                name={player.name}
                                imageUrl={player.imageUrl}
                                accent={team.primaryColor}
                                className="size-8 shrink-0"
                              />
                              <span className="min-w-0 flex-1 truncate text-chalk">
                                {player.name}
                              </span>
                              <span className="shrink-0 text-mist tabular">
                                {money(player.price ?? 0)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-small text-haze">No players bought yet.</p>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}
