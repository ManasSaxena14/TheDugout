import type { MatchSummary } from '@leagueforge/shared';

// Where a match stands, in a word; a live match pulses
export function MatchState({ match }: { match: MatchSummary }) {
  if (match.status === 'live') {
    return (
      <span className="flex items-center gap-1.5 font-semibold text-paddle">
        <span className="size-2 rounded-full bg-paddle motion-safe:animate-pulse" aria-hidden />
        Live
      </span>
    );
  }
  if (match.status === 'completed') return <span>Result</span>;
  if (match.status === 'abandoned') return <span>Abandoned</span>;
  return <span>Upcoming</span>;
}
