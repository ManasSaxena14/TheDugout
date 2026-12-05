import { formatMoney } from '@leagueforge/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { Crest } from '../ui/Crest';
import { PlayerPhoto } from '../ui/PlayerPhoto';
import type { ReelEntry, Sale } from './showcase';

// The running order beside the live card, as an auctioneer's board would show it: lots already
// sold with their price and buyer, the lot on the block, and who comes next. The row slides to
// keep the current lot in view, so it only moves when the auction does.
export function OrderOfPlay({
  reel,
  current,
  sales,
  className,
}: {
  reel: ReelEntry[];
  current: number;
  sales: Record<number, Sale>;
  className?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLOListElement>(null);
  const [offset, setOffset] = useState(0);

  useLayoutEffect(() => {
    const frame = viewport.current;
    const list = track.current;
    if (!frame || !list) return;
    const place = () => {
      // The lot just sold stays in view on the left of the one on the block, when there is room
      const chip = (list.children[0] as HTMLElement | undefined)?.offsetWidth ?? 0;
      const lead = frame.clientWidth >= chip * 2 ? 1 : 0;
      const anchor = list.children[Math.max(0, current - lead)] as HTMLElement | undefined;
      const furthest = Math.max(0, list.scrollWidth - frame.clientWidth);
      setOffset(Math.min(anchor?.offsetLeft ?? 0, furthest));
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [current, reel.length]);

  if (reel.length < 2) return null;

  return (
    <section aria-labelledby="order-of-play" className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="order-of-play" className="tag text-haze">
          Order of play
        </h2>
        <p className="text-small text-haze tabular">
          Lot {String(current + 1).padStart(2, '0')} of {String(reel.length).padStart(2, '0')}
        </p>
      </div>
      <div
        ref={viewport}
        className="overflow-hidden [mask-image:linear-gradient(to_right,black_calc(100%-4rem),transparent)]"
      >
        <ol
          ref={track}
          className="flex w-max gap-2 transition-transform duration-500 ease-snap motion-reduce:transition-none"
          style={{ transform: `translateX(${-offset}px)` }}
        >
          {reel.map(({ player, league }, index) => {
            const sale = sales[index];
            const live = index === current;
            return (
              <li
                key={`${league.id}-${player.name}`}
                aria-current={live ? 'step' : undefined}
                className={cn(
                  'flex w-[15.5rem] shrink-0 items-center gap-3 rounded-card p-3 transition-[background-color,box-shadow] duration-300 sm:w-[17rem]',
                  live
                    ? 'bg-paddle/10 shadow-[inset_0_0_0_2px_var(--color-paddle)]'
                    : 'bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)]',
                )}
              >
                <span className="w-5 shrink-0 text-small text-haze tabular">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <PlayerPhoto
                  name={player.name}
                  imageUrl={player.imageUrl}
                  accent={league.featured?.accent}
                  className="size-11 rounded-[28%]"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-chalk">{player.name}</p>
                  {sale ? (
                    <p className="flex min-w-0 items-center gap-1.5 text-small text-mist">
                      <span className="shrink-0 tabular">
                        Sold {formatMoney(sale.price, league.currency)}
                      </span>
                      <Crest franchise={sale.team} className="size-4 shrink-0" />
                      <span className="truncate">{sale.team.code}</span>
                    </p>
                  ) : live ? (
                    <p className="flex items-center gap-1.5 text-small text-paddle">
                      <span aria-hidden className="relative flex size-1.5">
                        <span className="absolute inset-0 rounded-full bg-paddle motion-safe:animate-ping" />
                        <span className="relative size-1.5 rounded-full bg-paddle" />
                      </span>
                      On the block
                    </p>
                  ) : (
                    <p className="truncate text-small text-haze">{league.name}</p>
                  )}
                </div>
                <span className="shrink-0 font-semibold text-mist tabular">{player.rating}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
