import type {
  MatchDetail,
  MatchEvent,
  MatchResult,
  TournamentDetail,
  TournamentTeam,
} from '@thedugout/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, Flag, Play, Save, Undo2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router';
import { MatchStatusLabel } from '../../components/tournament/MatchStatusLabel';
import { Button } from '../../components/ui/Button';
import { Crest } from '../../components/ui/Crest';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { api, ApiError } from '../../lib/api';
import { auctionPath, useAuctionContext } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { matchKey, tournamentKey, useMatchFeed } from '../../lib/tournament';
import { useTitle } from '../../lib/useTitle';

const eventLabels: Record<string, string> = {
  match_started: 'Match started',
  match_ended: 'Match ended',
  match_abandoned: 'Match abandoned',
  undo: 'Last entry taken back',
};

// One match: its teams, when and where it is played, and its record. The host starts it,
// records the result and can take back the last entry; everyone else follows along.
export function MatchPage() {
  const { orgId, auction } = useAuctionContext();
  const { matchId = '' } = useParams();
  const queryClient = useQueryClient();
  const base = `${auctionPath(orgId, auction.id)}/tournament`;
  const url = `${base}/matches/${matchId}`;
  const [error, setError] = useState<string | null>(null);
  useMatchFeed(orgId, auction.id);

  const tournament = useQuery({
    queryKey: tournamentKey(orgId, auction.id),
    queryFn: async () => (await api<{ tournament: TournamentDetail }>('GET', base)).tournament,
  });
  const match = useQuery({
    queryKey: matchKey(orgId, auction.id, matchId),
    queryFn: async () => (await api<{ match: MatchDetail }>('GET', url)).match,
    // The live feed refreshes it at once; this only catches up if that link is down
    refetchInterval: (query) => (query.state.data?.match.status === 'live' ? 15_000 : false),
  });
  useTitle(match.data ? `Match ${match.data.match.number}` : 'Match');

  const record = useMutation({
    // A fresh id per entry: if the reply is lost and the host taps again, it still counts once
    mutationFn: async (input: { type: string; payload?: Record<string, unknown> }) =>
      (
        await api<{ match: MatchDetail }>('POST', `${url}/events`, {
          clientId: crypto.randomUUID(),
          expectedSeq: match.data?.match.seq ?? 0,
          type: input.type,
          payload: input.payload ?? {},
        })
      ).match,
    onMutate: () => setError(null),
    onSuccess: (detail) => {
      queryClient.setQueryData(matchKey(orgId, auction.id, matchId), detail);
      void queryClient.invalidateQueries({ queryKey: tournamentKey(orgId, auction.id) });
    },
    onError: (failure) => {
      setError(failure instanceof ApiError ? failure.message : 'Could not save. Try again.');
      void match.refetch();
    },
  });

  if (match.isPending || tournament.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading the match…
      </p>
    );
  }
  if (match.isError || tournament.isError) {
    return <Notice tone="danger">Could not load this match.</Notice>;
  }

  const detail = match.data;
  const summary = detail.match;
  const teams = new Map(tournament.data.teams.map((team) => [team.franchiseId, team]));
  const home = summary.home.franchiseId ? teams.get(summary.home.franchiseId) : undefined;
  const away = summary.away.franchiseId ? teams.get(summary.away.franchiseId) : undefined;
  const ready = Boolean(home && away);
  const busy = record.isPending;

  return (
    <div className="flex flex-col gap-8">
      <Link
        to="../.."
        relative="path"
        className="inline-flex w-fit items-center gap-2 text-small font-semibold text-haze transition-colors hover:text-chalk"
      >
        <ArrowLeft aria-hidden className="size-4" /> All fixtures
      </Link>

      <header className="flex flex-col gap-5 rounded-sheet bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-8">
        <p className="flex items-center justify-between text-small text-haze tabular">
          <span>
            Match {summary.number} · {summary.roundLabel}
          </span>
          <MatchStatusLabel match={summary} />
        </p>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4">
          <TeamBlock team={home} label={summary.home.label} won={summary.result?.winnerId} />
          <span className="shout text-h3 text-haze">v</span>
          <TeamBlock
            team={away}
            label={summary.away.label}
            won={summary.result?.winnerId}
            alignEnd
          />
        </div>
        {summary.result && (
          <p className="shout text-center text-h3 text-ice">{summary.result.summary}</p>
        )}
      </header>

      {error && <Notice tone="danger">{error}</Notice>}

      {detail.canScore && ready && (
        <section aria-labelledby="scoring" className="flex flex-col gap-4">
          <h2 id="scoring" className="shout text-h3">
            Scoring
          </h2>
          <div className="flex flex-wrap gap-2">
            {summary.status === 'scheduled' && (
              <Button
                loading={busy}
                onClick={() => record.mutate({ type: 'match_started' })}
                icon={<Play className="size-4" aria-hidden />}
              >
                Start the match
              </Button>
            )}
            {/* A knockout match cannot be abandoned: the next round would never get its team */}
            {(summary.status === 'scheduled' || summary.status === 'live') &&
              summary.stage === 'league' && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => record.mutate({ type: 'match_abandoned' })}
                  icon={<Ban className="size-4" aria-hidden />}
                >
                  Abandon
                </Button>
              )}
            {summary.seq > 0 && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => record.mutate({ type: 'undo' })}
                icon={<Undo2 className="size-4" aria-hidden />}
              >
                Undo last
              </Button>
            )}
          </div>
          {summary.status === 'live' && home && away && (
            <ResultForm
              home={home}
              away={away}
              knockout={summary.stage === 'playoff'}
              sport={detail.sport}
              busy={busy}
              onSubmit={(result) => record.mutate({ type: 'match_ended', payload: { ...result } })}
            />
          )}
        </section>
      )}
      {detail.canScore && !ready && (
        <Notice>Both teams are known once the matches before this one are played.</Notice>
      )}

      {detail.canScore && summary.status === 'scheduled' && (
        <Schedule url={url} scheduledAt={summary.scheduledAt} venue={summary.venue} />
      )}

      <section aria-labelledby="timeline" className="flex flex-col gap-3">
        <h2 id="timeline" className="shout text-h3">
          Timeline
        </h2>
        {detail.events.length === 0 ? (
          <p className="text-body text-haze">Nothing recorded yet.</p>
        ) : (
          <ol className="flex flex-col divide-y divide-[var(--color-rail)]" aria-live="polite">
            {[...detail.events].reverse().map((event) => (
              <TimelineRow key={event.seq} event={event} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function TeamBlock({
  team,
  label,
  won,
  alignEnd = false,
}: {
  team: TournamentTeam | undefined;
  label: string;
  won: string | null | undefined;
  alignEnd?: boolean;
}) {
  return (
    <div
      className={cn(
        // Phones stack the crest over the name so long names get the full width
        'flex min-w-0 flex-col items-center gap-2 text-center transition-opacity duration-200 sm:flex-row sm:gap-3 sm:text-left',
        alignEnd && 'sm:flex-row-reverse sm:text-right',
        won && team && won !== team.franchiseId && 'opacity-55',
      )}
    >
      {team ? (
        <Crest franchise={team} className="size-12 sm:size-16" />
      ) : (
        <span className="size-12 shrink-0 rounded-[30%] bg-stand sm:size-16" aria-hidden />
      )}
      <span
        className={cn(
          'shout min-w-0 text-body leading-tight text-balance sm:text-h3',
          !team && 'text-haze',
        )}
      >
        {label}
      </span>
    </div>
  );
}

function TimelineRow({ event }: { event: MatchEvent }) {
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(event.recordedAt),
  );
  const result = event.type === 'match_ended' ? (event.payload as Partial<MatchResult>) : null;
  return (
    <li className="flex items-baseline justify-between gap-4 py-2.5">
      <span className="text-body">
        {eventLabels[event.type] ?? event.type.replace(/_/g, ' ')}
        {result?.summary ? `: ${result.summary}` : ''}
      </span>
      <span className="shrink-0 text-caption text-haze tabular">{time}</span>
    </li>
  );
}

// How the match ended. A knockout needs a winner; a league match can be shared.
function ResultForm({
  home,
  away,
  knockout,
  sport,
  busy,
  onSubmit,
}: {
  home: TournamentTeam;
  away: TournamentTeam;
  knockout: boolean;
  sport: string;
  busy: boolean;
  onSubmit: (result: MatchResult) => void;
}) {
  const shared = sport === 'football' ? 'draw' : 'tie';
  const [pick, setPick] = useState<string>(home.franchiseId);
  const [margin, setMargin] = useState('');
  const winner = pick === home.franchiseId ? home : pick === away.franchiseId ? away : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const extra = margin.trim();
    onSubmit(
      winner
        ? {
            outcome: 'win',
            winnerId: winner.franchiseId,
            summary: `${winner.name} won${extra ? ` ${extra}` : ''}`.slice(0, 160),
          }
        : {
            outcome: shared,
            winnerId: null,
            summary: shared === 'draw' ? 'Match drawn' : 'Match tied',
          },
    );
  }

  const options = [
    { value: home.franchiseId, label: `${home.name} won` },
    { value: away.franchiseId, label: `${away.name} won` },
    ...(knockout ? [] : [{ value: shared, label: shared === 'draw' ? 'Draw' : 'Tie' }]),
  ];
  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)]"
    >
      <fieldset>
        <legend className="text-small font-semibold">Result</legend>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {options.map((option) => (
            <label
              key={option.value}
              className={cn(
                'flex h-11 cursor-pointer items-center rounded-control px-4 text-small font-semibold',
                'transition-[background-color,color,box-shadow,transform,translate,scale,rotate] duration-150 ease-snap active:scale-95',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-paddle',
                pick === option.value
                  ? 'bg-paddle text-paddle-ink'
                  : 'bg-stand text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
              )}
            >
              <input
                type="radio"
                name="result"
                checked={pick === option.value}
                onChange={() => setPick(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
      {winner && (
        <TextField
          label="Margin (optional)"
          value={margin}
          onChange={(event) => setMargin(event.target.value)}
          placeholder={
            sport === 'cricket' ? 'by 6 wickets' : sport === 'football' ? '2–1' : 'by 8 points'
          }
          maxLength={60}
        />
      )}
      <Button
        type="submit"
        className="w-fit"
        loading={busy}
        icon={<Flag className="size-4" aria-hidden />}
      >
        End the match
      </Button>
    </form>
  );
}

function Schedule({
  url,
  scheduledAt,
  venue,
}: {
  url: string;
  scheduledAt: string | null;
  venue: string | null;
}) {
  const { orgId, auction } = useAuctionContext();
  const queryClient = useQueryClient();
  // datetime-local works in the viewer's own time zone, without seconds
  const local = (iso: string | null) => {
    if (!iso) return '';
    const date = new Date(iso);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  };
  const [when, setWhen] = useState(local(scheduledAt));
  const [where, setWhere] = useState(venue ?? '');
  const save = useMutation({
    mutationFn: () =>
      api('PATCH', url, {
        scheduledAt: when ? new Date(when).toISOString() : null,
        venue: where.trim() || null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: tournamentKey(orgId, auction.id) });
    },
  });
  return (
    <section aria-labelledby="schedule" className="flex flex-col gap-3">
      <h2 id="schedule" className="shout text-h3">
        When and where
      </h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
      >
        <TextField
          label="Date and time"
          type="datetime-local"
          value={when}
          onChange={(event) => {
            setWhen(event.target.value);
            save.reset();
          }}
        />
        <TextField
          label="Ground"
          value={where}
          onChange={(event) => {
            setWhere(event.target.value);
            save.reset();
          }}
          placeholder="Central Park ground"
          maxLength={80}
        />
        <Button
          type="submit"
          variant="secondary"
          loading={save.isPending}
          icon={<Save className="size-4" aria-hidden />}
        >
          {save.isSuccess ? 'Saved' : 'Save'}
        </Button>
      </form>
      {save.isError && (
        <Notice tone="danger">
          {save.error instanceof ApiError ? save.error.message : 'Could not save. Try again.'}
        </Notice>
      )}
    </section>
  );
}
