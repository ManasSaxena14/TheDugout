import {
  type MatchSide,
  type MatchSummary,
  tournamentFormatLabels,
  type TournamentDetail,
  type TournamentTeam,
} from '@thedugout/shared';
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
import { defaultPlan, tournamentKey, useMatchFeed } from '../../lib/tournament';
import { MatchStatusLabel } from '../../components/tournament/MatchStatusLabel';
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
    // Scores move while matches are being played. The live feed refreshes it at once; this only catches up if that link is down
    refetchInterval: (query) => (query.state.data?.status === 'live' ? 15_000 : false),
  });
  useMatchFeed(orgId, auction.id, auction.tournament !== null);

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

      {data.table.length > 0 ? (
        <PointsTable data={data} teams={teams} />
      ) : (
        data.teams.length > 0 && (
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
        )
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
  // A league is won at the top of the table; anything with a final, by its winner
  const last = data.matches.at(-1);
  const winnerId =
    data.plan.format === 'league' ? data.table[0]?.franchiseId : last?.result?.winnerId;
  const winner = winnerId ? teams.get(winnerId) : undefined;
  if (!winner) return null;
  return (
    <p className="flex items-center gap-3 rounded-card bg-ice/10 px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-ice-deep)]">
      <Trophy aria-hidden className="size-5 text-ice" />
      <Crest franchise={winner} className="size-8" />
      <span className="font-semibold">{winner.name} are champions</span>
    </p>
  );
}

// The league table. In a league with playoffs, a rule under the last place that goes through.
function PointsTable({
  data,
  teams,
}: {
  data: TournamentDetail;
  teams: Map<string, TournamentTeam>;
}) {
  const cut =
    data.plan.format === 'league_knockout'
      ? data.teams.length >= 4
        ? data.plan.playoffTeams
        : 2
      : 0;
  const shared = data.sport === 'football' ? 'D' : 'T';
  return (
    <section aria-labelledby="points-table" className="flex max-w-3xl flex-col gap-3">
      <h3 id="points-table" className="shout text-h3">
        Points table
      </h3>
      <div className="overflow-x-auto rounded-card bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)]">
        <table className="w-full min-w-[22rem] text-small tabular">
          <thead className="text-caption text-haze">
            <tr>
              <th scope="col" className="w-10 py-2.5 pl-4 text-left font-semibold">
                #
              </th>
              <th scope="col" className="py-2.5 text-left font-semibold">
                Team
              </th>
              {[
                ['P', 'Played'],
                ['W', 'Won'],
                ['L', 'Lost'],
                [shared, data.sport === 'football' ? 'Drawn' : 'Tied or no result'],
              ].map(([short, long]) => (
                <th key={short} scope="col" className="w-10 py-2.5 text-right font-semibold">
                  <abbr title={long} className="no-underline">
                    {short}
                  </abbr>
                </th>
              ))}
              <th scope="col" className="w-14 py-2.5 pr-4 text-right font-semibold">
                <abbr title="Points" className="no-underline">
                  Pts
                </abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.table.map((row, index) => {
              const team = teams.get(row.franchiseId);
              return (
                <tr
                  key={row.franchiseId}
                  className={cn(
                    'shadow-[inset_0_1px_0_var(--color-rail)]',
                    index === cut && 'shadow-[inset_0_1px_0_var(--color-ice-deep)]',
                  )}
                >
                  <td className={cn('py-2.5 pl-4', index < cut ? 'text-ice' : 'text-haze')}>
                    {index + 1}
                  </td>
                  <td className="py-2.5">
                    <span className="flex min-w-0 items-center gap-2.5">
                      {team && <Crest franchise={team} className="size-6" />}
                      <span className="truncate font-semibold">{team?.name ?? 'Team'}</span>
                    </span>
                  </td>
                  <td className="py-2.5 text-right text-mist">{row.played}</td>
                  <td className="py-2.5 text-right text-mist">{row.won}</td>
                  <td className="py-2.5 text-right text-mist">{row.lost}</td>
                  <td className="py-2.5 text-right text-mist">{row.shared}</td>
                  <td className="py-2.5 pr-4 text-right font-semibold text-chalk">{row.points}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {cut > 0 && (
        <p className="text-caption text-haze">
          The top {cut} go through to the {cut === 2 ? 'final' : 'semi-finals'}.
        </p>
      )}
    </section>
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
        match.status === 'live' &&
          'shadow-[inset_0_0_0_1px_var(--color-ice-deep)] hover:shadow-[inset_0_0_0_1px_var(--color-ice)]',
      )}
    >
      <span className="flex items-center justify-between text-caption text-haze tabular">
        <span>
          Match {match.number}
          {match.stage === 'playoff' ? ` · ${match.roundLabel}` : ''}
        </span>
        <MatchStatusLabel match={match} />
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
  // Once there is a winner, the loser steps back rather than the winner lighting up
  const lost = Boolean(won && team && won !== team.franchiseId);
  return (
    <span className={cn('flex items-center gap-3', lost && 'opacity-55')}>
      {team ? (
        <Crest franchise={team} className="size-8" />
      ) : (
        <span className="size-8 shrink-0 rounded-[30%] bg-stand" aria-hidden />
      )}
      <span className={cn('min-w-0 truncate', team ? 'font-semibold text-chalk' : 'text-haze')}>
        {side.label}
      </span>
      {won && team && won === team.franchiseId && (
        <Trophy aria-label="Winner" className="ml-auto size-4 shrink-0 text-ice" />
      )}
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
