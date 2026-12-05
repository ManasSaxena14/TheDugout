import { playerCount } from '../../lib/format';
import {
  type FranchiseSummary,
  type LiveSnapshot,
  type PlayerSummary,
  playerRoleLabels,
} from '@thedugout/shared';
import { Hourglass, PauseCircle, Trophy, WifiOff } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { useMoney } from '../../lib/money';
import { Crest } from '../ui/Crest';
import { PlayerPhoto } from '../ui/PlayerPhoto';
import { runBy } from '../../lib/run-by';
import { useFlip } from '../motion/useFlip';

// A section of the room's side columns: a number, a name and a hairline that runs to the edge,
// so the paddle, the trail and what comes next read as separate places at a glance
export function RailHeading({
  id,
  index,
  children,
  aside,
}: {
  id?: string;
  index?: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex min-h-6 items-center gap-2.5">
      {index && <span className="font-mono text-caption text-ice/70 tabular">{index}</span>}
      <h2 id={id} className="tag shrink-0 font-bold text-mist">
        {children}
      </h2>
      <span
        aria-hidden
        className="h-px min-w-6 flex-1 bg-gradient-to-r from-rail-strong to-transparent"
      />
      {aside}
    </div>
  );
}

export interface TrailBid {
  price: number;
  teamId: string;
  seq: number;
}

// Every bid on the lot under the hammer, newest first, so anyone arriving mid-war sees how it went
export function BidTrail({
  trail,
  teamsById,
  openingPrice,
}: {
  trail: TrailBid[];
  teamsById: Map<string, FranchiseSummary>;
  openingPrice: number | null;
}) {
  const { format: money } = useMoney();
  const list = useRef<HTMLOListElement>(null);
  useFlip(list, trail.at(-1)?.seq);
  return (
    <section aria-labelledby="bid-trail" className="flex flex-col gap-3">
      <RailHeading
        id="bid-trail"
        index="02"
        aside={
          trail.length > 0 && (
            <span className="tag text-haze tabular">
              {trail.length} {trail.length === 1 ? 'bid' : 'bids'}
            </span>
          )
        }
      >
        Bid trail
      </RailHeading>
      {trail.length === 0 ? (
        <p className="rounded-card bg-deck px-4 py-5 text-small text-haze shadow-[inset_0_0_0_1px_var(--color-rail)]">
          {openingPrice === null ? 'Bids show here once a player is up.' : 'No bids yet.'}
        </p>
      ) : (
        <ol ref={list} className="flex flex-col gap-1.5">
          {trail
            .slice(-6)
            .reverse()
            .map((bid, i) => {
              const team = teamsById.get(bid.teamId);
              return (
                <li
                  key={bid.seq}
                  data-flip={bid.seq}
                  className={cn(
                    'flex items-center gap-3 rounded-card px-3 py-2',
                    i === 0
                      ? 'bg-ice/10 shadow-[inset_0_0_0_1px_var(--color-ice)]'
                      : 'bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)]',
                  )}
                >
                  {team && <Crest franchise={team} className="size-8 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-small font-semibold text-chalk">
                      {team?.name ?? 'A team'}
                    </p>
                    {team && <p className="truncate text-small text-haze">{runBy(team)}</p>}
                  </div>
                  <span
                    className={cn(
                      'shout shrink-0 text-body tabular',
                      i === 0 ? 'text-ice' : 'text-mist',
                    )}
                  >
                    {money(bid.price)}
                  </span>
                </li>
              );
            })}
        </ol>
      )}
    </section>
  );
}

// The next few players, for owners planning their purse; hidden when the room keeps them secret
export function UpNext({
  players,
  onShowAll,
}: {
  players: PlayerSummary[];
  onShowAll: () => void;
}) {
  const { format: money } = useMoney();
  const list = useRef<HTMLOListElement>(null);
  useFlip(list, players.map((player) => player.id).join());
  if (players.length === 0) return null;
  return (
    <section aria-labelledby="up-next" className="flex flex-col gap-3">
      <RailHeading
        id="up-next"
        index="03"
        aside={
          <button
            type="button"
            onClick={onShowAll}
            className="tag -my-2 flex min-h-10 items-center rounded-control px-2 font-bold text-paddle transition-colors hover:text-paddle-bright focus-visible:outline-2 focus-visible:outline-paddle"
          >
            All players
          </button>
        }
      >
        Up next
      </RailHeading>
      <ol ref={list} className="flex flex-col gap-1.5">
        {players.map((player) => (
          <li
            key={player.id}
            data-flip={player.id}
            className="flex items-center gap-3 rounded-card bg-deck px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-rail)]"
          >
            <span className="w-7 shrink-0 text-small text-haze tabular">
              {String(player.lot).padStart(3, '0')}
            </span>
            <PlayerPhoto
              name={player.name}
              imageUrl={player.imageUrl}
              className="size-9 rounded-[28%]"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-small font-semibold text-chalk">{player.name}</p>
              <p className="truncate text-small text-haze">{playerRoleLabels[player.role]}</p>
            </div>
            <span className="shrink-0 text-small text-mist tabular">{money(player.basePrice)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// Seconds until a server-clock moment, redrawn a few times a second so it never jumps
function useSecondsUntil(at: number | null, serverNow: () => number): number | null {
  const [seconds, setSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (at === null) return;
    const update = () => setSeconds(Math.max(0, Math.ceil((at - serverNow()) / 1000)));
    const timer = setInterval(update, 200);
    const first = setTimeout(update, 0);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [at, serverNow]);
  return at === null ? null : seconds;
}

// The stage between two lots: what just happened, and when the next player comes up, or why the
// room is waiting
export function BetweenLots({
  snapshot,
  serverNow,
  canRun,
  teamsById,
  wrapUp,
}: {
  snapshot: LiveSnapshot;
  serverNow: () => number;
  canRun: boolean;
  teamsById: Map<string, FranchiseSummary>;
  // What to do once the auction is over: pick a side, see every line-up
  wrapUp?: ReactNode;
}) {
  const { format: money } = useMoney();
  const seconds = useSecondsUntil(snapshot.nextLotAt, serverNow);
  const last = snapshot.lastResult;
  const buyer = last?.franchiseId ? teamsById.get(last.franchiseId) : undefined;

  if (snapshot.phase === 'ended') {
    return (
      <div className="flex flex-col items-start gap-4 rounded-sheet bg-deck p-8 shadow-[inset_0_0_0_1px_var(--color-rail-strong)]">
        <span className="flex size-14 items-center justify-center rounded-full bg-flash text-flash-ink">
          <Trophy className="size-7" aria-hidden />
        </span>
        <h2 className="shout text-h2">That&apos;s a wrap</h2>
        <p className="text-body text-mist">The auction is complete. Squads are final.</p>
        {wrapUp}
      </div>
    );
  }

  const waiting =
    snapshot.pausedBy === 'host-away' || snapshot.pausedBy === 'team-away'
      ? {
          icon: WifiOff,
          text:
            snapshot.pausedBy === 'team-away'
              ? 'Waiting for a team to reconnect. Bidding carries on when they are back.'
              : 'Waiting for the auctioneer to reconnect. The next player comes up when they are back.',
        }
      : snapshot.held
        ? {
            icon: PauseCircle,
            text: canRun
              ? 'The room is held. Resume, or bring the next player up yourself.'
              : 'The auctioneer is holding the room for a moment.',
          }
        : snapshot.nextLotAt === null
          ? {
              icon: Hourglass,
              text: canRun
                ? last
                  ? 'Bring the next player up when the room is ready.'
                  : 'Bring the first player up to open the floor.'
                : 'Waiting for the auctioneer to bring the next player up.',
            }
          : null;

  return (
    <div className="relative flex flex-col gap-6 overflow-hidden rounded-sheet bg-deck p-6 shadow-[inset_0_0_0_1px_var(--color-rail-strong)] sm:p-8">
      {last ? (
        <div className="flex items-center gap-5">
          <PlayerPhoto
            name={last.name}
            imageUrl={last.imageUrl}
            className="size-20 rounded-card sm:size-24"
          />
          <div className="min-w-0">
            <p className={cn('tag', last.type === 'sold' ? 'text-flash' : 'text-haze')}>
              {last.type === 'sold' ? 'Sold' : 'Unsold'}
            </p>
            <h2 className="shout mt-1 text-[clamp(1.75rem,4vw,2.75rem)] leading-[0.95] text-balance">
              {last.name}
            </h2>
            {last.type === 'sold' && (
              <p className="mt-2 flex items-center gap-2 text-body text-mist">
                {buyer && <Crest franchise={buyer} className="size-6" />}
                <span className="tabular">{money(last.price ?? 0)}</span>
                <span>to {buyer?.name ?? 'a team'}</span>
              </p>
            )}
          </div>
        </div>
      ) : (
        <div>
          <p className="tag text-ice">Floor is open</p>
          <h2 className="shout mt-1 text-h2">{playerCount(snapshot.remainingLots)} in the pool</h2>
        </div>
      )}

      <div className="flex items-center gap-3 rounded-card bg-pit/70 px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-rail)]">
        {waiting ? (
          <>
            <waiting.icon className="size-5 shrink-0 text-haze" aria-hidden />
            <p className="text-body text-mist">{waiting.text}</p>
          </>
        ) : (
          <p className="flex items-baseline gap-2 text-body text-mist">
            {seconds === null || seconds <= 0 ? (
              'Next player coming up…'
            ) : (
              <>
                Next player in
                <span className="shout text-h3 text-ice tabular">{seconds}</span>
                {seconds === 1 ? 'second' : 'seconds'}
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
