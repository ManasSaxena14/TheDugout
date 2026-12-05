import { type Sport, sportLabels } from '@leagueforge/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';

export type SportChoice = Sport | 'all';

// A row of sports to narrow the featured auctions, with the same sliding pill as the page tabs
export function SportFilter({
  sports,
  counts,
  value,
  onChange,
}: {
  sports: Sport[];
  counts: Record<SportChoice, number>;
  value: SportChoice;
  onChange: (value: SportChoice) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; width: number; ready: boolean } | null>(null);

  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const measure = () => {
      const active = element.querySelector<HTMLElement>('[aria-pressed="true"]');
      setPill((previous) =>
        active
          ? { x: active.offsetLeft, width: active.offsetWidth, ready: previous !== null }
          : null,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value, sports.length]);

  const choices: SportChoice[] = ['all', ...sports];
  return (
    <div
      ref={bar}
      role="group"
      aria-label="Filter by sport"
      className="relative flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-deck p-1.5 shadow-[inset_0_0_0_1px_var(--color-rail)] [scrollbar-width:none]"
    >
      {pill && (
        <span
          aria-hidden
          className={cn(
            'absolute top-1.5 bottom-1.5 left-0 rounded-full bg-chalk',
            pill.ready &&
              'transition-[transform,translate,scale,rotate,width] duration-[380ms] ease-[cubic-bezier(0.34,1.3,0.64,1)]',
          )}
          style={{ width: pill.width, transform: `translateX(${pill.x}px)` }}
        />
      )}
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={value === choice}
          onClick={() => onChange(choice)}
          className={cn(
            'relative z-10 flex h-10 items-center gap-2 rounded-full px-4 text-small font-bold whitespace-nowrap transition-colors duration-200 ease-snap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle',
            value === choice ? 'text-void' : 'text-mist hover:text-chalk',
          )}
        >
          {choice === 'all' ? 'All' : sportLabels[choice]}
          <span
            className={cn('text-caption tabular', value === choice ? 'text-void/60' : 'text-smoke')}
          >
            {counts[choice]}
          </span>
        </button>
      ))}
    </div>
  );
}
