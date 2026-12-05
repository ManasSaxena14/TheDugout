import {
  type MatchSide,
  type MatchSummary,
  tournamentFormatLabels,
  type TournamentDetail,
  type TournamentTeam,
} from '@leagueforge/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MapPin, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { TournamentChoice } from '../../components/auctions/TournamentChoice';
import { Button } from '../../components/ui/Button';
import { Crest } from '../../components/ui/Crest';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { api, ApiError } from '../../lib/api';
import { auctionPath, useAuctionContext } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { keys } from '../../lib/query';
import { defaultPlan, tournamentKey } from '../../lib/tournament';
import { MatchState } from '../../components/tournament/MatchState';
import { useTitle } from '../../lib/useTitle';

// The tournament the auction's teams play: who plays whom, in what order, and how it went.
// Anyone in the league can follow it; only the host opens a match to score it.
export function TournamentPage() {
  const { orgId, auction, canManage } = useAuctionContext();
  useTitle(`${auction.name} tournament`);
  const path = `${auctionPath(orgId, auction.id)}/tournament`;
  const tournament = useQuery({
    queryKey: tournamentKey(orgId, auction.id),
    queryFn: async () => (await api<{ tournament: TournamentDetail }>('GET', path)).tournament,
    enabled: auction.tournament !== null,
    // Scores move while matches are being played
    refetchInterval: (query) => (query.state.data?.status === 'live' ? 5000 : false),
  });

  if (auction.tournament === null) {
    return canManage ? (
      <AddTournament path={path} />
    ) : (
      <Notice>This auction has no tournament.</Notice>
    );
  }
  if (tournament.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading the fixtures…
      </p>
    );
  }
  if (tournament.isError) return <Notice tone="danger">Could not load the tournament.</Notice>;

  const data = tournament.data;
  const teams = new Map(data.teams.map((team) => [team.franchiseId, team]));
  const rounds = [...new Set(data.matches.map((match) => match.round))].map((round) => {
    const inRound = data.matches.filter((match) => match.round === round);
    const stage = inRound[0]?.stage;
    return {
      round,
      title:
        stage === 'league' ? `Round ${round}` : (inRound[0]?.roundLabel.replace(/ \d+$/, '') ?? ''),
      matches: inRound,
    };
  });
  const played = data.matches.filter((match) => match.status === 'completed').length;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="tag text-ice">{tournamentFormatLabels[data.plan.format]}</p>
          <h2 className="shout mt-1 text-h2">Tournament</h2>
          <p className="mt-1 text-body text-haze tabular">
            {data.matches.length === 0
              ? `${data.teams.length} teams`
              : `${data.teams.length} teams · ${played} of ${data.matches.length} matches played`}
            {data.plan.length.overs ? ` · ${data.plan.length.overs} overs a side` : ''}
            {data.plan.length.halfMinutes ? ` · ${data.plan.length.halfMinutes} minute halves` : ''}
          </p>
        </div>
        {data.status === 'completed' && <Champion data={data} teams={teams} />}
      </header>

      {data.waitingFor && <Notice>{data.waitingFor}</Notice>}

      {data.teams.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Teams">
          {data.teams.map((team) => (
            <li
              key={team.franchiseId}
              className="flex items-center gap-2 rounded-full bg-deck py-1 pr-3 pl-1 shadow-[inset_0_0_0_1px_var(--color-rail)]"
            >
              <Crest franchise={team} className="size-7" />
              <span className="text-small font-semibold">{team.name}</span>
            </li>
          ))}
        </ul>
      )}

      {rounds.map(({ round, title, matches }) => (
        <section key={round} aria-labelledby={`round-${round}`} className="flex flex-col gap-3">
          <h3 id={`round-${round}`} className="shout text-h3">
            {title}
          </h3>
          <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {matches.map((match) => (
              <li key={match.id}>
                <MatchCard match={match} teams={teams} />
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function Champion({ data, teams }: { data: TournamentDetail; teams: Map<string, TournamentTeam> }) {
  const last = data.matches.at(-1);
  const winner = last?.result?.winnerId ? teams.get(last.result.winnerId) : undefined;
  if (!winner) return null;
  return (
    <p className="flex items-center gap-3 rounded-card bg-paddle/10 px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-paddle)]">
      <Trophy aria-hidden className="size-5 text-paddle" />
      <Crest franchise={winner} className="size-8" />
      <span className="font-semibold">{winner.name} are champions</span>
    </p>
  );
}

function MatchCard({ match, teams }: { match: MatchSummary; teams: Map<string, TournamentTeam> }) {
  const when = match.scheduledAt
    ? new Intl.DateTimeFormat(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(match.scheduledAt))
    : null;
  return (
    <Link
      to={`matches/${match.id}`}
      className={cn(
        'flex flex-col gap-3 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)]',
        'transition-[box-shadow,transform,translate,scale,rotate] duration-150 ease-snap hover:shadow-[inset_0_0_0_1px_var(--color-rail-strong)] active:scale-[0.99]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle',
        match.status === 'live' && 'shadow-[inset_0_0_0_2px_var(--color-paddle)]',
      )}
    >
      <span className="flex items-center justify-between text-caption text-haze tabular">
        <span>
          Match {match.number}
          {match.stage === 'playoff' ? ` · ${match.roundLabel}` : ''}
        </span>
        <MatchState match={match} />
      </span>
      <Side side={match.home} teams={teams} won={match.result?.winnerId} />
      <Side side={match.away} teams={teams} won={match.result?.winnerId} />
      {match.result ? (
        <p className="text-small text-mist">{match.result.summary}</p>
      ) : (
        (when || match.venue) && (
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-small text-haze">
            {when && (
              <span className="flex items-center gap-1">
                <CalendarClock aria-hidden className="size-3.5" />
                {when}
              </span>
            )}
            {match.venue && (
              <span className="flex items-center gap-1">
                <MapPin aria-hidden className="size-3.5" />
                {match.venue}
              </span>
            )}
          </p>
        )
      )}
    </Link>
  );
}

function Side({
  side,
  teams,
  won,
}: {
  side: MatchSide;
  teams: Map<string, TournamentTeam>;
  won: string | null | undefined;
}) {
  const team = side.franchiseId ? teams.get(side.franchiseId) : undefined;
  return (
    <span className="flex items-center gap-3">
      {team ? (
        <Crest franchise={team} className="size-8" />
      ) : (
        <span className="size-8 shrink-0 rounded-[30%] bg-stand" aria-hidden />
      )}
      <span
        className={cn(
          'min-w-0 truncate',
          team ? 'font-semibold text-chalk' : 'text-haze',
          won && team && won === team.franchiseId && 'text-paddle',
        )}
      >
        {side.label}
      </span>
    </span>
  );
}

// For an auction created without a tournament: the host can still add one
function AddTournament({ path }: { path: string }) {
  const { orgId, auction } = useAuctionContext();
  const queryClient = useQueryClient();
  const [plan, setPlan] = useState(() => defaultPlan(auction.sport));
  const add = useMutation({
    mutationFn: () => api('POST', path, plan),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.auction(orgId, auction.id) }),
  });
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <div>
        <h2 className="shout text-h2">Play a tournament</h2>
        <p className="mt-1 text-body text-haze">
          The teams from this auction can play it out, with you scoring every match live.
        </p>
      </div>
      <TournamentChoice
        hideKind
        kind="tournament"
        onKind={() => undefined}
        plan={plan}
        onPlan={setPlan}
        sport={auction.sport}
      />
      {add.error && (
        <Notice tone="danger">
          {add.error instanceof ApiError ? add.error.message : 'Could not add the tournament'}
        </Notice>
      )}
      <Button
        className="w-fit"
        loading={add.isPending}
        onClick={() => add.mutate()}
        icon={<Trophy className="size-4" aria-hidden />}
      >
        Add the tournament
      </Button>
    </div>
  );
}
