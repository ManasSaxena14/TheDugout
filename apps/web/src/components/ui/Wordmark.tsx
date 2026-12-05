import { cn } from '../../lib/cn';

// A bid paddle raised mid-auction, with D on its face: the dugout every team starts from. The letters
// are drawn as shapes so the mark reads the same without the display font, as in the favicon.
// Hovering a link that holds it lifts the paddle a little further. Kept in step with
// public/favicon.svg.
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn('size-[1.5em] shrink-0', className)}>
      <rect width="64" height="64" rx="16" fill="var(--color-paddle)" />
      <g className="origin-[32px_56px] rotate-[14deg] transition-transform duration-200 ease-spring group-hover/logo:rotate-[4deg] motion-reduce:transition-none">
        <rect x="29" y="38" width="6" height="20" rx="3" fill="var(--color-paddle-ink)" />
        <circle cx="32" cy="25" r="17" fill="var(--color-paddle-ink)" />
        <g fill="none" stroke="var(--color-paddle)" strokeWidth="4.4">
          <path d="M26 17.5v14h4.5a7 7 0 0 0 0-14z" />
        </g>
      </g>
    </svg>
  );
}

// The mark, then the name, with Dugout in the accent
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'group/logo shout inline-flex items-center gap-[0.5em] leading-none tracking-[-0.01em]',
        className,
      )}
    >
      <LogoMark />
      <span>
        The <span className="text-paddle">Dugout</span>
      </span>
    </span>
  );
}
