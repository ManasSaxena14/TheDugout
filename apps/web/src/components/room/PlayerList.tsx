import {
  type AuctionReport,
  type FranchiseSummary,
  type PlayerPage,
  type PlayerRole,
  type PlayerSummary,
  playerRoleLabels,
} from '@leagueforge/shared';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { auctionPath } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { useMoney } from '../../lib/money';
import { Crest } from '../ui/Crest';
import { PlayerPhoto } from '../ui/PlayerPhoto';
import { RatingBadge } from '../ui/RatingBadge';
import { Sheet } from '../ui/Sheet';
import { Spinner } from '../ui/Spinner';

type Filter = 'all' | 'to-come' | 'sold' | 'unsold';
const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Everyone' },
  { id: 'to-come', label: 'To come' },
  { id: 'sold', label: 'Sold' },
  { id: 'unsold', label: 'Unsold' },
];

// The whole pool, every page of it, in the order the auction calls it
async function wholePool(orgId: string, auctionId: string): Promise<PlayerSummary[]> {
  const all: PlayerSummary[] = [];
  let cursor: string | null = null;
  do {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const page: PlayerPage = await api<PlayerPage>(
      'GET',
      `${auctionPath(orgId, auctionId)}/players?limit=100${query}`,
    );
    all.push(...page.players);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

// Every player in the auction, set by set in running order, so a team can plan ahead: who is
// still to come, who went where and for how much, and who is waiting for a second chance
export function PlayerListSheet({
  orgId,
  auctionId,
  open,
  onOpenChange,
  version,
  onBlockId,
  report,
  teams,
  orderHidden,
}: {
  orgId: string;
  auctionId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Changes with every result, so the list refreshes as players are sold
  version: number;
  onBlockId: string | null;
  report: AuctionReport | undefined;
  teams: Map<string, FranchiseSummary>;
  orderHidden: boolean;
}) {
  const { format: money } = useMoney();
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const pool = useQuery({
    queryKey: ['player-list', orgId, auctionId, version],
    enabled: open,
    queryFn: () => wholePool(orgId, auctionId),
    placeholderData: (previous) => previous,
  });

  // Who bought whom, read from the report's squads
  const sales = useMemo(() => {
    const map = new Map<string, { teamId: string; price: number }>();
    for (const team of report?.teams ?? []) {
      for (const player of team.squad) {
        map.set(player.id, { teamId: team.id, price: player.price ?? 0 });
      }
    }
    return map;
  }, [report]);

  const players = pool.data ?? [];
  const toCome = players.filter((player) => player.status === 'available');
  const byRole = useMemo(() => {
    const counts = new Map<PlayerRole, number>();
    for (const player of toCome) counts.set(player.role, (counts.get(player.role) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [toCome]);

  const needle = search.trim().toLowerCase();
  const shown = players.filter(
    (player) =>
      (filter === 'all' ||
        (filter === 'to-come' && player.status === 'available') ||
        player.status === filter) &&
      (!needle || player.name.toLowerCase().includes(needle)),
  );
  // Consecutive players of one set make a group; the order inside is the running order
  const groups: { name: string; players: PlayerSummary[] }[] = [];
  for (const player of shown) {
    const name =
      orderHidden && player.status === 'available'
        ? 'Still to come'
        : (player.setName ?? 'Players');
    const last = groups.at(-1);
    if (last && last.name === name) last.players.push(player);
    else groups.push({ name, players: [player] });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Every player in the auction"
      description={
        orderHidden
          ? 'This room draws players at random, so the order of those still to come stays hidden.'
          : 'In the order they come up: the marquee sets first, then each kind of player in turn.'
      }
    >
      <div className="flex flex-col gap-5">
        {byRole.length > 0 && (
          <section aria-label="Still to come, by role" className="flex flex-wrap gap-2">
            <span className="tag self-center text-haze">To come</span>
            {byRole.map(([role, count]) => (
              <span
                key={role}
                className="rounded-full bg-stand px-3 py-1 text-small text-mist shadow-[inset_0_0_0_1px_var(--color-rail)]"
              >
                <span className="font-semibold text-chalk tabular">{count}</span>{' '}
                {playerRoleLabels[role]}
              </span>
            ))}
          </section>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-1">
            {filters.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={filter === option.id}
                onClick={() => setFilter(option.id)}
                className={cn(
                  'min-h-10 rounded-full px-3.5 text-small font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-paddle',
                  filter === option.id
                    ? 'bg-paddle text-paddle-ink'
                    : 'text-haze shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className="relative flex items-center">
            <span className="sr-only">Find a player</span>
            <Search className="pointer-events-none absolute left-3 size-4 text-haze" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Find a player"
              className="h-10 w-full rounded-control bg-stand pr-3 pl-9 text-body text-chalk shadow-[inset_0_0_0_1px_var(--color-rail)] placeholder:text-haze focus-visible:outline-2 focus-visible:outline-paddle sm:w-56"
            />
          </label>
        </div>

        {pool.isPending ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        ) : pool.isError ? (
          <p className="py-6 text-body text-ice">
            The list could not be loaded. Close and try again.
          </p>
        ) : groups.length === 0 ? (
          <p className="py-6 text-body text-haze">No players match.</p>
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map((group, index) => (
              <section key={`${group.name}-${index}`} aria-label={group.name}>
                <h3 className="tag sticky -top-6 z-10 flex items-baseline justify-between bg-deck py-2 text-haze sm:-top-8">
                  <span className={group.name.startsWith('Marquee') ? 'text-paddle' : undefined}>
                    {group.name}
                  </span>
                  <span className="tabular">{group.players.length}</span>
                </h3>
                <ol className="flex flex-col gap-1.5">
                  {group.players.map((player) => {
                    const sale = sales.get(player.id);
                    const buyer = sale ? teams.get(sale.teamId) : undefined;
                    const live = player.id === onBlockId;
                    return (
                      <li
                        key={player.id}
                        className={cn(
                          'flex items-center gap-3 rounded-card bg-stand/60 px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-rail)]',
                          live && 'shadow-[inset_0_0_0_1px_var(--color-ice)]',
                          player.status === 'unsold' && 'opacity-70',
                        )}
                      >
                        <span className="w-8 shrink-0 text-small text-haze tabular">
                          {orderHidden && player.status === 'available'
                            ? '—'
                            : String(player.lot).padStart(3, '0')}
                        </span>
                        <PlayerPhoto
                          name={player.name}
                          imageUrl={player.imageUrl}
                          className="size-9 shrink-0 rounded-[28%]"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-small font-semibold text-chalk">
                            {player.name}
                          </p>
                          <p className="truncate text-small text-haze">
                            {playerRoleLabels[player.role]} · {player.country}
                          </p>
                        </div>
                        <RatingBadge rating={player.rating} className="max-sm:hidden" />
                        <div className="flex w-28 shrink-0 items-center justify-end gap-2 text-right sm:w-36">
                          {live ? (
                            <span className="tag font-bold text-ice">On the block</span>
                          ) : player.status === 'sold' ? (
                            <>
                              {buyer && <Crest franchise={buyer} className="size-6 shrink-0" />}
                              <span className="text-small font-semibold text-paddle tabular">
                                {sale ? money(sale.price) : 'Sold'}
                              </span>
                            </>
                          ) : player.status === 'unsold' ? (
                            <span className="text-small text-haze">Unsold</span>
                          ) : (
                            <span className="text-small text-mist tabular">
                              {money(player.basePrice)}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}
