import type { AuctionPreset, PresetStar } from '@thedugout/shared';
import { ArrowRight, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../../lib/cn';
import { crossOriginFor, thumbnail } from '../../lib/image';
import { facePosition } from '../../lib/photo';
import { CompetitionLogo } from '../ui/CompetitionLogo';
import { Crest } from '../ui/Crest';
import { PlayerPhoto } from '../ui/PlayerPhoto';
import { RatingBadge } from '../ui/RatingBadge';
import { SportField } from '../ui/SportField';

// Signed-in pages link straight to the control room; the landing page asks who you are first,
// so it hands in what to do instead of a link
type Start = ((preset: AuctionPreset) => void) | undefined;

function Action({
  preset,
  onStart,
  className,
  children,
  label,
}: {
  preset: AuctionPreset;
  onStart: Start;
  className: string;
  children: ReactNode;
  label: string;
}) {
  return onStart ? (
    <button type="button" aria-label={label} onClick={() => onStart(preset)} className={className}>
      {children}
    </button>
  ) : (
    <Link to={`/auctions/new?preset=${preset.id}`} aria-label={label} className={className}>
      {children}
    </Link>
  );
}

const card =
  'group relative isolate flex h-full w-full overflow-hidden rounded-sheet bg-deck text-left shadow-[inset_0_0_0_1px_var(--color-rail)] transition-[transform,translate,scale,rotate,box-shadow] duration-300 ease-snap hover:-translate-y-1 hover:shadow-[inset_0_0_0_1px_var(--color-rail-strong),0_40px_80px_-40px_rgb(0_0_0/0.95)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paddle active:translate-y-0 active:scale-[0.995]';

const meta = (preset: AuctionPreset) =>
  `${preset.featured?.sport ?? 'Auction'} · ${preset.franchiseCount} teams · ${preset.playerCount} players`;

function Crests({ preset, size }: { preset: AuctionPreset; size: string }) {
  const shown = preset.crests.slice(0, 5);
  const more = Math.max(0, preset.franchiseCount - shown.length);
  return (
    <span className="flex items-center">
      <span className="flex -space-x-2">
        {shown.map((team) => (
          <Crest key={team.code} franchise={team} className={cn(size, 'ring-2 ring-deck')} />
        ))}
      </span>
      {more > 0 && <span className="ml-2 text-small text-haze tabular">+{more}</span>}
    </span>
  );
}

// Four stars of the league held like a hand of cards; they open out when the card is hovered
const fan = [
  { rotate: -8, y: 22, x: -1.5 },
  { rotate: -2.5, y: 4, x: -0.5 },
  { rotate: 2.5, y: 4, x: 0.5 },
  { rotate: 8, y: 22, x: 1.5 },
];

function StarFan({ stars }: { stars: PresetStar[] }) {
  return (
    <div className="flex w-full max-w-xl items-end justify-center [--spread:0] group-hover:[--spread:1]">
      {stars.slice(0, 4).map((star, i) => {
        const pose = fan[i] ?? fan[0]!;
        return (
          <figure
            key={star.name}
            className="relative -mx-[3%] aspect-[3/4] w-[29%] shrink-0 overflow-hidden rounded-card bg-stand shadow-[0_30px_60px_-24px_rgb(0_0_0/0.95),inset_0_0_0_1px_var(--color-rail-strong)] transition-transform duration-500 ease-snap"
            style={{
              zIndex: i === 1 || i === 2 ? 2 : 1,
              transform: `translateX(calc(var(--spread) * ${pose.x * 18}px)) translateY(calc(${pose.y}px - var(--spread) * 8px)) rotate(calc(${pose.rotate}deg * (1 + var(--spread) * 0.35)))`,
            }}
          >
            <PlayerPhoto
              name={star.name}
              imageUrl={star.imageUrl}
              className="size-full rounded-none text-h2"
            />
            {/* The neighbour on the right overlaps the left pair, so their badges sit on the
                side that stays in view */}
            <RatingBadge
              rating={star.rating}
              className={cn('absolute top-2 size-6 text-caption', i < 2 ? 'left-2' : 'right-2')}
            />
            <figcaption
              className={cn(
                'absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-pit via-pit/70 to-transparent p-2 pt-8 text-caption font-bold text-chalk sm:text-small',
                i >= 2 && 'text-right',
              )}
            >
              {star.name}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

// The headline league: big name, the facts, and its best players fanned out beside it
export function SpotlightCard({ preset, onStart }: { preset: AuctionPreset; onStart?: Start }) {
  return (
    <Action
      preset={preset}
      onStart={onStart}
      label={`Start ${preset.name}`}
      className={cn(card, 'flex-col lg:min-h-[26rem] lg:flex-row')}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_80%_at_80%_100%,rgb(236_213_168/0.09),transparent_70%),radial-gradient(50%_70%_at_100%_0%,rgb(255_61_90/0.1),transparent_70%)]"
      />
      <div className="flex flex-col p-6 sm:p-8 lg:w-[52%] lg:p-10">
        <div className="flex items-center gap-3">
          <CompetitionLogo src={preset.logoUrl} name={preset.name} className="size-14" />
          <span className="tag rounded-full bg-ice/12 px-3 py-1 font-bold text-ice">
            Featured league
          </span>
        </div>
        <h3 className="shout shout-wide mt-6 text-[clamp(2.25rem,4.6vw,3.75rem)] leading-[0.95] text-balance">
          {preset.name}
        </h3>
        <p className="mt-2 text-small text-haze tabular">{meta(preset)}</p>
        <p className="mt-4 max-w-md text-body text-mist">
          {preset.featured?.tagline ?? preset.description}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-x-6 gap-y-4 pt-8">
          <span className="inline-flex h-12 items-center gap-3 rounded-control bg-paddle px-5 text-body font-bold text-paddle-ink shadow-[0_5px_0_var(--color-paddle-deep)] transition-colors duration-200 group-hover:bg-paddle-bright">
            Start this auction
            <ArrowRight
              aria-hidden
              className="size-5 transition-transform duration-200 ease-snap group-hover:translate-x-1"
            />
          </span>
          <Crests preset={preset} size="size-9" />
        </div>
      </div>
      <div className="relative flex items-end justify-center overflow-hidden px-6 pt-4 pb-8 lg:w-[48%] lg:px-8 lg:pt-10">
        {preset.stars.length >= 3 ? (
          <StarFan stars={preset.stars} />
        ) : (
          <SportField sport={preset.sport} className="w-full max-w-sm text-chalk opacity-15" />
        )}
      </div>
    </Action>
  );
}

// A league in the pairs below: the words on the left, its best player's portrait fading in on
// the right, and the next few as a stack of faces
export function PairCard({ preset, onStart }: { preset: AuctionPreset; onStart?: Start }) {
  const [lead, ...rest] = preset.stars;
  return (
    <Action
      preset={preset}
      onStart={onStart}
      label={`Start ${preset.name}`}
      className={cn(card, 'min-h-64 flex-col p-6 sm:p-7')}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-[46%] [mask-image:linear-gradient(to_left,black_25%,transparent_95%)]"
      >
        {lead ? (
          <img
            src={thumbnail(lead.imageUrl, 500)}
            crossOrigin={crossOriginFor(thumbnail(lead.imageUrl, 500))}
            style={{ objectPosition: facePosition(lead.imageUrl) }}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="size-full object-cover opacity-30 transition-[transform,translate,scale,rotate,opacity] duration-700 ease-snap group-hover:scale-105 group-hover:opacity-45 lg:opacity-45 lg:group-hover:opacity-60"
          />
        ) : (
          <SportField
            sport={preset.sport}
            className="absolute top-1/2 -right-8 w-[130%] -translate-y-1/2 text-chalk opacity-[0.1]"
          />
        )}
      </span>

      <div className="flex items-center gap-3">
        <CompetitionLogo src={preset.logoUrl} name={preset.name} className="size-12 shrink-0" />
        <div className="min-w-0">
          <h3 className="shout text-h3 leading-tight text-balance">{preset.name}</h3>
          <p className="mt-0.5 text-small text-haze tabular">{meta(preset)}</p>
        </div>
      </div>
      <p className="mt-4 max-w-[60%] text-small text-mist max-sm:max-w-none">
        {preset.featured?.tagline ?? preset.description}
      </p>

      {rest.length > 0 && (
        <span className="mt-4 flex items-center gap-3">
          <span className="flex -space-x-2.5">
            {[lead!, ...rest].slice(0, 4).map((star) => (
              <PlayerPhoto
                key={star.name}
                name={star.name}
                imageUrl={star.imageUrl}
                className="size-9 rounded-full ring-2 ring-deck"
              />
            ))}
          </span>
          <span className="min-w-0 truncate text-small text-haze">
            {lead!.name.split(' ').at(-1)}, {rest[0]!.name.split(' ').at(-1)} and more
          </span>
        </span>
      )}

      <div className="mt-auto flex items-center justify-between gap-4 pt-6">
        <Crests preset={preset} size="size-8" />
        <span className="inline-flex h-10 shrink-0 items-center gap-2 rounded-control bg-stand px-4 text-small font-bold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-colors duration-200 group-hover:bg-paddle group-hover:text-paddle-ink group-hover:shadow-none">
          Start
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform duration-200 ease-snap group-hover:translate-x-1"
          />
        </span>
      </div>
    </Action>
  );
}

// The way to an auction of your own, as a full-width banner after the leagues
export function BuildBanner({
  action,
}: {
  action: (className: string, body: ReactNode) => ReactNode;
}) {
  const body = (
    <>
      <span className="flex size-14 shrink-0 items-center justify-center rounded-card bg-paddle text-paddle-ink transition-transform duration-300 ease-spring group-hover:rotate-90">
        <Plus aria-hidden className="size-7" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="shout block text-h2 leading-tight">Build your own auction</span>
        <span className="mt-1 block text-body text-mist">
          Your players, your teams, your purse and rules. Upload a sheet or add players one by one.
        </span>
      </span>
      <span className="inline-flex h-12 shrink-0 items-center gap-2 rounded-control bg-paddle px-5 text-body font-bold text-paddle-ink transition-colors duration-200 group-hover:bg-paddle-bright">
        Start from scratch
        <ArrowRight
          aria-hidden
          className="size-5 transition-transform duration-200 ease-snap group-hover:translate-x-1"
        />
      </span>
    </>
  );
  return action(
    'group relative isolate flex w-full flex-col items-start gap-5 overflow-hidden rounded-sheet bg-paddle/[0.07] p-6 text-left shadow-[inset_0_0_0_1px_rgb(255_61_90/0.35)] transition-[background-color,box-shadow] duration-300 ease-snap hover:bg-paddle/[0.11] hover:shadow-[inset_0_0_0_1px_var(--color-paddle)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paddle sm:flex-row sm:items-center sm:p-8',
    body,
  );
}

// One league up top, the rest in pairs beneath it, then the way to build your own
export function LeagueShowcase({
  presets,
  onStart,
  build,
}: {
  presets: AuctionPreset[];
  onStart?: Start;
  build: ReactNode;
}) {
  const [first, ...others] = presets;
  return (
    <div className="flex flex-col gap-5">
      {first && (
        <div className="reveal">
          <SpotlightCard preset={first} onStart={onStart} />
        </div>
      )}
      {others.length > 0 && (
        <div className="grid gap-5 md:auto-rows-fr md:grid-cols-2">
          {others.map((preset) => (
            <div
              key={preset.id}
              className="reveal h-full md:[&:last-child:nth-child(odd)]:col-span-2"
            >
              <PairCard preset={preset} onStart={onStart} />
            </div>
          ))}
        </div>
      )}
      <div className="reveal">{build}</div>
    </div>
  );
}
