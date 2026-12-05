import type { AuctionReport, FranchiseSummary, LiveLot, LiveResult } from '@leagueforge/shared';
import { Gavel } from 'lucide-react';
import { useMemo } from 'react';
import { cn } from '../../lib/cn';
import { useMoney } from '../../lib/money';
import { Crest } from '../ui/Crest';
import { PlayerPhoto } from '../ui/PlayerPhoto';

// A player this well rated going unsold is news in itself
const BIG_NAME = 80;
// How long each story takes to cross the bar, so the speed stays readable however many there are
const SECONDS_PER_STORY = 8;

const chip: Record<Story['tone'], string> = {
  flash: 'bg-flash/14 text-flash',
  ice: 'bg-ice/14 text-ice',
  mist: 'bg-stand text-mist',
};
const ring: Record<Story['tone'], string> = {
  flash: 'ring-flash/60',
  ice: 'ring-ice/60',
  mist: 'ring-rail-strong',
};

interface Story {
  key: string;
  label: string;
  tone: 'flash' | 'ice' | 'mist';
  title: string;
  detail: string;
  player?: { name: string; imageUrl: string | null };
  team?: FranchiseSummary;
}

// The room's news wire along the bottom of the screen, like a broadcast's ticker: who is under
// the hammer now, the latest results, the record buy, big names nobody wanted, who is spending
// and how the room stands. It runs on its own, stops while someone reads it, and sits still for
// anyone who prefers reduced motion.
export function NewsTicker({
  lot,
  report,
  recent,
  commentary,
  teams,
  remainingLots,
}: {
  lot: LiveLot | null;
  report: AuctionReport | undefined;
  recent: LiveResult[];
  // Lines of commentary on sales, by result
  commentary?: Record<number, string>;
  teams: FranchiseSummary[];
  remainingLots: number;
}) {
  const { format: money } = useMoney();
  const teamsById = useMemo(() => new Map(teams.map((team) => [team.id, team])), [teams]);

  const stories = useMemo(() => {
    const list: Story[] = [];
    if (lot) {
      const leader = lot.leaderId ? teamsById.get(lot.leaderId) : undefined;
      list.push({
        key: `now-${lot.playerId}`,
        label: 'On the block',
        tone: 'ice',
        title: lot.name,
        detail: leader
          ? `${money(lot.price)} · ${leader.name} lead`
          : `opens at ${money(lot.price)}`,
        player: { name: lot.name, imageUrl: lot.imageUrl },
      });
    }
    for (const result of recent.slice(0, 4)) {
      const buyer = result.franchiseId ? teamsById.get(result.franchiseId) : undefined;
      const call = commentary?.[result.seq];
      list.push(
        result.type === 'sold'
          ? {
              key: `result-${result.seq}`,
              label: 'Sold',
              tone: 'flash',
              title: result.name,
              detail: `${money(result.price ?? 0)} to ${buyer?.name ?? 'a team'}`,
              player: { name: result.name, imageUrl: result.imageUrl ?? null },
            }
          : {
              key: `result-${result.seq}`,
              label: 'Unsold',
              tone: 'mist',
              title: result.name,
              detail: 'no paddle went up',
              player: { name: result.name, imageUrl: result.imageUrl ?? null },
            },
      );
      if (call && result.type === 'sold') {
        list.push({
          key: `call-${result.seq}`,
          label: 'The call',
          tone: 'ice',
          title: buyer?.name ?? result.name,
          detail: call,
          team: buyer,
        });
      }
    }
    const [record, second] = report?.topBuys ?? [];
    if (record) {
      list.push({
        key: `record-${record.id}`,
        label: 'Record buy',
        tone: 'flash',
        title: record.name,
        detail: `${money(record.price ?? 0)} · ${teamsById.get(record.franchiseId)?.name ?? ''}`,
        player: record,
      });
    }
    if (second) {
      list.push({
        key: `second-${second.id}`,
        label: 'Second biggest',
        tone: 'mist',
        title: second.name,
        detail: `${money(second.price ?? 0)} · ${teamsById.get(second.franchiseId)?.name ?? ''}`,
        player: second,
      });
    }
    const bigUnsold = [...(report?.unsold ?? [])]
      .filter((player) => (player.rating ?? 0) >= BIG_NAME)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, 2);
    for (const player of bigUnsold) {
      list.push({
        key: `unsold-${player.id}`,
        label: 'Big name unsold',
        tone: 'ice',
        title: player.name,
        detail: `rated ${player.rating}, and nobody bid`,
        player,
      });
    }
    const inRoom = (report?.teams ?? []).filter((team) => teamsById.has(team.id));
    const spender = [...inRoom].sort((a, b) => b.spent - a.spent)[0];
    if (spender && spender.spent > 0) {
      list.push({
        key: `spender-${spender.id}`,
        label: 'Biggest spender',
        tone: 'mist',
        title: spender.name,
        detail: `${money(spender.spent)} on ${spender.squad.length} ${spender.squad.length === 1 ? 'player' : 'players'}`,
        team: teamsById.get(spender.id),
      });
    }
    const richest = [...inRoom].sort((a, b) => b.purseRemaining - a.purseRemaining)[0];
    if (richest && spender && richest.id !== spender.id) {
      list.push({
        key: `richest-${richest.id}`,
        label: 'Deepest pockets',
        tone: 'mist',
        title: richest.name,
        detail: `${money(richest.purseRemaining)} still to spend`,
        team: teamsById.get(richest.id),
      });
    }
    if (report) {
      list.push({
        key: 'totals',
        label: 'The room so far',
        tone: 'mist',
        title: `${report.totals.sold} sold · ${report.totals.unsold} unsold`,
        detail: `${money(report.totals.spent)} spent, ${remainingLots} to go`,
      });
    }
    return list;
  }, [lot, recent, commentary, report, teamsById, money, remainingLots]);

  if (stories.length === 0) return null;
  // Two copies side by side: the track slides one copy's width and starts again seamlessly
  const run = (copy: number) =>
    stories.map((story) => (
      <li
        key={`${copy}-${story.key}`}
        aria-hidden={copy === 1 || undefined}
        className={cn(
          'flex shrink-0 items-center gap-3 pr-8',
          copy === 1 && 'motion-reduce:hidden',
        )}
      >
        {story.player ? (
          <PlayerPhoto
            name={story.player.name}
            imageUrl={story.player.imageUrl}
            className={cn('size-9 rounded-full ring-2 sm:size-10', ring[story.tone])}
          />
        ) : story.team ? (
          <Crest franchise={story.team} className="size-9 shrink-0 sm:size-10" />
        ) : null}
        <span
          className={cn(
            'tag rounded-full px-2.5 py-1 font-bold whitespace-nowrap',
            chip[story.tone],
          )}
        >
          {story.label}
        </span>
        <span className="shout text-body whitespace-nowrap text-chalk sm:text-lead">
          {story.title}
        </span>
        <span className="text-body whitespace-nowrap text-mist">{story.detail}</span>
        <Gavel aria-hidden className="ml-5 size-4 shrink-0 -rotate-45 text-smoke" />
      </li>
    ));

  return (
    <section
      aria-label="Auction news"
      className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-stretch bg-pit/95 shadow-[0_-1px_0_var(--color-rail-strong),0_-24px_48px_-24px_rgb(0_0_0/0.9)] backdrop-blur-md sm:h-16"
    >
      {/* A hairline of the room's two lights along the top edge */}
      <span
        aria-hidden
        className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,var(--color-paddle),var(--color-ice)_45%,transparent)] opacity-70"
      />
      <span className="relative flex shrink-0 items-center gap-3 bg-ice pr-6 pl-4 text-ice-ink [clip-path:polygon(0_0,100%_0,calc(100%-14px)_100%,0_100%)] sm:pr-8 sm:pl-6">
        <span className="relative flex size-2.5">
          <span className="absolute inset-0 rounded-full bg-ice-ink/50 motion-safe:animate-ping" />
          <span className="relative size-2.5 rounded-full bg-ice-ink" />
        </span>
        <span className="flex flex-col leading-none">
          <span className="shout text-body sm:text-lead">Live</span>
          <span className="mt-0.5 text-caption font-semibold opacity-70 tabular max-sm:hidden">
            {remainingLots} to go
          </span>
        </span>
      </span>
      <div className="group relative min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_3%,black_96%,transparent)] motion-reduce:overflow-x-auto">
        <ul
          // A new story restarts the run, so the latest news is the first thing to cross
          key={stories[0]?.key}
          className="flex h-full w-max items-center pl-6 motion-safe:animate-[marquee_var(--ticker-duration)_linear_infinite] group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]"
          style={
            { '--ticker-duration': `${stories.length * SECONDS_PER_STORY}s` } as React.CSSProperties
          }
        >
          {run(0)}
          {run(1)}
        </ul>
      </div>
    </section>
  );
}
