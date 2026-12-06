import { type FootballState, type MatchEvent, type TournamentTeam } from '@thedugout/shared';
import { Coffee, Goal, Square } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../lib/cn';
import type { LiveScore, RecordEvent } from '../../lib/live-scoring';
import { Button } from '../ui/Button';
import { Crest } from '../ui/Crest';
import { TextField } from '../ui/Field';
import { Choice } from './Choice';
import { PlayerPicker } from './PlayerPicker';

const minuteText = (minute: number | null) => (minute === null ? '' : `${minute}′`);

// The score, who scored and when, and the bookings
export function FootballBoard({
  state,
  live,
  teams,
}: {
  state: FootballState;
  live: LiveScore;
  teams: Map<string, TournamentTeam>;
}) {
  const sides = [live.ctx.homeId, live.ctx.awayId];
  return (
    <section aria-labelledby="scoreboard" className="flex flex-col gap-4">
      <h2 id="scoreboard" className="sr-only">
        Scoreboard
      </h2>
      <div className="rounded-sheet bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-7">
        <p className="text-small text-haze">{state.half === 1 ? 'First half' : 'Second half'}</p>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-4">
          {sides.map((id, index) => {
            const team = teams.get(id);
            const goals = state.goals.filter((goal) => goal.teamId === id);
            const cards = state.cards.filter((card) => card.teamId === id);
            return (
              <div
                key={id}
                className={cn(
                  'flex min-w-0 flex-col items-center gap-2 text-center',
                  index === 1 && 'col-start-3',
                )}
              >
                {team && <Crest franchise={team} className="size-12" />}
                <span className="w-full truncate text-small font-semibold">
                  {live.teamName(id)}
                </span>
                <span className="shout text-[clamp(2.5rem,9vw,4.5rem)] leading-none tabular">
                  {state.score[id] ?? 0}
                </span>
                <ul className="flex flex-col gap-0.5 text-caption text-mist">
                  {goals.map((goal, i) => (
                    <li key={`g${i}`}>
                      {goal.playerId ? live.nameOf(goal.playerId) : 'Goal'}{' '}
                      {minuteText(goal.minute)}
                      {goal.penalty ? ' (pen)' : goal.ownGoal ? ' (og)' : ''}
                    </li>
                  ))}
                  {cards.map((card, i) => (
                    <li key={`c${i}`} className="flex items-center justify-center gap-1">
                      <span
                        aria-hidden
                        className={cn(
                          'inline-block h-3 w-2 rounded-[2px]',
                          card.color === 'yellow' ? 'bg-flare' : 'bg-paddle',
                        )}
                      />
                      <span className="sr-only">
                        {card.color === 'yellow' ? 'Yellow card' : 'Sent off'}:
                      </span>
                      {live.nameOf(card.playerId)} {minuteText(card.minute)}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <span className="col-start-2 row-start-1 mt-16 shout text-h3 text-haze">v</span>
        </div>
      </div>
    </section>
  );
}

// The minute on the clock, counted from kick-off and from the restart after half time
function clockMinute(events: MatchEvent[]): number | null {
  const kickOff = events.find((event) => event.type === 'match_started');
  if (!kickOff) return null;
  const half = events.findLast((event) => event.type === 'half_time');
  const from = new Date((half ?? kickOff).recordedAt).getTime();
  const elapsed = Math.floor((Date.now() - from) / 60_000) + 1;
  return Math.min(130, Math.max(1, (half ? 45 : 0) + elapsed));
}

export function FootballPad({
  state,
  live,
  events,
  busy,
  onRecord,
}: {
  state: FootballState;
  live: LiveScore;
  events: MatchEvent[];
  busy: boolean;
  onRecord: RecordEvent;
}) {
  const sides = [live.ctx.homeId, live.ctx.awayId];
  const [mode, setMode] = useState<'goal' | 'card'>('goal');
  const [teamId, setTeamId] = useState(live.ctx.homeId);
  const [player, setPlayer] = useState<string | null>(null);
  const [minute, setMinute] = useState(() => String(clockMinute(events) ?? ''));
  const [how, setHow] = useState<'open' | 'penalty' | 'own'>('open');
  const [color, setColor] = useState<'yellow' | 'red'>('yellow');
  const other = teamId === live.ctx.homeId ? live.ctx.awayId : live.ctx.homeId;
  // An own goal is scored by the other side's player
  const squadFor = mode === 'goal' && how === 'own' ? other : teamId;
  const minuteValue = minute.trim() === '' ? null : Number(minute);
  const minuteOk =
    minuteValue === null ||
    (Number.isInteger(minuteValue) && minuteValue >= 1 && minuteValue <= 130);

  const reset = () => {
    setPlayer(null);
    setHow('open');
    setMinute(String(clockMinute(events) ?? ''));
  };

  return (
    <form
      className="flex flex-col gap-4 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!minuteOk) return;
        const sent =
          mode === 'goal'
            ? onRecord('goal', {
                teamId,
                ...(player ? { playerId: player } : {}),
                ...(minuteValue !== null ? { minute: minuteValue } : {}),
                ownGoal: how === 'own',
                penalty: how === 'penalty',
              })
            : player
              ? onRecord('card', {
                  teamId,
                  playerId: player,
                  color,
                  ...(minuteValue !== null ? { minute: minuteValue } : {}),
                })
              : Promise.resolve(false);
        void sent.then((saved) => saved && reset());
      }}
    >
      <Choice
        legend="Record"
        name="mode"
        value={mode}
        onChange={(value) => {
          setMode(value as 'goal' | 'card');
          setPlayer(null);
        }}
        options={[
          { value: 'goal', label: 'Goal' },
          { value: 'card', label: 'Card' },
        ]}
      />
      <Choice
        legend={mode === 'goal' ? 'Goal for' : 'Card for'}
        name="team"
        value={teamId}
        onChange={(value) => {
          setTeamId(value);
          setPlayer(null);
        }}
        options={sides.map((id) => ({ value: id, label: live.teamName(id) }))}
      />
      {mode === 'goal' ? (
        <Choice
          legend="How"
          name="how"
          value={how}
          onChange={(value) => {
            setHow(value as typeof how);
            setPlayer(null);
          }}
          options={[
            { value: 'open', label: 'From play' },
            { value: 'penalty', label: 'Penalty' },
            { value: 'own', label: 'Own goal' },
          ]}
        />
      ) : (
        <Choice
          legend="Card"
          name="color"
          value={color}
          onChange={(value) => setColor(value as 'yellow' | 'red')}
          options={[
            { value: 'yellow', label: 'Yellow' },
            { value: 'red', label: 'Red' },
          ]}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <PlayerPicker
          key={`${mode}-${squadFor}-${events.length}`}
          label={
            mode === 'goal' ? (how === 'own' ? 'Who put it in their own net' : 'Scorer') : 'Player'
          }
          squad={live.squad(squadFor)}
          value={player}
          onChange={setPlayer}
          optional={mode === 'goal'}
        />
        <TextField
          label="Minute"
          inputMode="numeric"
          value={minute}
          onChange={(event) => setMinute(event.target.value)}
          maxLength={3}
          error={minuteOk ? undefined : '1 to 130'}
          className="tabular"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          loading={busy}
          disabled={!minuteOk || (mode === 'card' && !player)}
          icon={
            mode === 'goal' ? (
              <Goal className="size-4" aria-hidden />
            ) : (
              <Square className="size-4" aria-hidden />
            )
          }
        >
          {mode === 'goal' ? 'Record the goal' : 'Record the card'}
        </Button>
        {state.half === 1 && (
          <Button
            variant="secondary"
            disabled={busy}
            icon={<Coffee className="size-4" aria-hidden />}
            onClick={() => void onRecord('half_time', {})}
          >
            Half time
          </Button>
        )}
      </div>
    </form>
  );
}
