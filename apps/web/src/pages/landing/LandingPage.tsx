import {
  type AuctionPreset,
  defaultAuctionRules,
  formatRupees,
  nextBid,
  type PresetCrest,
  type UpcomingAuction,
} from '@hammerxi/shared';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowUpRight,
  Bot,
  Gavel,
  Lock,
  Mic,
  MonitorPlay,
  Radio,
  UserRound,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { LiveLotTeaser } from '../../components/home/LiveLotTeaser';
import { OrderOfPlay } from '../../components/home/OrderOfPlay';
import { useShowcase } from '../../components/home/showcase';
import { AuthGateProvider } from '../../components/landing/AuthGate';
import { useAuthGate } from '../../components/landing/auth-gate-context';
import { CountUp } from '../../components/motion/CountUp';
import { Silk } from '../../components/motion/Silk';
import { Headline, Word } from '../../components/motion/Headline';
import { Magnetic } from '../../components/motion/Magnetic';
import { prefersReducedMotion } from '../../components/motion/motion';
import { Tilt } from '../../components/motion/Tilt';
import { RollingPrice } from '../../components/room/RollingPrice';
import { Crest } from '../../components/ui/Crest';
import { Wordmark } from '../../components/ui/Wordmark';
import { usePresetCatalogue } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { useTitle } from '../../lib/useTitle';
import { CompetitionLogo } from '../../components/ui/CompetitionLogo';
import { SportField } from '../../components/ui/SportField';

gsap.registerPlugin(ScrollTrigger);

const REPO = 'https://github.com/ManasSaxena14/HammerXI-Realtime-Multi-Sport-Auction-Platform';

const primary =
  'sheen shout group inline-flex h-14 items-center gap-3 rounded-control bg-paddle px-7 text-body text-paddle-ink shadow-[0_6px_0_var(--color-paddle-deep)] transition-[transform,translate,scale,rotate,box-shadow,background-color] duration-150 ease-snap hover:bg-paddle-bright focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle active:translate-y-[5px] active:shadow-[0_1px_0_var(--color-paddle-deep)] disabled:opacity-60';
const secondary =
  'inline-flex h-14 items-center gap-2 rounded-control px-6 text-body font-semibold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-[background-color,box-shadow] duration-150 hover:bg-stand focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle disabled:opacity-60';

// Runs `active` only while the element is on screen, so loops stop when nobody can see them
function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(Boolean(entry?.isIntersecting)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, visible] as const;
}

// One reveal for the whole page: sections rise into place as they arrive. Content is visible
// without scripting and for anyone who prefers reduced motion.
function useReveals(root: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || prefersReducedMotion()) return;
    const context = gsap.context(() => {
      for (const target of gsap.utils.toArray<HTMLElement>('[data-reveal]')) {
        gsap.from(target, {
          y: 48,
          opacity: 0,
          duration: 0.9,
          ease: 'expo.out',
          scrollTrigger: { trigger: target, start: 'top 85%', once: true },
        });
      }
      // The ball drifts up a little slower than the page, so the hero has depth as it leaves
      gsap.to('[data-parallax]', {
        yPercent: -35,
        ease: 'none',
        scrollTrigger: { trigger: element, start: 'top top', end: '60% top', scrub: true },
      });
    }, element);
    return () => context.revert();
  }, [root]);
}

export function LandingPage() {
  return (
    <AuthGateProvider>
      <Landing />
    </AuthGateProvider>
  );
}

function Landing() {
  useTitle('Live player auctions for every sport');
  const gate = useAuthGate();
  const catalogue = usePresetCatalogue();
  const show = useShowcase(catalogue.data);
  const root = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useReveals(root);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const presets = catalogue.data?.presets.filter((preset) => preset.featured) ?? [];
  const upcoming = catalogue.data?.upcoming ?? [];
  const lead = presets[0];

  return (
    <div ref={root} className="relative min-h-dvh overflow-x-clip bg-void">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-paddle focus:px-4 focus:py-2 focus:font-bold focus:text-paddle-ink"
      >
        Skip to content
      </a>

      <header
        className={cn(
          'fixed inset-x-0 top-0 z-40 transition-[background-color,box-shadow] duration-300',
          scrolled
            ? 'bg-void/80 shadow-[0_1px_0_var(--color-rail)] backdrop-blur-md'
            : 'bg-transparent',
        )}
      >
        <nav
          aria-label="Main"
          className="mx-auto flex h-18 max-w-page items-center justify-between gap-4 px-5 sm:px-8 lg:px-12"
        >
          <Link
            to="/"
            className="rounded-control focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paddle"
          >
            <Wordmark className="text-body sm:text-h3" />
          </Link>
          <div className="hidden items-center gap-1 md:flex">
            {[
              ['Auctions', '#featured'],
              ['Formats', '#formats'],
              ['The room', '#room'],
              ['Proof', '#proof'],
            ].map(([label, href]) => (
              <a
                key={href}
                href={href}
                className="rounded-control px-3 py-2 text-small font-semibold text-mist transition-colors hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
              >
                {label}
              </a>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/sign-in"
              className="rounded-control px-3 py-2 text-small font-semibold whitespace-nowrap text-chalk transition-colors hover:text-paddle focus-visible:outline-2 focus-visible:outline-paddle"
            >
              Sign in
            </Link>
            <button
              type="button"
              onClick={() => gate.open('/', 'Get started')}
              className="h-10 rounded-control bg-chalk px-4 text-small font-bold whitespace-nowrap text-void transition-[transform,translate,scale,rotate,background-color] duration-150 hover:bg-paddle active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle"
            >
              Get started
            </button>
          </div>
        </nav>
      </header>

      <main id="main">
        {/* Hero: the headline, one sentence and the action sit in the first screen at 1280 x 800 */}
        <section className="relative isolate">
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
            <Silk className="absolute inset-0" />
            <span className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-void" />
          </div>
          <div className="mx-auto grid min-h-[min(100svh,58rem)] max-w-page items-center gap-12 px-5 pt-28 pb-16 sm:px-8 lg:px-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14 lg:pt-24">
            <div className="relative z-10 min-w-0">
              <Headline className="text-[clamp(2.75rem,6.6vw,5.5rem)] leading-[0.9] [overflow-wrap:break-word]">
                <Word>The</Word> <Word>hammer</Word> <Word>falls</Word> <Word>live.</Word>
              </Headline>
              <p data-hero className="mt-6 max-w-md text-lead text-mist">
                Pick a league, share one link and run the room. Every bid lands on every screen at
                the same instant, with a voice auctioneer calling the price.
              </p>
              <div data-hero className="mt-9 flex flex-wrap items-center gap-3">
                <Magnetic>
                  <button
                    type="button"
                    onClick={() => gate.open('/auctions/new', 'Start your auction')}
                    className={primary}
                  >
                    <Gavel
                      aria-hidden
                      className="size-5 transition-transform duration-200 ease-spring group-hover:-rotate-12"
                    />
                    Start an auction
                  </button>
                </Magnetic>
                <button
                  type="button"
                  onClick={() => void gate.guest('/')}
                  disabled={gate.guestPending}
                  className={secondary}
                >
                  <UserRound aria-hidden className="size-5" />
                  {gate.guestPending ? 'Opening the doors' : 'Try it as a guest'}
                </button>
              </div>
            </div>

            <div data-hero className="relative min-w-0">
              <div className="relative z-10">
                {show.reel.length > 1 ? (
                  <LiveLotTeaser reel={show.reel} onLot={show.onLot} onSold={show.onSold} />
                ) : (
                  <div className="aspect-[5/4] rounded-sheet bg-deck shadow-[inset_0_0_0_1px_var(--color-rail-strong)]" />
                )}
              </div>
            </div>
          </div>
        </section>

        <OrderOfPlay
          reel={show.reel}
          current={show.current}
          sales={show.sales}
          className="mx-auto max-w-page px-5 sm:px-8 lg:px-12"
        />

        <section
          id="featured"
          className="mx-auto max-w-page scroll-mt-24 px-5 py-28 sm:px-8 lg:px-12"
        >
          <div data-reveal className="max-w-2xl">
            <h2 className="shout text-[clamp(2.25rem,5vw,3.75rem)] leading-[0.95]">
              Pick a league. Open the floor.
            </h2>
            <p className="mt-4 text-lead text-mist">
              Ready-made leagues with real teams, purses and all-time player pools, set and waiting.
              Choose one and the room opens in seconds.
            </p>
          </div>
          <div className="mt-12 grid grid-cols-1 gap-5 lg:auto-rows-fr lg:grid-cols-2">
            {catalogue.isPending
              ? [0, 1].map((key) => (
                  <div key={key} className="h-80 motion-safe:animate-pulse rounded-sheet bg-deck" />
                ))
              : presets.map((preset, index) => (
                  <LeagueCard
                    key={preset.id}
                    preset={preset}
                    wide={presets.length % 2 === 1 && index === 0}
                    onStart={() =>
                      gate.open(`/auctions/new?preset=${preset.id}`, `Start ${preset.name}`)
                    }
                  />
                ))}
          </div>
          {upcoming.length > 0 && (
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {upcoming.map((league) => (
                <ComingSoon key={league.id} league={league} />
              ))}
            </div>
          )}
        </section>

        <section
          id="formats"
          className="mx-auto max-w-page scroll-mt-24 px-5 py-20 sm:px-8 lg:px-12"
        >
          <h2
            data-reveal
            className="shout max-w-3xl text-[clamp(2.25rem,5vw,3.75rem)] leading-[0.95]"
          >
            Two ways to bid. One clock.
          </h2>
          <div className="mt-12 grid grid-cols-1 gap-5 md:grid-cols-2">
            <OpenDemo teams={lead?.crests ?? []} />
            <SealedDemo teams={lead?.crests ?? []} />
          </div>
        </section>

        <section id="room" className="mx-auto max-w-page scroll-mt-24 px-5 py-20 sm:px-8 lg:px-12">
          <div data-reveal className="max-w-2xl">
            <h2 className="shout text-[clamp(2.25rem,5vw,3.75rem)] leading-[0.95]">
              Everything a real auction room has.
            </h2>
            <p className="mt-4 text-lead text-mist">
              The paddles, the auctioneer, the big screen and the tension of the last few seconds,
              on the phones your league already carries.
            </p>
          </div>
          <ul className="mt-12 grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {roomFeatures.map((feature) => (
              <li key={feature.title} data-reveal className="flex gap-4">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-paddle/12 text-paddle">
                  <feature.icon aria-hidden className="size-5" />
                </span>
                <div>
                  <h3 className="text-lead font-semibold text-chalk">{feature.title}</h3>
                  <p className="mt-1.5 text-body text-mist">{feature.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section id="proof" className="mx-auto max-w-page scroll-mt-24 px-5 py-28 sm:px-8 lg:px-12">
          <div data-reveal className="max-w-2xl">
            <h2 className="shout text-[clamp(2.25rem,5vw,3.75rem)] leading-[0.95]">
              Built for the last second.
            </h2>
            <p className="mt-4 text-lead text-mist">
              Every bid is judged once, in order, and survives a crash.
            </p>
          </div>
          <dl className="mt-14 grid grid-cols-1 gap-10 md:grid-cols-3">
            {[
              {
                value: 1.7,
                decimals: 1,
                unit: 'ms',
                label: 'Median time to answer a bid, with 100 live connections',
              },
              {
                value: 13758,
                decimals: 0,
                unit: '',
                label: 'Bids in one storm, each checked against the record after',
              },
              {
                value: 0,
                decimals: 0,
                unit: '',
                label: 'Requests lost when a server was stopped mid-auction',
              },
            ].map((figure) => (
              <div key={figure.label} data-reveal className="border-t-2 border-paddle pt-5">
                <dd className="shout text-[clamp(3rem,7vw,5rem)] leading-none text-chalk tabular">
                  <CountUp value={figure.value} decimals={figure.decimals} />
                  {figure.unit && <span className="ml-2 text-h2 text-paddle">{figure.unit}</span>}
                </dd>
                <dt className="mt-4 max-w-xs text-body text-mist">{figure.label}</dt>
              </div>
            ))}
          </dl>
          <p className="mt-10 max-w-2xl text-small text-haze">
            Measured on 3 December 2026 on one Apple M3 laptop running the whole stack.{' '}
            <a
              href={`${REPO}#measured-results`}
              className="text-mist underline underline-offset-4 hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
            >
              Method and raw results
            </a>
          </p>
        </section>

        <section className="relative isolate overflow-hidden">
          <div aria-hidden className="absolute inset-0 -z-10 bg-paddle" />
          <div className="mx-auto flex max-w-page flex-col items-start gap-8 px-5 py-24 text-paddle-ink sm:px-8 lg:px-12 lg:py-32">
            <h2
              data-reveal
              className="shout max-w-4xl text-[clamp(2.75rem,8vw,6.5rem)] leading-[0.88] [overflow-wrap:break-word]"
            >
              Your auction starts tonight.
            </h2>
            <p data-reveal className="-mt-2 max-w-xl text-lead font-medium">
              Pick a league, send the link, bring the hammer down. Bots fill any empty seats.
            </p>
            <div data-reveal className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => gate.open('/auctions/new', 'Start your auction')}
                className="shout inline-flex h-14 items-center gap-3 rounded-control bg-void px-7 text-body text-chalk transition-[transform,translate,scale,rotate,background-color] duration-150 hover:bg-deck active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-void"
              >
                <Gavel aria-hidden className="size-5" /> Start an auction
              </button>
              <button
                type="button"
                onClick={() => void gate.guest('/')}
                disabled={gate.guestPending}
                className="inline-flex h-14 items-center gap-2 rounded-control px-6 text-body font-semibold shadow-[inset_0_0_0_2px_var(--color-paddle-ink)] transition-[background-color] duration-150 hover:bg-paddle-bright focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-void disabled:opacity-60"
              >
                <UserRound aria-hidden className="size-5" /> Try it as a guest
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-page flex-col gap-6 px-5 py-14 text-small text-haze sm:px-8 lg:px-12 md:flex-row md:items-end md:justify-between">
        <div>
          <Wordmark className="text-h2 text-chalk" />
          <p className="mt-3 max-w-sm">
            Match records from Cricsheet. Player photos from Wikimedia Commons, under their own
            licences.
          </p>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <a
            href={REPO}
            className="hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
          >
            Source code
          </a>
          <Link
            to="/sign-in"
            className="hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
          >
            Sign in
          </Link>
          <Link
            to="/sign-up"
            className="hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
          >
            Create an account
          </Link>
        </div>
      </footer>
    </div>
  );
}

// What the room does, in the words a league organiser would use
const roomFeatures = [
  {
    icon: Radio,
    title: 'Every screen, same second',
    text: 'Bids travel over one live channel, so the price on a phone in the stands matches the projector.',
  },
  {
    icon: Mic,
    title: 'A voice on the mic',
    text: 'The room calls out each player, every new price and the hammer, so nobody has to stare at a screen.',
  },
  {
    icon: Bot,
    title: 'Bots for empty seats',
    text: 'Short of friends? Hand any empty team to a bot that bids to a budget and fills its squad.',
  },
  {
    icon: Zap,
    title: 'Auto-bid',
    text: 'Set a ceiling and the server answers every rival bid for you, one step at a time.',
  },
  {
    icon: MonitorPlay,
    title: 'Big-screen mode',
    text: 'A projector view with the player, the price, the clock and every purse, readable across a hall.',
  },
  {
    icon: WifiOff,
    title: 'Holds up on bad Wi-Fi',
    text: 'A weak connection switches bidding off on that phone instead of losing a bid, and a dropped auctioneer pauses the clock.',
  },
];

function LeagueCard({
  preset,
  wide,
  onStart,
}: {
  preset: AuctionPreset;
  wide: boolean;
  onStart: () => void;
}) {
  const accent = preset.featured?.accent ?? '#ecd5a8';
  return (
    <div data-reveal className={cn('h-full', wide && 'lg:col-span-2')}>
      <Tilt max={4} className="h-full">
        <button
          type="button"
          onClick={onStart}
          className="spotlight group relative isolate flex h-full min-h-80 w-full flex-col gap-10 overflow-hidden rounded-sheet bg-deck p-7 text-left transition-transform duration-200 ease-snap active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paddle sm:p-9"
          style={{ boxShadow: `inset 0 0 0 1px ${accent}38` }}
        >
          {/* The sport's own markings, in the league's colour, in place of a colour wash */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-[62%] [mask-image:linear-gradient(to_left,black_35%,transparent)]"
            style={{ color: accent }}
          >
            <SportField
              sport={preset.sport}
              className="absolute top-1/2 -right-[6%] h-[115%] -translate-y-1/2 -rotate-6 opacity-30 transition-[transform,translate,scale,rotate,opacity] duration-500 ease-snap group-hover:-rotate-3 group-hover:scale-105 group-hover:opacity-45"
            />
          </span>
          <span
            aria-hidden
            className="absolute top-0 left-7 h-1 w-14 rounded-b-full sm:left-9"
            style={{ background: accent }}
          />
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <CompetitionLogo src={preset.logoUrl} name={preset.name} className="size-16" />
              <span className="text-small font-bold" style={{ color: accent }}>
                {preset.featured?.sport ?? 'Auction'}
              </span>
            </div>
            <span className="flex size-12 items-center justify-center rounded-full bg-stand transition-transform duration-200 ease-spring group-hover:rotate-45 group-hover:bg-paddle group-hover:text-paddle-ink">
              <ArrowUpRight aria-hidden className="size-5" />
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <h3
              className={cn(
                'shout leading-[0.9] [overflow-wrap:break-word]',
                // Half-width cards get smaller letters so long names break between words
                wide ? 'text-[clamp(2.25rem,5vw,4rem)]' : 'text-[clamp(1.75rem,3.6vw,3.25rem)]',
              )}
            >
              {preset.name}
            </h3>
            <p className="mt-4 max-w-lg text-body text-mist">
              {preset.featured?.tagline ?? preset.description}
            </p>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="flex -space-x-2">
              {preset.crests.map((team) => (
                <Crest
                  key={team.code}
                  franchise={team}
                  className="size-12 ring-2 ring-deck transition-transform duration-300 ease-spring group-hover:-translate-y-1.5"
                />
              ))}
            </div>
            <p className="text-small text-haze tabular">
              {preset.franchiseCount} teams, {preset.playerCount} players
            </p>
          </div>
        </button>
      </Tilt>
    </div>
  );
}

function ComingSoon({ league }: { league: UpcomingAuction }) {
  return (
    <div
      data-reveal
      className="flex min-h-40 flex-col justify-between gap-4 rounded-card p-6"
      style={{ boxShadow: `inset 0 0 0 1.5px ${league.accent}55` }}
    >
      <div className="flex items-center justify-between gap-3 text-small">
        <span className="font-bold" style={{ color: league.accent }}>
          {league.sport}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-stand px-2.5 py-1 text-haze">
          <Lock aria-hidden className="size-3" /> Coming soon
        </span>
      </div>
      <div>
        <h3 className="shout text-h2">{league.name}</h3>
        <p className="mt-2 text-small text-haze">{league.tagline}</p>
      </div>
    </div>
  );
}

// Open bidding, shown working: teams take turns raising the price, step by step
function OpenDemo({ teams }: { teams: PresetCrest[] }) {
  const [ref, visible] = useOnScreen<HTMLElement>();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!visible || teams.length < 2 || prefersReducedMotion()) return;
    const timer = setInterval(() => setStep((value) => (value + 1) % 9), 900);
    return () => clearInterval(timer);
  }, [visible, teams.length]);

  let price = 2 * 10_000_000;
  for (let i = 0; i < step; i++) price = nextBid(price, defaultAuctionRules.increments);
  const leader = step > 0 ? teams[step % Math.max(1, Math.min(teams.length, 3))] : undefined;

  return (
    <article
      ref={ref}
      data-reveal
      className="flex min-h-96 flex-col justify-between gap-8 rounded-sheet bg-deck p-7 shadow-[inset_0_0_0_1px_var(--color-rail-strong)] sm:p-9"
    >
      <div>
        <h3 className="shout text-h2">Open bidding</h3>
        <p className="mt-3 max-w-sm text-body text-mist">
          Each bid adds time. Set a ceiling and auto-bid answers rivals for you.
        </p>
      </div>
      <div className="flex items-end justify-between gap-4">
        <RollingPrice
          value={price}
          className="shout text-[clamp(2.5rem,6vw,4rem)] leading-none text-paddle tabular"
        />
        <div className="flex h-14 items-center">
          {leader && (
            <Crest
              key={step}
              franchise={leader}
              className="size-14 animate-[pop_300ms_var(--ease-spring)]"
            />
          )}
        </div>
      </div>
    </article>
  );
}

// Sealed bids, shown working: envelopes arrive face down, then the highest opens
function SealedDemo({ teams }: { teams: PresetCrest[] }) {
  const [ref, visible] = useOnScreen<HTMLElement>();
  const shown = teams.slice(0, 5);
  // Starts with every envelope in, so the still picture (and reduced motion) shows the idea
  const [count, setCount] = useState(5);
  useEffect(() => {
    if (!visible || shown.length === 0 || prefersReducedMotion()) return;
    const timer = setInterval(() => setCount((value) => (value + 1) % (shown.length + 3)), 850);
    return () => clearInterval(timer);
  }, [visible, shown.length]);
  const opened = count > shown.length;
  const winner = shown[2];

  return (
    <article
      ref={ref}
      data-reveal
      className="flex min-h-96 flex-col justify-between gap-8 rounded-sheet bg-deck p-7 shadow-[inset_0_0_0_1px_var(--color-rail-strong)] sm:p-9"
    >
      <div>
        <h3 className="shout text-h2">Sealed bids</h3>
        <p className="mt-3 max-w-sm text-body text-mist">
          One hidden bid per team. The highest wins at its own price.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {shown.map((team, index) => {
          const arrived = index < count;
          const won = opened && team === winner;
          return (
            <span
              key={team.code}
              className={cn(
                'flex size-14 items-center justify-center rounded-card transition-[transform,translate,scale,rotate,opacity,background-color] duration-300 ease-spring',
                arrived ? 'translate-y-0 opacity-100' : 'translate-y-3 opacity-0',
                won ? 'scale-110 bg-ice' : opened ? 'bg-stand opacity-40' : 'bg-stand',
              )}
            >
              {opened ? (
                <Crest franchise={team} className="size-10" />
              ) : (
                <Lock aria-hidden className="size-5 text-paddle" />
              )}
            </span>
          );
        })}
        <span
          className={cn(
            'shout ml-auto text-h2 text-ice tabular transition-opacity duration-300',
            opened ? 'opacity-100' : 'opacity-0',
          )}
        >
          {formatRupees(6.5 * 10_000_000)}
        </span>
      </div>
    </article>
  );
}
