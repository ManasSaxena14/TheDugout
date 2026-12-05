import type { AuctionStatus } from '@leagueforge/shared';
import { cn } from '../../lib/cn';

const statusStyles: Record<AuctionStatus, string> = {
  draft: 'bg-stand text-mist shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
  ready: 'bg-paddle text-paddle-ink',
  live: 'bg-ice text-ice-ink',
  paused: 'bg-chalk text-void',
  completed: 'bg-tier text-haze',
};

export function StatusPill({ status, className }: { status: AuctionStatus; className?: string }) {
  return (
    <span
      className={cn(
        'tag inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-bold',
        statusStyles[status],
        className,
      )}
    >
      {status === 'live' && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
      {status}
    </span>
  );
}
