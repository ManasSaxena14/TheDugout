import {
  type AuctionPreset,
  defaultAuctionRules,
  formatMoney,
  nextBid,
  playerRoleLabels,
  type PresetCrest,
  type ShowcasePlayer,
} from '@hammerxi/shared';
import gsap from 'gsap';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { MoneyContext } from '../../lib/money';
import { prefersReducedMotion } from '../motion/motion';
import { RollingPrice } from '../room/RollingPrice';
import { Crest } from '../ui/Crest';
import { PlayerPhoto } from '../ui/PlayerPhoto';
import { RatingBadge } from '../ui/RatingBadge';
import { Tilt } from '../motion/Tilt';
import { useFlip } from '../motion/useFlip';
import type { ReelEntry, Sale } from './showcase';

const RADIUS = 22;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const BID_GAP_MS = 760;
const HOLD_SOLD_MS = 1900;

interface Lot {
  player: ShowcasePlayer;
  league: AuctionPreset;
  // Who bids, in order, and at what price; the last one wins
  bids: { team: PresetCrest; price: number }[];
}

// Each player draws a short, plausible run of bids: better players draw more of them
function planLot(player: ShowcasePlayer, league: AuctionPreset): Lot {
  const teams = league.crests;
  // A catalogue cached from before leagues carried their own steps falls back to the defaults
  const increments = league.increments ?? defaultAuctionRules.increments;
  const count = 3 + Math.round((player.rating / 100) * 3 + Math.random() * 2);
  const bids: Lot['bids'] = [];
  let price = player.basePrice;
  let last: PresetCrest | undefined;
  for (let i = 0; i < count; i++) {
    const rivals = teams.filter((team) => team !== last);
    const team = rivals[Math.floor(Math.random() * rivals.length)]!;
    bids.push({ team, price });
    last = team;
    // Jump a few steps at a time so the price moves visibly
    for (let step = 0; step < 2 + Math.floor(Math.random() * 3); step++) {
      price = nextBid(price, increments);
    }
  }
  return { player, league, bids };
}

// A lot going under the hammer, played on a loop with the best players from every featured
// league, each bid for by teams of its own league in its own currency.
// It shows what the product does rather than decorating the page: the price rolls with each bid,
// the clock drains between them, and the hammer falls. It pauses off screen and stands still for
// anyone who prefers reduced motion.
export function LiveLotTeaser({
  reel,
  onLot,
  onSold,
}: {
  reel: ReelEntry[];
  // Told when a new lot opens and when the hammer falls, so a board beside it can follow along
  onLot?: (index: number) => void;
  onSold?: (index: number, sale: Sale) => void;
}) {
  return reel.length > 1 ? <Reel players={reel} onLot={onLot} onSold={onSold} /> : null;
}

function Reel({
  players,
  onLot,
  onSold,
}: {
  players: ReelEntry[];
  onLot?: (index: number) => void;
  onSold?: (index: number, sale: Sale) => void;
}) {
  const [index, setIndex] = useState(0);
  const [lot, setLot] = useState<Lot>(() => planLot(players[0]!.player, players[0]!.league));
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(true);
  const reduced = useRef(prefersReducedMotion());
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const stamp = useRef<HTMLDivElement>(null);

  const sold = step >= lot.bids.length;
  // The latest bid placed so far; none before the first
  const current = step > 0 ? lot.bids[step - 1] : undefined;
  const price = current?.price ?? lot.player.basePrice;

  // Every photo is fetched up front, so each lot's face is ready the moment its name appears
  useEffect(() => {
    for (const { player } of players) new Image().src = player.imageUrl.split('#')[0]!;
  }, [players]);

  useEffect(() => onLot?.(index), [index, onLot]);
  const winner = sold ? lot.bids.at(-1) : undefined;
  useEffect(() => {
    if (winner) onSold?.(index, { price: winner.price, team: winner.team });
  }, [winner, index, onSold]);

  // Only run while someone can see it
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting) && !document.hidden),
    );
    observer.observe(element);
    const onVisibility = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // The script: one bid per beat, then the hammer, then the next player
  useEffect(() => {
    if (!visible || reduced.current) return;
    const timer = setTimeout(
      () => {
        if (!sold) {
          setStep((value) => value + 1);
          return;
        }
        const next = (index + 1) % players.length;
        setIndex(next);
        setLot(planLot(players[next]!.player, players[next]!.league));
        setStep(0);
      },
      sold ? HOLD_SOLD_MS : step === 0 ? 1100 : BID_GAP_MS,
    );
    return () => clearTimeout(timer);
  }, [visible, sold, step, index, players]);

  // A new player arrives: the portrait settles in from a slight zoom, then the name and the
  // details rise after it. The card itself holds still, so the eye stays on who is up.
  useLayoutEffect(() => {
    const element = card.current;
    if (!element || reduced.current) return;
    const context = gsap.context(() => {
      const timeline = gsap.timeline({ defaults: { ease: 'expo.out' } });
      timeline
        .fromTo(
          '[data-portrait]',
          { scale: 1.14, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.8 },
        )
        .fromTo(
          '[data-enter]',
          { y: 22, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.55, stagger: 0.06 },
          0.08,
        );
    }, element);
    return () => context.revert();
  }, [lot]);

  // The clock refills on every bid and drains toward the next
  useLayoutEffect(() => {
    const element = ring.current;
    if (!element || reduced.current) return;
    const tween = gsap.fromTo(
      element,
      { strokeDashoffset: 0 },
      {
        strokeDashoffset: sold ? CIRCUMFERENCE : CIRCUMFERENCE * 0.55,
        duration: sold ? 0.3 : BID_GAP_MS / 1000,
        ease: 'none',
      },
    );
    return () => {
      tween.kill();
    };
  }, [step, sold, lot]);

  useLayoutEffect(() => {
    const element = stamp.current;
    if (!element || !sold || reduced.current) return;
    const tween = gsap.fromTo(
      element,
      { scale: 1.7, rotate: -16, opacity: 0 },
      { scale: 1, rotate: -7, opacity: 1, duration: 0.42, ease: 'back.out(2.4)' },
    );
    return () => {
      tween.kill();
    };
  }, [sold]);

  // Every raise also floats up off the card as a paddle with the bidder's crest, the way paddles
  // go up around a real room; each one removes itself once it has drifted away
  const [bursts, setBursts] = useState<
    { id: number; team: PresetCrest; price: number; x: number }[]
  >([]);
  useEffect(() => {
    const bid = step > 0 && !sold ? lot.bids[step - 1] : undefined;
    if (!bid || reduced.current) return;
    setBursts((list) => [
      ...list.slice(-3),
      { id: Date.now() + step, team: bid.team, price: bid.price, x: 52 + Math.random() * 34 },
    ]);
  }, [step, sold, lot]);

  const ladder = useRef<HTMLOListElement>(null);
  useFlip(ladder, `${index}-${step}`);

  const leader = current?.team;
  const currency = lot.league.currency;
  const tint = leader?.primaryColor ?? lot.league.featured?.accent ?? '#ecd5a8';
  const placed = lot.bids.slice(0, sold ? lot.bids.length : step);

  return (
    <MoneyContext value={currency}>
      <div ref={root} className="relative">
        <p className="sr-only">
          An example of a live lot: {lot.player.name} going under the hammer in {lot.league.name}.
        </p>

        {/* The stage: the lot number set huge behind the card, and a pool of light beneath it */}
        <span
          key={`no-${index}`}
          aria-hidden
          className="shout shout-wide pointer-events-none absolute -top-[0.42em] -right-[0.08em] text-[clamp(7rem,15vw,13rem)] leading-none text-transparent [-webkit-text-stroke:1.5px_rgb(244_236_224/0.13)] select-none motion-safe:animate-[fade-in_700ms_var(--ease-snap)]"
        >
          {String(index + 1).padStart(3, '0')}
        </span>
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-[8%] -bottom-12 h-24 rounded-[50%] bg-[radial-gradient(closest-side,rgb(236_213_168/0.16),transparent)] blur-md"
        />

        {bursts.map((burst) => (
          <span
            key={burst.id}
            aria-hidden
            onAnimationEnd={() => setBursts((list) => list.filter((item) => item.id !== burst.id))}
            className="pointer-events-none absolute top-[14%] z-20 flex items-center gap-2 rounded-full bg-chalk py-1 pr-3 pl-1 text-small font-bold text-void shadow-[0_14px_30px_-10px_rgb(0_0_0/0.8)] tabular animate-[float-up_1700ms_var(--ease-snap)_both]"
            style={{ left: `${burst.x}%` }}
          >
            <Crest franchise={burst.team} className="size-6" />
            {formatMoney(burst.price, currency)}
          </span>
        ))}

        <Tilt max={5}>
          <div
            ref={card}
            aria-hidden
            className="spotlight relative overflow-hidden rounded-sheet bg-deck/90 p-4 shadow-[inset_0_0_0_1px_var(--color-rail-strong),inset_0_1px_0_rgb(255_255_255/0.06),0_60px_120px_-50px_rgb(0_0_0/0.9)] backdrop-blur-xl sm:p-5"
            style={{
              backgroundImage: `radial-gradient(80% 90% at 100% 0%, ${tint}2e, transparent 62%)`,
              transition: 'background-image 500ms',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 rounded-full bg-paddle px-3 py-1 text-small font-bold text-paddle-ink">
                <span className="relative flex size-2">
                  <span className="absolute inset-0 rounded-full bg-paddle-ink/60 motion-safe:animate-ping" />
                  <span className="relative size-2 rounded-full bg-paddle-ink" />
                </span>
                Live
              </span>
              <span className="flex min-w-0 items-center gap-2 text-small text-haze">
                <span className="truncate">{lot.league.name}</span>
                <span aria-hidden className="size-1 rounded-full bg-smoke" />
                <span className="shrink-0 tabular">Lot {String(index + 1).padStart(3, '0')}</span>
              </span>
            </div>

            <div className="mt-4 grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] gap-4 sm:gap-5">
              {/* A fresh image per lot: reusing one would hold the last face until the new one loads */}
              <div className="relative aspect-[4/5] overflow-hidden rounded-card">
                <span data-portrait className="block size-full">
                  <PlayerPhoto
                    key={`${index}-${lot.player.name}`}
                    name={lot.player.name}
                    imageUrl={lot.player.imageUrl}
                    accent={tint}
                    className="size-full rounded-none text-h1"
                  />
                </span>
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-deck/90 to-transparent" />
                <RatingBadge
                  rating={lot.player.rating}
                  className="absolute bottom-2.5 left-2.5 size-9 text-body"
                />
              </div>

              <div className="flex min-w-0 flex-col">
                <p
                  data-enter
                  className={cn(
                    'shout leading-[0.92] [overflow-wrap:anywhere] [text-wrap:balance]',
                    lot.player.name.length > 14
                      ? 'text-[1.5rem] sm:text-[1.875rem]'
                      : 'text-[1.875rem] sm:text-[2.375rem]',
                  )}
                >
                  {lot.player.name}
                </p>
                <p data-enter className="mt-2 text-small text-mist">
                  {playerRoleLabels[lot.player.role]}, {lot.player.country}
                </p>
                <p data-enter className="mt-1 text-small text-haze tabular">
                  Base {formatMoney(lot.player.basePrice, currency)}
                </p>

                <div className="mt-auto pt-4">
                  <p className="text-small text-haze">
                    {sold ? 'Sold for' : leader ? 'Highest bid' : 'Opening at'}
                  </p>
                  <RollingPrice
                    value={price}
                    className={cn(
                      'shout mt-0.5 block text-[clamp(2rem,4.2vw,3.25rem)] leading-none tabular transition-colors duration-300',
                      sold ? 'text-flash' : 'text-ice',
                    )}
                  />
                  <div className="mt-3 flex h-12 items-center gap-3">
                    {/* The clock drains around whoever leads */}
                    <span className="relative grid size-12 shrink-0 place-items-center">
                      <svg viewBox="0 0 52 52" className="absolute inset-0 size-full -rotate-90">
                        <circle
                          cx="26"
                          cy="26"
                          r={RADIUS}
                          fill="none"
                          stroke="var(--color-stand)"
                          strokeWidth="3"
                        />
                        <circle
                          ref={ring}
                          cx="26"
                          cy="26"
                          r={RADIUS}
                          fill="none"
                          stroke={sold ? 'var(--color-flash)' : 'var(--color-paddle)'}
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeDasharray={CIRCUMFERENCE}
                        />
                      </svg>
                      {leader && (
                        <Crest
                          key={`${step}-${leader.code}`}
                          franchise={leader}
                          className="size-8 animate-[pop_300ms_var(--ease-spring)]"
                        />
                      )}
                    </span>
                    <span className="min-w-0 truncate text-small font-semibold text-chalk">
                      {leader ? leader.name : 'Waiting for a paddle'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* The run of bidding: newest on the left, older ones pushed along and fading */}
            <ol
              ref={ladder}
              className="mt-4 grid h-10 grid-cols-3 gap-1.5 max-sm:[&>li:nth-child(4)]:hidden sm:grid-cols-4"
            >
              {placed
                .slice(-4)
                .reverse()
                .map((bid, i) => (
                  <li
                    key={`${index}-${bid.price}`}
                    data-flip={`${index}-${bid.price}`}
                    className={cn(
                      'flex h-full min-w-0 items-center gap-2 rounded-control px-2 shadow-[inset_0_0_0_1px_var(--color-rail)]',
                      i === 0 ? 'bg-stand' : 'bg-pit/50',
                    )}
                    style={{ opacity: 1 - i * 0.2 }}
                  >
                    <Crest franchise={bid.team} className="size-6" />
                    <span
                      className={cn(
                        'truncate text-small font-semibold tabular',
                        i === 0 ? 'text-chalk' : 'text-haze',
                      )}
                    >
                      {formatMoney(bid.price, currency)}
                    </span>
                  </li>
                ))}
              {placed.length === 0 && (
                <li className="col-span-full self-center text-small text-haze">
                  The room is quiet. First paddle wins the floor.
                </li>
              )}
            </ol>

            {sold && leader && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-void/45">
                <div
                  ref={stamp}
                  className="flex items-center gap-3 rounded-card border-4 border-flash bg-void/85 px-6 py-3 text-flash shadow-[0_20px_60px_-20px_color-mix(in_oklab,var(--color-flash)_70%,transparent)]"
                >
                  <span className="shout text-[clamp(2rem,5vw,3rem)] leading-none">Sold</span>
                  <Crest franchise={leader} className="size-10" />
                </div>
              </div>
            )}
          </div>
        </Tilt>
      </div>
    </MoneyContext>
  );
}
