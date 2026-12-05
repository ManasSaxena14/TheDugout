import { cn } from '../../lib/cn';

// The D laid on its flat side becomes the dugout: a dome on the touchline with the long opening
// the team watches from. One solid shape with one cut, so it holds at favicon size and in one
// colour. Kept in step with public/favicon.svg.
const LOGO_PATH =
  'M4 50a28 28 0 0 1 56 0z M16 37.5a3 3 0 0 1 3-3h26a3 3 0 0 1 0 6h-26a3 3 0 0 1-3-3z';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="3 21 58 30"
      aria-hidden
      className={cn('h-[0.9em] w-[1.74em] shrink-0', className)}
    >
      <path d={LOGO_PATH} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

// Mark, then the name set wide in capitals with the article stepped down, like a stadium sign
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center gap-[0.55em] leading-none text-chalk', className)}
    >
      <LogoMark className="text-paddle" />
      <span className="flex items-baseline gap-[0.3em] font-display uppercase [font-stretch:125%]">
        <span className="text-[0.62em] font-semibold tracking-[0.08em] text-mist">The</span>
        <span className="font-extrabold tracking-[0.02em]">Dugout</span>
      </span>
    </span>
  );
}
