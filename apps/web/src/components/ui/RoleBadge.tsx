import { type Role, roleLabels } from '@thedugout/shared/roles';
import { cn } from '../../lib/cn';

// Each role is a sticker: owners shout in paddle, organisers in ice, the rest stay quieter
const tone: Record<Role, string> = {
  owner: 'bg-paddle text-paddle-ink',
  organiser: 'bg-ice text-ice-ink',
  auctioneer: 'bg-chalk text-void',
  team_owner: 'bg-tier text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
  viewer: 'text-mist shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
};

// `inverse` is for stickers that sit on a paddle or ice surface, where the role colours would vanish
export function RoleBadge({
  role,
  inverse = false,
  className,
}: {
  role: Role;
  inverse?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'tag inline-flex h-7 items-center rounded-full px-3 font-bold whitespace-nowrap',
        inverse ? 'bg-void text-chalk' : tone[role],
        className,
      )}
    >
      {roleLabels[role]}
    </span>
  );
}
