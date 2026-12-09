import { cn } from '../../lib/cn';
import { MARK_BOWL, MARK_STEM, MARK_VIEWBOX } from '../../lib/brand';

// The split D. A capital D cut once, top to bottom, into its upright and its bowl: the line is
// the hammer falling, the moment a bid becomes a sale. Two plain shapes, so it holds at favicon
// size and in a single colour. The upright takes the text colour and the bowl the paddle red;
// `mono` sets both in the text colour. Kept in step with public/favicon.svg.
export function LogoMark({ className, mono = false }: { className?: string; mono?: boolean }) {
  return (
    <svg viewBox={MARK_VIEWBOX} aria-hidden className={cn('h-[1.1em] w-auto shrink-0', className)}>
      <path d={MARK_STEM} fill="currentColor" />
      <path d={MARK_BOWL} fill={mono ? 'currentColor' : 'var(--color-paddle)'} />
    </svg>
  );
}

// The mark, then the name in capitals set with open tracking, both words at one size so the
// lockup reads as one line. The trailing tracking is taken back so the name sits centred.
export function Wordmark({ className, mono = false }: { className?: string; mono?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-[0.6em] leading-none text-chalk', className)}>
      <LogoMark mono={mono} />
      <span className="-mr-[0.16em] font-display text-[0.86em] font-semibold tracking-[0.16em] whitespace-nowrap uppercase">
        The Dugout
      </span>
    </span>
  );
}
