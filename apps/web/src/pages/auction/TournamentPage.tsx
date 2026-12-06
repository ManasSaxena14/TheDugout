import {
  type FormMark,
  type MatchSide,
  type MatchSummary,
  type Sport,
  type StandingRow,
  tournamentFormatLabels,
  type TournamentDetail,
  type TournamentTeam,
} from '@thedugout/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MapPin, Trophy } from 'lucide-react';
import { type ReactNode, useState } from 'react';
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
import { sideScore, tieBreak } from '../../lib/match-result';
import { defaultPlan, tournamentKey, useMatchFeed } from '../../lib/tournament';
import { MatchStatusLabel } from '../../components/tournament/MatchStatusLabel';
import { useTitle } from '../../lib/useTitle';
import { ShareCardButton } from '../../components/ui/ShareCard';
import { tableCard } from '../../lib/share-cards';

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
            {data.teams.length === 1 ? '1 team' : `${data.teams.length} teams`}
            {data.matches.length > 0 &&
              ` · ${played} of ${data.matches.length} ${data.matches.length === 1 ? 'match' : 'matches'} played`}
            {data.plan.length.overs
              ? ` · ${data.plan.length.overs} ${data.plan.length.overs === 1 ? 'over' : 'overs'} a side`
              : ''}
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

interface Column {
  short: string;
  long: string;
  value: (row: StandingRow) => ReactNode;
  // Kept on a phone; the rest appear from 640px
  phone?: boolean;
}

const count = (key: 'played' | 'won' | 'lost' | 'shared') => (row: StandingRow) => row[key];

// The columns each sport's tables carry in real life, before the points
function columnsFor(sport: Sport): Column[] {
  const played: Column = { short: 'P', long: 'Played', value: count('played'), phone: true };
  const won: Column = { short: 'W', long: 'Won', value: count('won') };
  const lost: Column = { short: 'L', long: 'Lost', value: count('lost') };
  const difference = (short: string, long: string): Column => ({
    short,
    long,
    value: (row) => tieBreak(sport, row),
    phone: true,
  });
  switch (sport) {
    case 'football':
      return [
        played,
        won,
        { short: 'D', long: 'Drawn', value: count('shared') },
        lost,
        { short: 'GF', long: 'Goals for', value: (row) => row.scored },
        { short: 'GA', long: 'Goals against', value: (row) => row.conceded },
        difference('GD', 'Goal difference'),
      ];
    case 'kabaddi':
      return [
        played,
        { ...won, phone: true },
        lost,
        { short: 'T', long: 'Tied', value: count('shared') },
        difference('SD', 'Score difference'),
      ];
    case 'cricket':
      return [
        played,
        { ...won, phone: true },
        lost,
        { short: 'T', long: 'Tied', value: (row) => row.shared - row.noResult },
        { short: 'NR', long: 'No result', value: (row) => row.noResult },
        difference('NRR', 'Net run rate'),
      ];
    case 'basketball':
      return [played, { ...won, phone: true }, lost, difference('+/−', 'Points difference')];
    default:
      return [played, { ...won, phone: true }, lost];
  }
}

// How each sport splits teams level on points
const tieBreakNote: Record<Sport, string> = {
  cricket:
    'Two points for a win, one for a tie or no result. Level on points, teams are split by wins, then net run rate; a side bowled out counts its full overs.',
  football:
    'Three points for a win, one for a draw. Level on points, teams are split by goal difference, then goals scored, then the result between them.',
  kabaddi:
    'Five points for a win, three for a tie, and one for losing by seven points or fewer. Level on points, teams are split by score difference, then points scored.',
  basketball:
    'Two points for a win. Level on points, teams are split by points difference, then points scored.',
  wrestling: 'Two points for a win. Level on points, teams are split by the result between them.',
};

const formTone: Record<FormMark, string> = {
  W: 'bg-flash text-void',
  L: 'bg-paddle text-paddle-ink',
  S: 'bg-mist/70 text-void',
  N: 'bg-stand text-haze shadow-[inset_0_0_0_1px_var(--color-rail)]',
};

function Form({ marks, sport }: { marks: FormMark[]; sport: Sport }) {
  const words: Record<FormMark, [string, string]> = {
    W: ['W', 'Won'],
    L: ['L', 'Lost'],
    S: sport === 'football' ? ['D', 'Drawn'] : ['T', 'Tied'],
    N: ['–', 'No result'],
  };
  if (marks.length === 0) return <span className="text-haze">–</span>;
  return (
    <span
      className="inline-flex gap-1"
      aria-label={`Last ${marks.length}, oldest first: ${marks.map((m) => words[m][1]).join(', ')}`}
    >
      {marks.map((mark, index) => (
        <span
          key={index}
          aria-hidden
          className={cn(
            'grid size-5 place-items-center rounded-[5px] text-[0.625rem] leading-none font-bold',
            formTone[mark],
          )}
        >
          {words[mark][0]}
        </span>
      ))}
    </span>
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
  const columns = columnsFor(data.sport);
  // Rows from a server that predates the form guide have none
  const showForm = data.table.some((row) => (row.form ?? []).length > 0);
  return (
    <section aria-labelledby="points-table" className="flex max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="points-table" className="shout text-h3">
          Points table
        </h3>
        {data.table.some((row) => row.played > 0) && (
          <ShareCardButton
            label="Share the table"
            build={() => ({
              spec: tableCard(data),
              message: `${data.name}: the points table`,
            })}
          />
        )}
      </div>
      <div className="overflow-hidden rounded-card bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)]">
        <table className="w-full table-fixed text-small tabular">
          <caption className="sr-only">
            Points table, best first. {tieBreakNote[data.sport]}
          </caption>
          <thead className="text-caption text-haze">
            <tr>
              <th scope="col" className="w-9 py-2.5 pl-4 text-left font-semibold sm:w-12">
                #
              </th>
              <th scope="col" className="py-2.5 pl-1 text-left font-semibold">
                Team
              </th>
              {columns.map((column) => (
                <th
                  key={column.short}
                  scope="col"
                  className={cn(
                    'py-2.5 text-right font-semibold',
                    column.short.length > 2 ? 'w-17' : 'w-8 sm:w-10',
                    !column.phone && 'hidden sm:table-cell',
                  )}
                >
                  <abbr title={column.long} className="no-underline">
                    {column.short}
                  </abbr>
                </th>
              ))}
              <th scope="col" className="w-12 py-2.5 pr-4 text-right font-semibold sm:w-14">
                <abbr title="Points" className="no-underline">
                  Pts
                </abbr>
              </th>
              {showForm && (
                <th
                  scope="col"
                  className="hidden w-36 py-2.5 pr-4 text-left font-semibold md:table-cell"
                >
                  Form
                </th>
              )}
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
                  <td className="py-2.5 pl-1">
                    <span className="flex min-w-0 items-center gap-2.5">
                      {team && <Crest franchise={team} className="size-6 shrink-0" />}
                      <span className="truncate font-semibold">{team?.name ?? 'Team'}</span>
                    </span>
                  </td>
                  {columns.map((column) => (
                    <td
                      key={column.short}
                      className={cn(
                        'py-2.5 text-right whitespace-nowrap text-mist',
                        !column.phone && 'hidden sm:table-cell',
                      )}
                    >
                      {column.value(row)}
                    </td>
                  ))}
                  <td className="py-2.5 pr-4 text-right font-semibold text-chalk">
                    {row.points}
                    {(row.bonus ?? 0) > 0 && (
                      <span className="sr-only">, including {row.bonus} for close defeats</span>
                    )}
                  </td>
                  {showForm && (
                    <td className="hidden py-2.5 pr-4 md:table-cell">
                      <Form marks={row.form ?? []} sport={data.sport} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="max-w-[72ch] text-caption text-haze">
        {cut > 0 && `The top ${cut} go through to the ${cut === 2 ? 'final' : 'semi-finals'}. `}
        {tieBreakNote[data.sport]}
      </p>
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
      <Side
        side={match.home}
        teams={teams}
        won={match.result?.winnerId}
        score={sideScore(
          match.result?.score?.home ?? match.live?.home,
          match.result?.score?.shootout?.home,
        )}
      />
      <Side
        side={match.away}
        teams={teams}
        won={match.result?.winnerId}
        score={sideScore(
          match.result?.score?.away ?? match.live?.away,
          match.result?.score?.shootout?.away,
        )}
      />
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
  score,
}: {
  side: MatchSide;
  teams: Map<string, TournamentTeam>;
  won: string | null | undefined;
  score: string | null;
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
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {score && <span className="text-small font-semibold text-chalk tabular">{score}</span>}
        {won && team && won === team.franchiseId && (
          <Trophy aria-label="Winner" className="size-4 shrink-0 text-ice" />
        )}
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
