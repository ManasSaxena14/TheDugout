import type { OwnerHint } from '@leagueforge/shared';
import { useQuery } from '@tanstack/react-query';
import { EyeOff } from 'lucide-react';
import { api } from '../../lib/api';
import { auctionPath } from '../../lib/auctions';
import { useMoney } from '../../lib/money';

// A private note beside an owner's paddle about the player under the hammer: whether they fill a
// gap in the squad, and what the purse allows. The server only answers the team's own owner.
export function ScoutNote({
  orgId,
  auctionId,
  franchiseId,
  playerId,
  squadSize,
}: {
  orgId: string;
  auctionId: string;
  franchiseId: string;
  playerId: string;
  // A purchase changes the advice, so the note is asked for again
  squadSize: number;
}) {
  const { format: money } = useMoney();
  const note = useQuery({
    queryKey: ['hint', orgId, auctionId, franchiseId, playerId, squadSize],
    queryFn: async () =>
      (
        await api<{ hint: OwnerHint }>(
          'GET',
          `${auctionPath(orgId, auctionId)}/franchises/${franchiseId}/hint?playerId=${playerId}`,
        )
      ).hint,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  if (note.isError) return null;
  return (
    <section
      aria-label="Private note for your team"
      aria-busy={note.isPending}
      className="flex flex-col gap-2 rounded-control bg-ice/[0.06] p-3 shadow-[inset_0_0_0_1px_rgb(236_213_168/0.22)]"
    >
      <p className="flex items-center gap-1.5 text-caption font-semibold text-ice">
        <EyeOff aria-hidden className="size-3.5" />
        Only you see this
      </p>
      {note.isPending ? (
        <span className="flex flex-col gap-1.5" aria-hidden>
          <span className="shimmer h-3 w-full rounded-full bg-stand" />
          <span className="shimmer h-3 w-2/3 rounded-full bg-stand" />
        </span>
      ) : (
        <>
          <p
            key={note.data.playerId}
            className="text-small text-chalk motion-safe:animate-[fade-in_200ms_var(--ease-snap)]"
          >
            {note.data.text}
          </p>
          <p className="text-caption text-haze tabular">
            {note.data.facts.limit !== null && (
              <>
                Stop at{' '}
                <span className="font-semibold text-ice">{money(note.data.facts.limit)}</span>{' '}
                ·{' '}
              </>
            )}
            {money(note.data.facts.purse)} left · {note.data.facts.spotsLeft} places
          </p>
        </>
      )}
    </section>
  );
}
