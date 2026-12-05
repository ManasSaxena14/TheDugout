import type { AuctionPreset, UpcomingAuction } from '@hammerxi/shared';
import { ArrowRight, Lock, Plus } from 'lucide-react';
import { Link } from 'react-router';
import { Crest } from '../ui/Crest';
import { CompetitionLogo } from '../ui/CompetitionLogo';
import { SportField } from '../ui/SportField';

// A ready-made auction on the home page. Every card is built the same way, top to bottom:
// emblem and name, sport and size, one line on what is in it, the teams, then the action. The
// league's own colour is left to its emblem and crests, so the grid reads as one set.
export function FeaturedCard({ preset }: { preset: AuctionPreset }) {
  const shown = preset.crests.slice(0, 5);
  const more = Math.max(0, preset.franchiseCount - shown.length);
  return (
    <Link
      to={`/auctions/new?preset=${preset.id}`}
      className="spotlight group relative isolate flex h-full flex-col overflow-hidden rounded-sheet bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] transition-[transform,translate,scale,rotate,box-shadow] duration-200 ease-snap hover:-translate-y-1 hover:shadow-[inset_0_0_0_1px_var(--color-rail-strong),0_30px_60px_-30px_rgb(0_0_0/0.9)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle active:translate-y-0 active:scale-[0.99]"
    >
      {/* The sport's markings as a quiet watermark, the same tone on every card */}
      <span
        aria-hidden
        className="pointer-events-none absolute -right-10 -bottom-10 -z-10 w-64 text-chalk opacity-[0.07] transition-[transform,translate,scale,rotate,opacity] duration-500 ease-snap group-hover:-rotate-3 group-hover:scale-105 group-hover:opacity-[0.12]"
      >
        <SportField sport={preset.sport} className="w-full -rotate-6" />
      </span>

      <div className="flex items-center gap-3">
        <CompetitionLogo src={preset.logoUrl} name={preset.name} className="size-12 shrink-0" />
        <div className="min-w-0">
          <h3 className="shout line-clamp-2 text-h3 leading-tight text-balance">{preset.name}</h3>
          <p className="mt-0.5 truncate text-small text-haze tabular">
            {preset.featured?.sport ?? 'Auction'} · {preset.franchiseCount} teams ·{' '}
            {preset.playerCount} players
          </p>
        </div>
      </div>

      <p className="mt-4 line-clamp-2 min-h-10 text-small text-mist">
        {preset.featured?.tagline ?? preset.description}
      </p>

      <div className="mt-5 flex items-center">
        <div className="flex -space-x-2">
          {shown.map((team) => (
            <Crest
              key={team.code}
              franchise={team}
              className="size-8 ring-2 ring-deck transition-transform duration-200 ease-spring group-hover:-translate-y-0.5"
            />
          ))}
        </div>
        {more > 0 && <span className="ml-2 text-small text-haze tabular">+{more}</span>}
      </div>

      <span className="mt-5 flex h-11 items-center justify-between rounded-control bg-stand px-4 text-small font-bold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail)] transition-[background-color,color,box-shadow] duration-200 ease-snap group-hover:bg-paddle group-hover:text-paddle-ink group-hover:shadow-none">
        Start this auction
        <ArrowRight
          aria-hidden
          className="size-4 transition-transform duration-200 ease-snap group-hover:translate-x-1"
        />
      </span>
    </Link>
  );
}

// The way to an auction of your own, sitting in the grid as the last card so it is always
// in reach, set apart in the action colour
export function BuildYourOwnCard() {
  return (
    <Link
      to="/auctions/new?preset=scratch"
      className="group relative isolate flex h-full flex-col justify-between overflow-hidden rounded-sheet bg-paddle/[0.07] p-5 shadow-[inset_0_0_0_1px_rgb(255_61_90/0.35)] transition-[transform,translate,scale,rotate,background-color,box-shadow] duration-200 ease-snap hover:-translate-y-1 hover:bg-paddle/[0.12] hover:shadow-[inset_0_0_0_1px_var(--color-paddle)] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-paddle active:translate-y-0 active:scale-[0.99]"
    >
      <div>
        <span className="flex size-12 items-center justify-center rounded-card bg-paddle text-paddle-ink transition-transform duration-300 ease-spring group-hover:rotate-90">
          <Plus aria-hidden className="size-6" />
        </span>
        <h3 className="shout mt-4 text-h3 leading-tight">Build your own auction</h3>
        <p className="mt-2 text-small text-mist">
          Your players, your teams, your purse and rules. Upload a sheet or add players one by one.
        </p>
      </div>
      <span className="mt-5 flex h-11 items-center justify-between rounded-control bg-paddle px-4 text-small font-bold text-paddle-ink transition-colors duration-200 group-hover:bg-paddle-bright">
        Start from scratch
        <ArrowRight
          aria-hidden
          className="size-4 transition-transform duration-200 ease-snap group-hover:translate-x-1"
        />
      </span>
    </Link>
  );
}

// A league that has been announced but cannot be started yet
export function UpcomingCard({ league }: { league: UpcomingAuction }) {
  return (
    <div className="relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-sheet p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] [background:repeating-linear-gradient(135deg,transparent_0_10px,rgb(244_236_224/0.02)_10px_20px)]">
      <div className="flex items-center justify-between gap-3">
        <span className="tag text-haze">{league.sport}</span>
        <span className="tag inline-flex items-center gap-1.5 rounded-full bg-stand px-2.5 py-1 text-haze">
          <Lock aria-hidden className="size-3" /> Coming soon
        </span>
      </div>
      <div>
        <h3 className="shout text-h3 text-mist">{league.name}</h3>
        <p className="mt-2 text-small text-haze">{league.tagline}</p>
      </div>
    </div>
  );
}
