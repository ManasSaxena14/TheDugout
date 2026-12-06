import {
  cricketNext,
  hasScore,
  hasShootout,
  type MatchScore,
  oversFromBalls,
  scoreSoFar,
  type SideScore,
  type MatchDetail,
  type MatchEvent,
  type MatchResult,
  type Sport,
  type TournamentDetail,
  type TournamentTeam,
} from '@thedugout/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, Flag, Play, Save, Undo2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Choice } from '../../components/tournament/Choice';
import { LiveBoard, ScoringPad } from '../../components/tournament/LiveScoring';
import { MatchStatusLabel } from '../../components/tournament/MatchStatusLabel';
import { Button } from '../../components/ui/Button';
import { Crest } from '../../components/ui/Crest';
import { TextField } from '../../components/ui/Field';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { api, ApiError } from '../../lib/api';
import { auctionPath, useAuctionContext } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { useLiveScore } from '../../lib/live-scoring';
import { GuestNames } from '../../components/tournament/guest-names';
import { emptyEntry, readResult, type ScoreEntry, sideScore } from '../../lib/match-result';
import { matchKey, tournamentKey, useMatchFeed } from '../../lib/tournament';
import { useTitle } from '../../lib/useTitle';
import { ShareCardButton } from '../../components/ui/ShareCard';
import { matchCard } from '../../lib/share-cards';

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
  const teamNames = useMemo(
    () => new Map((tournament.data?.teams ?? []).map((team) => [team.franchiseId, team.name])),
    [tournament.data],
  );
  const live = useLiveScore(match.data, teamNames);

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
    <GuestNames value={live?.guests ?? []}>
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
            <TeamBlock
              team={home}
              label={summary.home.label}
              won={summary.result?.winnerId}
              score={sideScore(summary.result?.score?.home, summary.result?.score?.shootout?.home)}
            />
            <span className="shout text-h3 text-haze">v</span>
            <TeamBlock
              team={away}
              label={summary.away.label}
              won={summary.result?.winnerId}
              score={sideScore(summary.result?.score?.away, summary.result?.score?.shootout?.away)}
              alignEnd
            />
          </div>
          {summary.result && (
            <p className="shout text-center text-h3 text-ice">{summary.result.summary}</p>
          )}
          {summary.status === 'completed' && summary.result && (
            <div className="flex justify-center">
              <ShareCardButton
                label="Share the result"
                build={() => ({
                  spec: matchCard(tournament.data, summary),
                  message: `${tournament.data.name}, ${summary.roundLabel}: ${summary.result!.summary}`,
                })}
              />
            </div>
          )}
        </header>

        {error && <Notice tone="danger">{error}</Notice>}

        {live?.board &&
          summary.status !== 'scheduled' &&
          (summary.status === 'live' || live.board.events > 0) && (
            <LiveBoard live={live} teams={teams} />
          )}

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
            {summary.status === 'live' && live?.board && (
              <ScoringPad
                live={live}
                events={detail.events}
                busy={busy}
                onRecord={(type, payload) =>
                  record.mutateAsync({ type, payload }).then(
                    () => true,
                    () => false,
                  )
                }
              />
            )}
            {summary.status === 'live' && home && away && resultReady(live) && (
              <ResultForm
                fixed={live ? scoreSoFar(live.board, live.ctx) : null}
                home={home}
                away={away}
                knockout={summary.stage === 'playoff'}
                sport={detail.sport}
                overs={detail.length.overs ?? null}
                busy={busy}
                onSubmit={(result) =>
                  record.mutate({ type: 'match_ended', payload: { ...result } })
                }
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
                <TimelineRow
                  key={event.seq}
                  event={event}
                  line={live?.lines.get(event.seq)}
                  undone={live?.undone.has(event.seq) ?? false}
                />
              ))}
            </ol>
          )}
        </section>
      </div>
    </GuestNames>
  );
}

function TeamBlock({
  team,
  label,
  won,
  score,
  alignEnd = false,
}: {
  team: TournamentTeam | undefined;
  label: string;
  won: string | null | undefined;
  score: string | null;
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
      <span className="flex min-w-0 flex-col gap-1">
        <span
          className={cn(
            'shout min-w-0 text-body leading-tight text-balance sm:text-h3',
            !team && 'text-haze',
          )}
        >
          {label}
        </span>
        {score && <span className="text-lead font-semibold text-chalk tabular">{score}</span>}
      </span>
    </div>
  );
}

function TimelineRow({
  event,
  line,
  undone,
}: {
  event: MatchEvent;
  line: string | undefined;
  undone: boolean;
}) {
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(event.recordedAt),
  );
  const result = event.type === 'match_ended' ? (event.payload as Partial<MatchResult>) : null;
  const text =
    line ??
    `${eventLabels[event.type] ?? event.type.replace(/_/g, ' ')}${result?.summary ? `: ${result.summary}` : ''}`;
  return (
    <li className="flex items-baseline justify-between gap-4 py-2.5">
      <span className={cn('text-body', undone && 'text-haze line-through')}>
        {text}
        {undone && <span className="sr-only"> (taken back)</span>}
      </span>
      <span className="shrink-0 text-caption text-haze tabular">{time}</span>
    </li>
  );
}

// How the match ended. Where the sport keeps a score, the scorer enters it and the result is
// read from it, so the table's net run rate or difference always matches what was played.
function ResultForm({
  home,
  away,
  knockout,
  sport,
  overs,
  busy,
  onSubmit,
  fixed,
}: {
  fixed: MatchScore | null;
  home: TournamentTeam;
  away: TournamentTeam;
  knockout: boolean;
  sport: Sport;
  overs: number | null;
  busy: boolean;
  onSubmit: (result: MatchResult) => void;
}) {
  return hasScore(sport) ? (
    <ScoreForm
      home={home}
      away={away}
      knockout={knockout}
      sport={sport}
      overs={sport === 'cricket' ? (overs ?? 20) : null}
      busy={busy}
      onSubmit={onSubmit}
      fixed={fixed}
    />
  ) : (
    <WinnerForm home={home} away={away} knockout={knockout} busy={busy} onSubmit={onSubmit} />
  );
}

const scoreWord: Record<string, string> = {
  cricket: 'Runs',
  football: 'Goals',
  kabaddi: 'Points',
  basketball: 'Points',
};

function ScoreForm({
  home,
  away,
  knockout,
  sport,
  overs,
  busy,
  onSubmit,
  fixed,
}: {
  fixed: MatchScore | null;
  home: TournamentTeam;
  away: TournamentTeam;
  knockout: boolean;
  sport: Sport;
  overs: number | null;
  busy: boolean;
  onSubmit: (result: MatchResult) => void;
}) {
  const [typedEntries, setEntries] = useState({ home: emptyEntry, away: emptyEntry });
  const [chosenFirst, setFirstId] = useState(home.franchiseId);
  // Scored live: the result is read from the live score, not typed
  const entries = fixed ? { home: entryOf(fixed.home), away: entryOf(fixed.away) } : typedEntries;
  const firstId = fixed?.firstId ?? chosenFirst;
  const [decidedBy, setDecidedBy] = useState<string | null>(null);
  const [shootout, setShootout] = useState({ home: '', away: '' });
  const [tried, setTried] = useState(false);
  const read = readResult({
    sport,
    overs,
    knockout,
    home,
    away,
    entries,
    firstId,
    decidedBy,
    shootout,
  });
  const level =
    entries.home.total.trim() !== '' && entries.home.total.trim() === entries.away.total.trim();
  // Cricket lists the side that batted first on the left
  const order =
    overs !== null && firstId === away.franchiseId
      ? (['away', 'home'] as const)
      : (['home', 'away'] as const);
  const teams = { home, away };
  const touched = [entries.home, entries.away].some(
    (entry) => `${entry.total}${entry.wickets}${entry.overs}`.trim() !== '',
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if ('result' in read) onSubmit(read.result);
  }

  const set = (side: 'home' | 'away', field: keyof ScoreEntry, value: string) =>
    setEntries((current) => ({ ...current, [side]: { ...current[side], [field]: value } }));

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-5 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-5"
    >
      {fixed && (
        <p className="text-small text-mist">
          The result comes from the live score. Undo the last entry to change it.
        </p>
      )}
      {overs !== null && !fixed && (
        <Choice
          legend="Batted first"
          name="first"
          value={firstId}
          onChange={setFirstId}
          options={[home, away].map((team) => ({ value: team.franchiseId, label: team.name }))}
        />
      )}
      <div className={cn('grid gap-4 sm:grid-cols-2', fixed && 'hidden')}>
        {order.map((side) => (
          <fieldset key={side} className="flex min-w-0 flex-col gap-3">
            <legend className="flex min-w-0 items-center gap-2 text-small font-semibold">
              <Crest franchise={teams[side]} className="size-6" />
              <span className="truncate">{teams[side].name}</span>
              {overs !== null && (
                <span className="ml-auto shrink-0 text-caption font-normal text-haze">
                  {teams[side].franchiseId === firstId ? '1st innings' : '2nd innings'}
                </span>
              )}
            </legend>
            <div className={cn('grid gap-2', overs !== null ? 'grid-cols-3' : 'grid-cols-1')}>
              <TextField
                label={scoreWord[sport] ?? 'Points'}
                inputMode="numeric"
                autoComplete="off"
                value={entries[side].total}
                onChange={(event) => set(side, 'total', event.target.value)}
                placeholder="0"
                maxLength={3}
                className="tabular"
              />
              {overs !== null && (
                <>
                  <TextField
                    label="Wickets"
                    inputMode="numeric"
                    autoComplete="off"
                    value={entries[side].wickets}
                    onChange={(event) => set(side, 'wickets', event.target.value)}
                    placeholder="0"
                    maxLength={2}
                    className="tabular"
                  />
                  <TextField
                    label="Overs"
                    inputMode="decimal"
                    autoComplete="off"
                    value={entries[side].overs}
                    onChange={(event) => set(side, 'overs', event.target.value)}
                    placeholder={String(overs)}
                    maxLength={4}
                    className="tabular"
                  />
                </>
              )}
            </div>
          </fieldset>
        ))}
      </div>
      {knockout && level && sport === 'cricket' && (
        <Choice
          legend="Who won the super over?"
          name="decided"
          value={decidedBy}
          onChange={setDecidedBy}
          options={[home, away].map((team) => ({ value: team.franchiseId, label: team.name }))}
        />
      )}
      {knockout && level && hasShootout(sport) && (
        <fieldset className="flex flex-col gap-3">
          <legend className="text-small font-semibold">
            Level at full time: {sport === 'football' ? 'penalty shootout' : 'tie-breaker raids'}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {order.map((side) => (
              <TextField
                key={side}
                label={teams[side].name}
                inputMode="numeric"
                autoComplete="off"
                value={shootout[side]}
                onChange={(event) =>
                  setShootout((current) => ({ ...current, [side]: event.target.value }))
                }
                placeholder="0"
                maxLength={2}
                className="tabular"
              />
            ))}
          </div>
        </fieldset>
      )}
      <p
        aria-live="polite"
        className={cn(
          'min-h-6 text-body',
          'result' in read ? 'font-semibold text-ice' : tried ? 'text-flare' : 'text-haze',
        )}
      >
        {'result' in read
          ? read.result.summary
          : tried || touched
            ? read.problem
            : overs !== null
              ? 'Enter both innings. Overs are written like 19.4.'
              : 'Enter both scores.'}
      </p>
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

// Sports with no score: the winner, or a shared result in the league
function WinnerForm({
  home,
  away,
  knockout,
  busy,
  onSubmit,
}: {
  home: TournamentTeam;
  away: TournamentTeam;
  knockout: boolean;
  busy: boolean;
  onSubmit: (result: MatchResult) => void;
}) {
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
        : { outcome: 'tie', winnerId: null, summary: 'Match tied' },
    );
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)]"
    >
      <Choice
        legend="Result"
        name="result"
        value={pick}
        onChange={setPick}
        options={[
          { value: home.franchiseId, label: `${home.name} won` },
          { value: away.franchiseId, label: `${away.name} won` },
          ...(knockout ? [] : [{ value: 'tie', label: 'Tie' }]),
        ]}
      />
      {winner && (
        <TextField
          label="How (optional)"
          value={margin}
          onChange={(event) => setMargin(event.target.value)}
          placeholder="by pinfall"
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

// A live score in the shape the result form reads
const entryOf = (side: SideScore): ScoreEntry => ({
  total: String(side.total),
  wickets: side.wickets === undefined ? '' : String(side.wickets),
  overs: side.balls === undefined ? '' : oversFromBalls(side.balls),
});

// A cricket match scored ball by ball is over once both innings are; until then there is no
// result to record. Other sports can end whenever the final whistle goes.
function resultReady(live: ReturnType<typeof useLiveScore>): boolean {
  const board = live?.board;
  if (!board || board.events === 0 || board.sport !== 'cricket') return true;
  return cricketNext(board.state) === 'over';
}
