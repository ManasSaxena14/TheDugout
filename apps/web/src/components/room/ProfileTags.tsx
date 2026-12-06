import type { PlayerRole, PlayerStats } from '@thedugout/shared';
import { cn } from '../../lib/cn';
import { profileTags } from '../../lib/player-profile';

// The pool's own tiers read as filled chips, so a marquee name stands out from a style tag
const tier = new Set(['Icon', 'Marquee', 'Star']);

export function ProfileTags({
  role,
  stats,
  rating,
  overseas,
  limit = 6,
  className,
}: {
  role: PlayerRole;
  stats: PlayerStats | null;
  rating?: number | null;
  overseas?: boolean;
  limit?: number;
  className?: string;
}) {
  const tags = profileTags(role, stats, { rating, overseas });
  // Tiers lead, whatever order the record produced them in
  const ordered = [...tags.filter((tag) => tier.has(tag)), ...tags.filter((tag) => !tier.has(tag))];
  const shown = ordered.slice(0, limit);
  if (shown.length === 0) return null;
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)} aria-label="Player type">
      {shown.map((tag) => (
        <li
          key={tag}
          className={cn(
            'tag rounded-full px-2.5 py-1 whitespace-nowrap',
            tier.has(tag)
              ? 'bg-ice font-bold text-ice-ink'
              : 'text-ice shadow-[inset_0_0_0_1px_rgb(236_213_168/0.3)]',
          )}
        >
          {tag}
        </li>
      ))}
    </ul>
  );
}
