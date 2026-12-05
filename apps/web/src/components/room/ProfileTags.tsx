import type { PlayerRole, PlayerStats } from '@hammerxi/shared';
import { cn } from '../../lib/cn';
import { profileTags } from '../../lib/profile';

export function ProfileTags({
  role,
  stats,
  className,
}: {
  role: PlayerRole;
  stats: PlayerStats | null;
  className?: string;
}) {
  // Three at most: the panel names the kind of player, it does not list every honour
  const tags = profileTags(role, stats).slice(0, 3);
  if (tags.length === 0) return null;
  return (
    <ul className={cn('flex flex-wrap gap-2', className)} aria-label="Player type">
      {tags.map((tag) => (
        <li
          key={tag}
          className="tag rounded-full px-2.5 py-1 text-ice shadow-[inset_0_0_0_1px_rgb(236_213_168/0.3)]"
        >
          {tag}
        </li>
      ))}
    </ul>
  );
}
