import { type FranchiseSummary, type LiveResult, liveTiming } from '@thedugout/shared';
import gsap from 'gsap';
import { Crown, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { SaleRecord } from '../../lib/auction-record';
import { useMoney } from '../../lib/money';
import { STRIKE } from '../../lib/room-sound';
import { prefersReducedMotion } from '../motion/motion';
import { Crest } from '../ui/Crest';
import { PlayerPhoto } from '../ui/PlayerPhoto';

// The server holds the next player back for liveTiming.saleMs, so the moment plays out in full and
// fades before anyone can bid again. The margin covers the result reaching this screen a little late.
const EXIT_S = 0.35;
const HOLD_MS = liveTiming.saleMs - EXIT_S * 1000 - 250;

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  angle: number;
  size: number;
  color: string;
  tilt: number;
}

// Confetti in the buyer's colours, thrown up from where the gavel lands: flat pieces with
// gravity, drag and a flip that fakes their tumbling. One canvas, gone in about two seconds.
function burst(
  canvas: HTMLCanvasElement,
  colors: string[],
  delayMs: number,
  origin: { x: number; y: number },
  count = 140,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const { innerWidth: width, innerHeight: height } = window;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);

  const pieces: Piece[] = Array.from({ length: count }, (_, i) => {
    const angle = -90 + (Math.random() - 0.5) * 140;
    const speed = 7 + Math.random() * 12;
    return {
      x: origin.x + (Math.random() - 0.5) * 80,
      y: origin.y,
      vx: Math.cos((angle * Math.PI) / 180) * speed,
      vy: Math.sin((angle * Math.PI) / 180) * speed,
      spin: (Math.random() - 0.5) * 0.4,
      angle: Math.random() * Math.PI,
      size: 6 + Math.random() * 7,
      color: colors[i % colors.length]!,
      tilt: Math.random() * Math.PI,
    };
  });

  let frame = 0;
  let started = 0;
  const draw = (time: number) => {
    started ||= time;
    const elapsed = time - started;
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, elapsed - 1200) / 500);
    for (const piece of pieces) {
      piece.vx *= 0.982;
      piece.vy = piece.vy * 0.982 + 0.34;
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.angle += piece.spin;
      piece.tilt += 0.2;
      ctx.save();
      ctx.translate(piece.x, piece.y);
      ctx.rotate(piece.angle);
      ctx.scale(1, Math.cos(piece.tilt));
      ctx.fillStyle = piece.color;
      ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
      ctx.restore();
    }
    if (elapsed < 1800) frame = requestAnimationFrame(draw);
    else ctx.clearRect(0, 0, width, height);
  };
  const wait = setTimeout(() => (frame = requestAnimationFrame(draw)), delayMs);
  return () => {
    clearTimeout(wait);
    cancelAnimationFrame(frame);
  };
}

// An auctioneer's gavel seen from the side: the handle runs right to the hand it pivots in, the
// head stands upright at the left end, so swinging it down brings the head's face onto the block
function Gavel({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 70" aria-hidden className={className}>
      <rect x="40" y="22" width="78" height="9" rx="4.5" fill="#6b4a2b" />
      <rect x="40" y="22" width="78" height="3.5" rx="1.75" fill="#8a6440" />
      <rect x="14" y="6" width="32" height="40" rx="7" fill="#7a5532" />
      <rect x="14" y="6" width="11" height="40" rx="5" fill="#9c7148" />
      <rect x="12" y="4" width="36" height="7" rx="3" fill="var(--color-ice)" />
      <rect x="12" y="41" width="36" height="7" rx="3" fill="var(--color-ice)" />
    </svg>
  );
}

// The sound block the gavel comes down on
function Block({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 120 34" aria-hidden className={className}>
      <ellipse cx="60" cy="27" rx="56" ry="7" fill="rgb(0 0 0 / 0.55)" />
      <rect x="10" y="10" width="100" height="16" rx="8" fill="#5a3b20" />
      <rect x="10" y="6" width="100" height="12" rx="6" fill="#8a6440" />
      <rect x="22" y="7.5" width="76" height="3" rx="1.5" fill="#b08458" opacity="0.7" />
    </svg>
  );
}

// Short streaks of light flung from the point of impact
function Sparks() {
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden className="size-full overflow-visible">
      {Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI + (i / 9) * Math.PI;
        return (
          <line
            key={i}
            x1={Math.cos(a) * 14}
            y1={Math.sin(a) * 14}
            x2={Math.cos(a) * (i % 2 ? 30 : 40)}
            y2={Math.sin(a) * (i % 2 ? 30 : 40)}
            stroke="var(--color-ice)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

// Light thrown out from where the gavel lands: thin wedges round a centre, in the buyer's colour
function Rays({ color }: { color: string }) {
  const wedges = Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * Math.PI * 2;
    const b = a + Math.PI / 40;
    return `M0 0L${Math.cos(a) * 100} ${Math.sin(a) * 100}L${Math.cos(b) * 100} ${Math.sin(b) * 100}Z`;
  });
  return (
    <svg viewBox="-100 -100 200 200" aria-hidden className="size-full">
      <defs>
        <radialGradient id="ray-fade">
          <stop offset="0.15" stopColor={color} stopOpacity="0.75" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d={wedges.join('')} fill="url(#ray-fade)" />
    </svg>
  );
}

// A photo torn down the middle, each half its own layer so the two can drift apart
const tear = {
  left: 'polygon(0 0, 53% 0, 47% 18%, 55% 37%, 46% 58%, 54% 79%, 48% 100%, 0 100%)',
  right: 'polygon(53% 0, 100% 0, 100% 100%, 48% 100%, 54% 79%, 46% 58%, 55% 37%, 47% 18%)',
};

// Each letter of the stamp is its own element, so the word can land one letter at a time
function Letters({ word }: { word: string }) {
  return (
    <>
      <span className="sr-only">{word}</span>
      {word.split('').map((letter, i) => (
        <span key={i} data-letter aria-hidden className="inline-block">
          {letter}
        </span>
      ))}
    </>
  );
}

export interface BuyerStanding {
  squad: number;
  squadMax: number;
  purse: number;
}

// The hammer moment. A sale: the gavel comes down, a shockwave in the buyer's colours, player
// and crest slide together under a SOLD stamp and the price counts up to what was paid. Unsold:
// no gavel, no colour; the photo dims, a line strikes through it and the stamp drops quietly.
export function HammerOverlay({
  result,
  team,
  standing,
  returns,
  record,
  onDone,
}: {
  result: LiveResult;
  team: FranchiseSummary | null;
  standing?: BuyerStanding | undefined;
  // Unsold players come back for another round in this room
  returns?: boolean;
  // Set when this sale is the highest price of the auction so far
  record?: SaleRecord | null;
  onDone: () => void;
}) {
  const { format: money } = useMoney();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const price = useRef<HTMLSpanElement>(null);
  const done = useRef(onDone);
  useLayoutEffect(() => {
    done.current = onDone;
  });
  const sold = result.type === 'sold' && team;
  const accent = sold ? team.primaryColor : '#625b63';
  const paid = result.price ?? 0;
  const best = sold && record ? record : null;
  // Fades out rather than vanishing, once, whether the time ran out or someone dismissed it
  const leaving = useRef(false);
  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    const element = root.current;
    if (!element) return done.current();
    gsap.to(element, {
      opacity: 0,
      scale: prefersReducedMotion() ? 1 : 1.015,
      duration: EXIT_S,
      ease: 'power2.in',
      onComplete: () => done.current(),
    });
  }, []);

  useEffect(() => {
    const timer = setTimeout(leave, HOLD_MS);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') leave();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [leave]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    if (prefersReducedMotion()) {
      gsap.fromTo(element, { opacity: 0 }, { opacity: 1, duration: 0.2 });
      return;
    }
    const q = gsap.utils.selector(element);
    // Every effect of the blow starts where the gavel's face meets the block
    const contact = element.querySelector('[data-contact]')?.getBoundingClientRect();
    const impact = contact
      ? { x: contact.left + contact.width / 2, y: contact.top + contact.height / 2 }
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.42 };
    element.style.setProperty('--ix', `${impact.x}px`);
    element.style.setProperty('--iy', `${impact.y}px`);
    const timeline = gsap.timeline({ defaults: { ease: 'expo.out' } });
    timeline.fromTo(element, { opacity: 0 }, { opacity: 1, duration: 0.14 }, 0);

    if (sold) {
      const stop = canvas.current
        ? burst(
            canvas.current,
            best
              ? [team.primaryColor, team.secondaryColor, '#ecd5a8', '#f6e7c4', '#ffffff']
              : [team.primaryColor, team.secondaryColor, '#4fe0a6', '#ffffff'],
            STRIKE * 1000,
            impact,
            best ? 240 : 140,
          )
        : () => undefined;
      // The price runs up from three-quarters of the way, so the final figure lands with the stamp
      const shown = { value: paid * 0.75 };
      timeline
        .fromTo(
          q('[data-gavel]'),
          { rotate: 48, opacity: 0 },
          { rotate: 0, opacity: 1, duration: STRIKE, ease: 'power4.in' },
          0,
        )
        .to(q('[data-gavel]'), { rotate: 14, duration: 0.3, ease: 'back.out(3)' }, STRIKE)
        .to(q('[data-gavel]'), { opacity: 0, y: -20, duration: 0.25, ease: 'power2.in' }, 0.75)
        .fromTo(q('[data-block]'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.18 }, 0)
        .fromTo(
          q('[data-block]'),
          { scaleY: 1 },
          { keyframes: { scaleY: [1, 0.82, 1.04, 1] }, duration: 0.24, ease: 'none' },
          STRIKE,
        )
        .to(q('[data-block]'), { opacity: 0, y: 10, duration: 0.25, ease: 'power2.in' }, 0.8)
        .fromTo(
          q('[data-sparks]'),
          { scale: 0.4, opacity: 1 },
          { scale: 1.5, opacity: 0, duration: 0.45, ease: 'power3.out' },
          STRIKE,
        )
        .fromTo(
          q('[data-wave]'),
          { scale: 0.1, opacity: 0.9 },
          { scale: 1, opacity: 0, duration: 0.8, stagger: 0.12 },
          STRIKE,
        )
        .fromTo(
          q('[data-stage]'),
          { y: 0 },
          { keyframes: { y: [0, 10, -6, 3, 0] }, duration: 0.32, ease: 'none' },
          STRIKE,
        )
        .fromTo(
          q('[data-from-left]'),
          { x: -140, opacity: 0, rotate: -6 },
          { x: 0, opacity: 1, rotate: 0, duration: 0.6 },
          STRIKE + 0.02,
        )
        .fromTo(
          q('[data-from-right]'),
          { x: 140, opacity: 0, rotate: 6 },
          { x: 0, opacity: 1, rotate: 0, duration: 0.6 },
          STRIKE + 0.02,
        )
        .fromTo(
          q('[data-band]'),
          { scaleX: 0 },
          { scaleX: 1, duration: 0.5, ease: 'power3.out' },
          STRIKE + 0.05,
        )
        .fromTo(
          q('[data-flash]'),
          { opacity: 0 },
          { keyframes: { opacity: [0, 0.45, 0] }, duration: 0.35, ease: 'none' },
          STRIKE,
        )
        .fromTo(
          q('[data-rays]'),
          { scale: 0.5, rotate: -20, opacity: 0 },
          {
            scale: 1.15,
            rotate: 25,
            keyframes: { opacity: [0, 0.9, 0.6, 0] },
            duration: 1.6,
            ease: 'power2.out',
          },
          STRIKE,
        )
        .fromTo(
          q('[data-stamp]'),
          { scale: 1.4, rotate: -14, opacity: 0 },
          { scale: 1, rotate: -6, opacity: 1, duration: 0.32, ease: 'back.out(2.2)' },
          STRIKE + 0.1,
        )
        .fromTo(
          q('[data-letter]'),
          { y: -90, scale: 1.9, opacity: 0 },
          { y: 0, scale: 1, opacity: 1, duration: 0.34, stagger: 0.05, ease: 'back.out(3)' },
          STRIKE + 0.12,
        )
        // The player is handed over: the photo leans into the crest and the crest answers
        .to(q('[data-from-left]'), { x: 18, duration: 0.16, ease: 'power2.out' }, STRIKE + 0.62)
        .to(q('[data-from-left]'), { x: 0, duration: 0.4, ease: 'back.out(2)' }, STRIKE + 0.78)
        .fromTo(
          q('[data-crest]'),
          { scale: 1 },
          { keyframes: { scale: [1, 1.12, 1] }, duration: 0.45, ease: 'power2.out' },
          STRIKE + 0.7,
        )
        .fromTo(
          q('[data-ring]'),
          { scale: 0.8, opacity: 0.9 },
          { scale: 1.8, opacity: 0, duration: 0.7, ease: 'power2.out' },
          STRIKE + 0.7,
        )
        .to(
          shown,
          {
            value: paid,
            duration: 0.55,
            ease: 'power2.out',
            onUpdate: () => {
              if (price.current) price.current.textContent = money(Math.round(shown.value));
            },
          },
          STRIKE + 0.15,
        )
        .fromTo(
          q('[data-line]'),
          { y: 18, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.45, stagger: 0.06 },
          STRIKE + 0.3,
        );
      if (best) {
        // A record: a second blow lands the banner, the crown drops onto it and light runs over
        // the price, in time with the second chord
        const again = STRIKE + 0.75;
        timeline
          .fromTo(
            q('[data-record]'),
            { y: -36, scale: 1.25, opacity: 0 },
            { y: 0, scale: 1, opacity: 1, duration: 0.42, ease: 'back.out(2.4)' },
            again,
          )
          .fromTo(
            q('[data-crown]'),
            { y: -22, rotate: -25, opacity: 0 },
            { y: 0, rotate: 0, opacity: 1, duration: 0.5, ease: 'bounce.out' },
            again + 0.08,
          )
          .fromTo(
            q('[data-glint]'),
            { xPercent: -120 },
            { xPercent: 120, duration: 0.9, ease: 'power2.inOut' },
            again + 0.2,
          )
          .fromTo(
            q('[data-stage]'),
            { y: 0 },
            { keyframes: { y: [0, 6, -3, 0] }, duration: 0.26, ease: 'none' },
            again,
          );
      }
      return () => {
        timeline.kill();
        stop();
      };
    }

    timeline
      .fromTo(
        q('[data-photo]'),
        { scale: 1.08, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.45 },
        0,
      )
      .fromTo(q('[data-dim]'), { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0.3)
      // A pen line through the name on the catalogue, drawn in one stroke
      .fromTo(
        q('[data-strike]'),
        { scaleX: 0 },
        { scaleX: 1, duration: 0.35, ease: 'power2.inOut' },
        0.15,
      )
      .to(q('[data-strike]'), { opacity: 0, duration: 0.2 }, 0.45)
      // Nobody wanted them: the photo tears and the halves sag apart
      .fromTo(
        q('[data-half="left"]'),
        { x: 0, y: 0, rotate: 0 },
        { x: -14, y: 8, rotate: -7, duration: 0.7, ease: 'power3.out' },
        0.35,
      )
      .fromTo(
        q('[data-half="right"]'),
        { x: 0, y: 0, rotate: 0 },
        { x: 14, y: 18, rotate: 6, duration: 0.7, ease: 'power3.out' },
        0.35,
      )
      .fromTo(
        q('[data-stamp]'),
        { y: -40, opacity: 0 },
        { y: 0, rotate: -4, opacity: 1, duration: 0.3, ease: 'power3.in' },
        0.5,
      )
      .fromTo(
        q('[data-letter]'),
        { y: -70, rotate: () => gsap.utils.random(-25, 25), opacity: 0 },
        { y: 0, rotate: 0, opacity: 1, duration: 0.45, stagger: 0.04, ease: 'bounce.out' },
        0.5,
      )
      // The stamp lands with a thud the whole stage feels
      .fromTo(
        q('[data-stage]'),
        { y: 0 },
        { keyframes: { y: [0, 8, -3, 0] }, duration: 0.3, ease: 'none' },
        0.8,
      )
      .fromTo(
        q('[data-line]'),
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.4, stagger: 0.06 },
        0.75,
      )
      // The stamp shakes its head once
      .to(
        q('[data-stamp]'),
        { keyframes: { x: [0, -10, 8, -5, 0] }, duration: 0.45, ease: 'none' },
        1.0,
      )
      .fromTo(
        q('[data-return]'),
        { rotate: -360 },
        { rotate: 0, duration: 0.8, ease: 'power3.out' },
        0.95,
      );
    return () => {
      timeline.kill();
    };
  }, [sold, team, paid, money, best]);

  return (
    <div
      ref={root}
      role="alert"
      onClick={leave}
      className="fixed inset-0 z-[60] grid cursor-pointer place-items-center overflow-hidden bg-pit/95 will-change-[opacity,transform]"
    >
      {sold && (
        <>
          <span
            data-rays
            aria-hidden
            className="pointer-events-none absolute top-[var(--iy,42%)] left-[var(--ix,50%)] size-[110vmax] -translate-x-1/2 -translate-y-1/2 opacity-0"
          >
            <Rays color={accent} />
          </span>
          <span
            data-flash
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-white opacity-0"
          />
          {[0, 1].map((ring) => (
            <span
              key={ring}
              data-wave
              aria-hidden
              className="pointer-events-none absolute top-[var(--iy,42%)] left-[var(--ix,50%)] size-[90vmax] -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{
                background: `radial-gradient(circle, transparent 38%, ${accent}66 46%, transparent 56%)`,
              }}
            />
          ))}
          <canvas
            ref={canvas}
            aria-hidden
            className="pointer-events-none absolute inset-0 size-full"
          />
        </>
      )}

      <div
        data-stage
        className="relative flex w-full max-w-3xl flex-col items-center px-6 text-center"
      >
        {sold ? (
          <>
            <div className="relative flex items-center justify-center gap-4 sm:gap-8">
              <div data-from-left>
                <PlayerPhoto
                  name={result.name}
                  imageUrl={result.imageUrl}
                  className="size-28 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.9)] sm:size-40"
                />
              </div>
              {/* The gavel and its block in the middle of the handover, before the player and
                  the crest arrive; the head's face meets the block 40px in and 61px down */}
              <span
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-1/2 z-10 -mt-[61px] -ml-10 block h-[5.25rem] w-40"
              >
                <span data-contact className="absolute top-[60px] left-[39px] block size-0.5" />
                <span data-block className="absolute top-[57px] left-0 block w-20 origin-bottom">
                  <Block className="w-full" />
                </span>
                <span data-sparks className="absolute top-[21px] left-0 block size-20 opacity-0">
                  <Sparks />
                </span>
                <span data-gavel className="absolute top-0 left-0 block w-40 origin-[93%_37%]">
                  <Gavel className="w-full" />
                </span>
              </span>
              <div data-from-right className="relative">
                <span
                  data-ring
                  aria-hidden
                  className="absolute inset-0 rounded-[30%] opacity-0"
                  style={{
                    boxShadow: `0 0 0 3px ${team.primaryColor}, 0 0 40px ${team.primaryColor}`,
                  }}
                />
                <div data-crest>
                  <Crest
                    franchise={team}
                    className="size-28 shadow-[0_30px_60px_-20px_rgb(0_0_0/0.9)] sm:size-40"
                  />
                </div>
              </div>
            </div>

            <div className="relative mt-[-1.25rem]">
              <span
                data-band
                aria-hidden
                className="absolute inset-x-[-12%] top-1/2 h-[62%] origin-left -translate-y-1/2 -skew-x-12"
                style={{
                  background: `linear-gradient(90deg, ${team.primaryColor}, ${team.secondaryColor})`,
                }}
              />
              <span
                data-stamp
                className="shout relative inline-block rounded-2xl bg-flash px-7 py-2 text-[clamp(3.5rem,11vw,7.5rem)] leading-none text-flash-ink shadow-[0_24px_60px_-12px_rgb(0_0_0/0.85)]"
              >
                <Letters word="Sold" />
              </span>
            </div>

            <p data-line className="shout mt-7 text-[clamp(1.6rem,4.6vw,3rem)] leading-tight">
              {result.name}
            </p>
            <p data-line className="mt-2 text-lead text-mist">
              goes to <span className="font-semibold text-chalk">{team.name}</span> for
            </p>
            <p
              data-line
              className="shout mt-2 text-[clamp(2.5rem,7vw,4.5rem)] leading-none text-flash tabular"
            >
              <span ref={price}>{money(paid)}</span>
            </p>
            {best && (
              <div
                data-record
                className="relative mt-5 inline-flex items-center gap-3 overflow-hidden rounded-full bg-[linear-gradient(180deg,#f6e7c4,var(--color-ice)_55%,var(--color-ice-deep))] py-2 pr-5 pl-2 text-ice-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_18px_40px_-12px_rgb(236_213_168/0.6)]"
              >
                <span
                  data-glint
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 left-0 w-full bg-[linear-gradient(105deg,transparent_35%,rgb(255_255_255/0.75)_50%,transparent_65%)]"
                />
                <span
                  data-crown
                  className="grid size-9 place-items-center rounded-full bg-ice-ink text-ice"
                >
                  <Crown aria-hidden className="size-5" strokeWidth={2.25} />
                </span>
                <span className="relative text-left leading-tight">
                  <span className="shout block text-body">New auction record</span>
                  <span className="block text-caption font-semibold tabular opacity-80">
                    Highest bid so far · beats {money(best.previous)}
                  </span>
                </span>
              </div>
            )}
            {standing && (
              <p data-line className="tag mt-5 text-haze tabular">
                Squad {standing.squad} of {standing.squadMax} · {money(standing.purse)} left
              </p>
            )}
          </>
        ) : (
          <>
            <div data-photo className="relative size-32 sm:size-40">
              {(['left', 'right'] as const).map((half) => (
                <div
                  key={half}
                  data-half={half}
                  aria-hidden={half === 'right' || undefined}
                  className="absolute inset-0"
                  style={{
                    clipPath: tear[half],
                    transformOrigin: half === 'left' ? '0% 100%' : '100% 100%',
                  }}
                >
                  <PlayerPhoto
                    name={result.name}
                    imageUrl={result.imageUrl}
                    className="size-full"
                  />
                  <span
                    data-dim
                    aria-hidden
                    className="absolute inset-0 rounded-[28%] bg-pit/60 opacity-0"
                  />
                </div>
              ))}
              <span
                data-strike
                aria-hidden
                className="absolute top-1/2 -right-3 -left-3 h-1.5 origin-left -rotate-12 rounded-full bg-smoke shadow-[0_0_0_2px_var(--color-pit)]"
              />
            </div>
            <span
              data-stamp
              className="shout relative mt-[-0.5rem] inline-block rounded-2xl bg-tier px-6 py-2 text-[clamp(3rem,9vw,6rem)] leading-none text-mist shadow-[inset_0_0_0_3px_var(--color-smoke),0_24px_60px_-12px_rgb(0_0_0/0.85)]"
            >
              <Letters word="Unsold" />
            </span>
            <p data-line className="shout mt-7 text-[clamp(1.5rem,4.2vw,2.75rem)] leading-tight">
              {result.name}
            </p>
            <p data-line className="mt-2 text-lead text-haze">
              No paddle went up this time.
            </p>
            {returns && (
              <p
                data-line
                className="tag mt-5 inline-flex items-center gap-2 rounded-full bg-stand px-3 py-1.5 font-bold text-mist shadow-[inset_0_0_0_1px_var(--color-rail-strong)]"
              >
                <RotateCcw data-return className="size-3.5" aria-hidden />
                Back in the final round
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
