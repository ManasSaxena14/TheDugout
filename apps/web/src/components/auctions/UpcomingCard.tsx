import type { UpcomingAuction } from '@leagueforge/shared';
import { Lock } from 'lucide-react';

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
