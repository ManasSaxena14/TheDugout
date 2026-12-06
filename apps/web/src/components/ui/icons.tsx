import type { SVGProps } from 'react';

// The Dugout's own symbols, drawn from the auction floor and the ground rather than a stock set.
// Same 24-unit grid, 2-unit stroke and round ends as the rest of the icons, so they sit together.
type IconProps = SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
}

// A lot tag, the card tied to every item under the hammer: a room written down in a line
export function LotTagIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 6.5h12.5L21 12l-5.5 5.5H3z" />
      <circle cx="16.5" cy="12" r="1.25" />
      <path d="M6.5 10h5M6.5 14h3.5" />
    </Icon>
  );
}

// Ragged rows of a pasted sheet drawn into one straight column
export function TidyRowsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 6.5h3M5 12h3M2.5 17.5h3" />
      <path d="m11 9 3 3-3 3" />
      <path d="M17 6.5h4.5M17 12h4.5M17 17.5h4.5" />
    </Icon>
  );
}

// A batting order: places down the side, each slot a little shorter than the one above
export function BattingOrderIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="4" cy="6" r="1" fill="currentColor" />
      <circle cx="4" cy="12" r="1" fill="currentColor" />
      <circle cx="4" cy="18" r="1" fill="currentColor" />
      <path d="M8.5 6h12M8.5 12h9M8.5 18h6" />
    </Icon>
  );
}

// Players set out on a ground, for picking the side that takes the field
export function LineupIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="2.5" width="18" height="19" rx="4" />
      <path d="M3 12h18" />
      <circle cx="12" cy="6.5" r="1" fill="currentColor" />
      <circle cx="7.5" cy="9" r="1" fill="currentColor" />
      <circle cx="16.5" cy="9" r="1" fill="currentColor" />
      <circle cx="9" cy="16" r="1" fill="currentColor" />
      <circle cx="15" cy="16" r="1" fill="currentColor" />
    </Icon>
  );
}

// A fixture bracket: four sides drawn into two ties, then one final
export function BracketIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 4.5h4.5v5H3M3 14.5h4.5v5H3" />
      <path d="M7.5 7h3v10h-3M10.5 12H15" />
      <path d="M15 8.5h6v7h-6z" />
    </Icon>
  );
}
