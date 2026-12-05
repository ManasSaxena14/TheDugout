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

  // A new player swings in on its own axis, as in the live room
  useLayoutEffect(() => {
    const element = card.current;
    if (!element || reduced.current) return;
    const tween = gsap.fromTo(
      element,
      { rotateY: -55, z: -180, opacity: 0, transformPerspective: 900 },
      { rotateY: 0, z: 0, opacity: 1, duration: 0.65, ease: 'expo.out' },
    );
    return () => {
      tween.kill();
    };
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

  const leader = current?.team;
  const currency = lot.league.currency;
  const tint = leader?.primaryColor ?? lot.league.featured?.accent ?? '#ecd5a8';

  return (
    <MoneyContext value={currency}>
      <div ref={root} className="[perspective:1100px]">
        <p className="sr-only">
          An example of a live lot: {lot.player.name} going under the hammer in {lot.league.name}.
        </p>
        <div
          ref={card}
          aria-hidden
          className="relative overflow-hidden rounded-sheet bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail-strong),0_50px_90px_-40px_var(--color-pit)] [transform-style:preserve-3d] sm:p-6"
          style={{
            backgroundImage: `radial-gradient(90% 110% at 100% 0%, ${tint}33, transparent 60%)`,
            transition: 'background-image 400ms',
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 rounded-full bg-paddle px-3 py-1 text-small font-bold text-paddle-ink">
              <span className="relative flex size-2">
                <span className="absolute inset-0 motion-safe:animate-ping rounded-full bg-paddle-ink/60" />
                <span className="relative size-2 rounded-full bg-paddle-ink" />
              </span>
              Live
            </span>
            <span className="flex min-w-0 items-center gap-2 text-small text-haze">
              <span className="truncate">{lot.league.name}</span>
              <span aria-hidden>·</span>
              <span className="shrink-0 tabular">Lot {String(index + 1).padStart(3, '0')}</span>
            </span>
          </div>

          {/* Tall enough for a long name, so the card keeps its size from player to player */}
          <div className="mt-5 flex min-h-36 items-center gap-4 sm:min-h-40 sm:gap-5">
            {/* A fresh image per lot: reusing one would hold the last face until the new one loads */}
            <PlayerPhoto
              key={`${index}-${lot.player.name}`}
              name={lot.player.name}
              imageUrl={lot.player.imageUrl}
              accent={tint}
              className="size-24 shrink-0 rounded-card sm:size-28"
            />
            <div className="min-w-0">
              <p
                className={cn(
                  'shout line-clamp-3 leading-[0.95] [overflow-wrap:anywhere] [text-wrap:balance]',
                  // Long names step down a size so they still fit beside the photo on a phone
                  lot.player.name.length > 14
                    ? 'text-[1.375rem] sm:text-[1.75rem]'
                    : 'text-h2 sm:text-[2rem]',
                )}
              >
                {lot.player.name}
              </p>
              <p className="mt-2 text-small text-mist">
                {playerRoleLabels[lot.player.role]}, {lot.player.country}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <RatingBadge rating={lot.player.rating} className="size-9 text-body" />
                <span className="text-small text-haze">
                  Base {formatMoney(lot.player.basePrice, currency)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 flex items-center gap-4 rounded-card bg-pit/70 p-4 shadow-[inset_0_0_0_1px_var(--color-rail)]">
            <svg viewBox="0 0 52 52" className="size-12 shrink-0 -rotate-90">
              <circle
                cx="26"
                cy="26"
                r={RADIUS}
                fill="none"
                stroke="var(--color-stand)"
                strokeWidth="5"
              />
              <circle
                ref={ring}
                cx="26"
                cy="26"
                r={RADIUS}
                fill="none"
                stroke={sold ? 'var(--color-ice)' : 'var(--color-paddle)'}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={CIRCUMFERENCE}
              />
            </svg>
            <div className="min-w-0 flex-1">
              <p className="text-small text-haze">
                {sold ? 'Sold for' : leader ? 'Highest bid' : 'Opening at'}
              </p>
              <RollingPrice
                value={price}
                className="shout mt-0.5 text-[clamp(1.75rem,4vw,2.5rem)] leading-none text-paddle tabular"
              />
            </div>
            <div className="flex h-12 items-center gap-2">
              {leader && (
                <>
                  <Crest
                    key={`${step}-${leader.code}`}
                    franchise={leader}
                    className="size-11 animate-[pop_300ms_var(--ease-spring)]"
                  />
                  <span className="shout hidden text-body sm:inline">{leader.code}</span>
                </>
              )}
            </div>
          </div>

          {/* Each bid as a paddle in a row, so the run of bidding reads at a glance */}
          <div className="mt-4 flex h-7 items-center gap-1.5">
            {lot.bids.slice(0, sold ? lot.bids.length : step).map((bid, i) => (
              <span
                key={i}
                className={cn(
                  'h-full flex-1 origin-bottom animate-[grow-up_260ms_var(--ease-spring)] rounded-[4px]',
                  i === step - 1 ? 'opacity-100' : 'opacity-45',
                )}
                style={{ backgroundColor: bid.team.primaryColor }}
              />
            ))}
          </div>

          {sold && leader && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-void/40">
              <div
                ref={stamp}
                className="flex items-center gap-3 rounded-card border-4 border-ice bg-void/85 px-6 py-3 text-ice shadow-[0_20px_60px_-20px_color-mix(in_oklab,var(--color-ice)_70%,transparent)]"
              >
                <span className="shout text-[clamp(2rem,5vw,3rem)] leading-none">Sold</span>
                <Crest franchise={leader} className="size-10" />
              </div>
            </div>
          )}
        </div>
      </div>
    </MoneyContext>
  );
}
