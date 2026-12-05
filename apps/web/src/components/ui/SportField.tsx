import type { Sport } from '@leagueforge/shared';
import { cn } from '../../lib/cn';

// The markings of each sport's playing area, seen from above in thin lines: a cricket ground, a
// football pitch, a kabaddi mat, a basketball half court and a wrestling ring. Drawn in
// currentColor so a card can tint them with its league's colour.
const fields: Record<Sport, React.ReactNode> = {
  cricket: (
    <>
      <ellipse cx="200" cy="150" rx="190" ry="140" />
      <ellipse cx="200" cy="150" rx="105" ry="78" strokeDasharray="4 6" />
      <rect x="188" y="112" width="24" height="76" rx="2" />
      <line x1="182" y1="122" x2="218" y2="122" />
      <line x1="182" y1="178" x2="218" y2="178" />
      <line x1="194" y1="116" x2="206" y2="116" />
      <line x1="194" y1="184" x2="206" y2="184" />
    </>
  ),
  football: (
    <>
      <rect x="10" y="20" width="380" height="260" rx="2" />
      <line x1="200" y1="20" x2="200" y2="280" />
      <circle cx="200" cy="150" r="44" />
      <circle cx="200" cy="150" r="2.5" fill="currentColor" />
      <rect x="10" y="85" width="62" height="130" />
      <rect x="10" y="118" width="22" height="64" />
      <path d="M72 124a30 30 0 0 1 0 52" />
      <rect x="328" y="85" width="62" height="130" />
      <rect x="368" y="118" width="22" height="64" />
      <path d="M328 124a30 30 0 0 0 0 52" />
    </>
  ),
  kabaddi: (
    <>
      <rect x="20" y="40" width="360" height="220" rx="2" />
      <line x1="200" y1="40" x2="200" y2="260" strokeWidth="2.5" />
      <line x1="138" y1="40" x2="138" y2="260" />
      <line x1="262" y1="40" x2="262" y2="260" />
      <line x1="108" y1="40" x2="108" y2="260" strokeDasharray="5 6" />
      <line x1="292" y1="40" x2="292" y2="260" strokeDasharray="5 6" />
      <line x1="20" y1="62" x2="380" y2="62" />
      <line x1="20" y1="238" x2="380" y2="238" />
    </>
  ),
  basketball: (
    <>
      <rect x="20" y="20" width="360" height="260" rx="2" />
      <rect x="140" y="20" width="120" height="120" />
      <circle cx="200" cy="140" r="40" />
      <circle cx="200" cy="44" r="8" />
      <line x1="178" y1="34" x2="222" y2="34" strokeWidth="2.5" />
      <path d="M48 20v52a152 152 0 0 0 304 0V20" />
      <path d="M160 280a40 40 0 0 1 80 0" />
    </>
  ),
  wrestling: (
    <>
      <rect x="70" y="20" width="260" height="260" rx="6" />
      <rect x="88" y="38" width="224" height="224" />
      <rect x="98" y="48" width="204" height="204" />
      <rect x="108" y="58" width="184" height="184" />
      {[
        [88, 38],
        [312, 38],
        [88, 262],
        [312, 262],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="7" fill="currentColor" />
      ))}
      <circle cx="200" cy="150" r="34" strokeDasharray="4 6" />
    </>
  ),
};

export function SportField({ sport, className }: { sport: Sport; className?: string }) {
  return (
    <svg
      viewBox="0 0 400 300"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      className={cn('pointer-events-none', className)}
    >
      {fields[sport]}
    </svg>
  );
}
