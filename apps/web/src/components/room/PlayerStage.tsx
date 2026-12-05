import { useMoney } from '../../lib/money';
import { type LiveLot, playerRoleLabels } from '@leagueforge/shared';
import gsap from 'gsap';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { cn } from '../../lib/cn';
import { PlayerPhoto } from '../ui/PlayerPhoto';
import { RatingBadge } from '../ui/RatingBadge';
import { CareerStats } from './CareerStats';
import { ProfileTags } from './ProfileTags';
import { prefersReducedMotion } from '../motion/motion';

// The player under the hammer, as one broadcast panel: the price desk across the top, then a tall
// portrait, the name and one line about them. It swings in on its own axis when a new lot opens.
export function PlayerStage({
  lot,
  accent,
  children,
}: {
  lot: LiveLot;
  accent: string | null;
  children?: ReactNode;
}) {
  const { format: money } = useMoney();
  const card = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = card.current;
    if (!element || prefersReducedMotion()) return;
    const tween = gsap.fromTo(
      element,
      { rotateY: -70, rotateX: 8, z: -260, opacity: 0, transformPerspective: 1100 },
      { rotateY: 0, rotateX: 0, z: 0, opacity: 1, duration: 0.7, ease: 'expo.out' },
    );
    return () => {
      tween.kill();
    };
  }, [lot.playerId]);

  const facts = [playerRoleLabels[lot.role], lot.country, lot.overseas ? 'Overseas' : null].filter(
    Boolean,
  );
  const ratedAmong =
    lot.style === 'spin'
      ? 'Spinners'
      : lot.style === 'pace'
        ? 'Pace'
        : lot.role === 'coach'
          ? 'Coaches'
          : `${playerRoleLabels[lot.role]}s`;

  return (
    <div className="[perspective:1100px]">
      <div
        ref={card}
        className="relative overflow-hidden rounded-sheet bg-deck shadow-[inset_0_0_0_1px_var(--color-rail-strong),0_40px_80px_-40px_rgb(0_0_0/0.9)] [transform-style:preserve-3d]"
        style={{
          backgroundImage: `radial-gradient(90% 120% at 100% 0%, ${accent ?? '#ecd5a8'}24, transparent 55%)`,
        }}
      >
        {/* The price and the clock lead the panel: they are what the whole room is watching */}
        {children && <div className="relative border-b border-rail bg-pit/40">{children}</div>}
        <div className="relative grid md:grid-cols-[clamp(11rem,19vw,15rem)_minmax(0,1fr)]">
          {/* The portrait runs the full height of the panel on tablets and up */}
          <div className="relative max-md:hidden">
            <PlayerPhoto
              name={lot.name}
              imageUrl={lot.imageUrl}
              accent={accent}
              className="absolute inset-0 size-full rounded-none shadow-none"
            />
            <span
              aria-hidden
              className="absolute inset-y-0 right-0 w-16 bg-gradient-to-r from-transparent to-deck/80"
            />
          </div>

          {/* Three bands, top to bottom: who is up, what kind of player, and their numbers */}
          <div className="@container relative flex min-w-0 flex-col gap-5 p-5 sm:p-7">
            <PlayerPhoto
              name={lot.name}
              imageUrl={lot.imageUrl}
              accent={accent}
              className="absolute top-5 right-5 size-20 sm:size-24 md:hidden"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-md:pr-28">
              <span className="tag rounded-full bg-ice px-3 py-1 font-bold text-ice-ink tabular">
                Lot {lot.lot}
              </span>
              {lot.setName && <span className="tag text-haze">{lot.setName}</span>}
              {lot.rating != null && (
                <span className="ml-auto flex items-center gap-2 max-md:hidden">
                  <span className="tag text-haze">{ratedAmong}</span>
                  <RatingBadge rating={lot.rating} className="size-10 text-h3" />
                </span>
              )}
            </div>

            <div className="min-w-0 max-md:pr-28">
              <h2
                className={cn(
                  'shout leading-[0.92] text-balance break-words',
                  // Sized by the panel, so a long surname never runs out of it
                  lot.name.split(' ').some((word) => word.length > 9)
                    ? 'text-[clamp(1.5rem,7.5cqi,2.6rem)]'
                    : 'text-[clamp(1.75rem,9cqi,3rem)]',
                )}
              >
                {lot.name}
              </h2>
              <p className="mt-2 text-body text-mist">{facts.join(' · ')}</p>
            </div>

            <div className="flex flex-col gap-3 border-y border-rail py-3.5">
              <ProfileTags
                role={lot.role}
                stats={lot.stats}
                rating={lot.rating}
                overseas={lot.overseas}
              />
              <span className="flex items-baseline gap-2">
                <span className="tag text-haze">Base</span>
                <span className="text-body font-semibold text-chalk tabular">
                  {money(lot.basePrice)}
                </span>
                {lot.rating != null && (
                  <span className="tag text-haze md:hidden">· Rated {lot.rating}</span>
                )}
              </span>
            </div>

            <CareerStats role={lot.role} stats={lot.stats} />
          </div>
        </div>
      </div>
    </div>
  );
}
