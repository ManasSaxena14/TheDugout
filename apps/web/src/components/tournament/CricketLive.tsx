import {
  type BallMark,
  cricketExtras,
  type CricketExtra,
  cricketNext,
  type CricketState,
  dismissalLabels,
  dismissals,
  type Dismissal,
  type Innings,
  oversText,
  runRate,
  type SquadMember,
  type TournamentTeam,
} from '@thedugout/shared';
import { Flag, Play, UserPlus } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { cn } from '../../lib/cn';
import type { LiveScore, RecordEvent } from '../../lib/live-scoring';
import { Button } from '../ui/Button';
import { Crest } from '../ui/Crest';
import { Choice } from './Choice';
import { PlayerPicker } from './PlayerPicker';

const strikeRate = (runs: number, balls: number) =>
  balls === 0 ? '–' : ((runs * 100) / balls).toFixed(1);
const economy = (runs: number, balls: number) =>
  balls === 0 ? '–' : ((runs * 6) / balls).toFixed(2);

// --- the scoreboard everyone sees ---------------------------------------------------------------

export function CricketBoard({
  state,
  live,
  teams,
}: {
  state: CricketState;
  live: LiveScore;
  teams: Map<string, TournamentTeam>;
}) {
  const current = state.innings.at(-1);
  if (!current) {
    return (
      <p className="rounded-card bg-deck p-5 text-body text-haze shadow-[inset_0_0_0_1px_var(--color-rail)]">
        Waiting for the toss and the first ball.
      </p>
    );
  }
  const chasing = state.innings.length === 2 ? current : null;
  const need = chasing && state.target !== null ? state.target - chasing.runs : null;
  const ballsLeft = state.overs * 6 - current.balls;
  const team = teams.get(current.battingId);

  return (
    <section aria-labelledby="scoreboard" className="flex flex-col gap-4">
      <h2 id="scoreboard" className="sr-only">
        Scoreboard
      </h2>
      <div className="relative overflow-hidden rounded-sheet bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-3">
            {team && <Crest franchise={team} className="size-12 shrink-0" />}
            <div className="min-w-0">
              <p className="truncate text-small text-haze">
                {live.teamName(current.battingId)} · {state.innings.length === 1 ? '1st' : '2nd'}{' '}
                innings
              </p>
              <p className="shout text-[clamp(2.5rem,8vw,4rem)] leading-none text-chalk tabular">
                {current.runs}/{current.wickets}
                <span className="ml-3 text-h3 text-haze">({oversText(current.balls)})</span>
              </p>
            </div>
          </div>
          <dl className="flex gap-6 text-small tabular">
            <div>
              <dt className="text-caption text-haze">Run rate</dt>
              <dd className="font-semibold text-chalk">
                {runRate(current.runs, current.balls).toFixed(2)}
              </dd>
            </div>
            {need !== null && !current.closed && (
              <div>
                <dt className="text-caption text-haze">Required</dt>
                <dd className="font-semibold text-chalk">
                  {ballsLeft > 0 ? runRate(Math.max(need, 0), ballsLeft).toFixed(2) : '–'}
                </dd>
              </div>
            )}
          </dl>
        </div>
        <p className="mt-4 text-body text-ice" aria-live="polite">
          {status(state, live)}
        </p>
        {state.innings.length === 2 && (
          <p className="mt-1 text-small text-haze tabular">
            {live.teamName(state.innings[0]!.battingId)} {state.innings[0]!.runs}/
            {state.innings[0]!.wickets} ({oversText(state.innings[0]!.balls)})
          </p>
        )}
      </div>

      {!current.closed && <AtTheCrease innings={current} live={live} />}

      {state.innings.map((innings, index) => (
        <Scorecard
          key={innings.battingId}
          innings={innings}
          live={live}
          open={index === state.innings.length - 1}
        />
      ))}
    </section>
  );
}

function status(state: CricketState, live: LiveScore): string {
  const current = state.innings.at(-1)!;
  if (state.innings.length === 1) {
    if (current.closed) {
      return `Innings break. ${live.teamName(current.bowlingId)} need ${state.target} to win.`;
    }
    return `${live.teamName(current.battingId)} batting first.`;
  }
  const need = (state.target ?? 0) - current.runs;
  const left = state.overs * 6 - current.balls;
  if (current.closed === 'target') {
    return `${live.teamName(current.battingId)} have reached the target.`;
  }
  if (current.closed) {
    return need === 1
      ? 'Scores level at the end of the chase.'
      : `${live.teamName(current.bowlingId)} defended the total.`;
  }
  return `${live.teamName(current.battingId)} need ${need} ${need === 1 ? 'run' : 'runs'} from ${left} ${left === 1 ? 'ball' : 'balls'}.`;
}

function AtTheCrease({ innings, live }: { innings: Innings; live: LiveScore }) {
  const batters = [innings.strikerId, innings.nonStrikerId]
    .map((id) => innings.batters.find((batter) => batter.id === id))
    .filter((batter) => batter !== undefined);
  const bowler =
    innings.bowlers.find((card) => card.id === innings.bowlerId) ??
    innings.bowlers.find((card) => card.id === innings.lastBowlerId);
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)]">
        <table className="w-full text-small tabular">
          <caption className="sr-only">Batters at the crease</caption>
          <thead className="text-caption text-haze">
            <tr>
              <th scope="col" className="pb-2 text-left font-semibold">
                Batting
              </th>
              <th scope="col" className="w-10 pb-2 text-right font-semibold">
                R
              </th>
              <th scope="col" className="w-10 pb-2 text-right font-semibold">
                B
              </th>
              <th scope="col" className="hidden w-10 pb-2 text-right font-semibold sm:table-cell">
                4s
              </th>
              <th scope="col" className="hidden w-10 pb-2 text-right font-semibold sm:table-cell">
                6s
              </th>
              <th scope="col" className="w-14 pb-2 text-right font-semibold">
                SR
              </th>
            </tr>
          </thead>
          <tbody>
            {batters.map((batter) => (
              <tr key={batter.id}>
                <td className="truncate py-1 font-semibold text-chalk">
                  {live.nameOf(batter.id)}
                  {batter.id === innings.strikerId && (
                    <span className="ml-1.5 text-paddle" aria-label="on strike">
                      *
                    </span>
                  )}
                </td>
                <td className="py-1 text-right font-semibold text-chalk">{batter.runs}</td>
                <td className="py-1 text-right text-mist">{batter.balls}</td>
                <td className="hidden py-1 text-right text-mist sm:table-cell">{batter.fours}</td>
                <td className="hidden py-1 text-right text-mist sm:table-cell">{batter.sixes}</td>
                <td className="py-1 text-right text-mist">
                  {strikeRate(batter.runs, batter.balls)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-3 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)]">
        {bowler ? (
          <p className="flex items-baseline justify-between gap-3 text-small tabular">
            <span className="truncate font-semibold text-chalk">{live.nameOf(bowler.id)}</span>
            <span className="shrink-0 text-mist">
              {oversText(bowler.balls)}-{bowler.maidens}-{bowler.runs}-{bowler.wickets}
            </span>
          </p>
        ) : (
          <p className="text-small text-haze">Waiting for the next bowler</p>
        )}
        <OverStrip balls={innings.thisOver} />
      </div>
    </div>
  );
}

function OverStrip({ balls }: { balls: BallMark[] }) {
  return (
    <ol className="flex flex-wrap gap-1.5" aria-label="This over">
      {balls.length === 0 && <li className="text-caption text-haze">New over</li>}
      {balls.map((ball, index) => (
        <li
          key={index}
          className={cn(
            'grid h-8 min-w-8 place-items-center rounded-full px-2 text-caption font-bold tabular',
            ball.wicket
              ? 'bg-paddle text-paddle-ink'
              : ball.boundary
                ? 'bg-flash text-void'
                : 'bg-stand text-mist shadow-[inset_0_0_0_1px_var(--color-rail)]',
          )}
        >
          {ball.label}
        </li>
      ))}
    </ol>
  );
}

function dismissalText(innings: Innings, id: string, live: LiveScore): string {
  const out = innings.batters.find((batter) => batter.id === id)?.out;
  if (!out) return 'not out';
  const bowler = out.bowlerId ? live.nameOf(out.bowlerId) : '';
  const how: Record<Dismissal, string> = {
    bowled: `b ${bowler}`,
    lbw: `lbw b ${bowler}`,
    caught: `caught b ${bowler}`,
    stumped: `st b ${bowler}`,
    hit_wicket: `hit wicket b ${bowler}`,
    run_out: 'run out',
  };
  return how[out.kind];
}

function Scorecard({ innings, live, open }: { innings: Innings; live: LiveScore; open: boolean }) {
  const extras =
    innings.extras.wide + innings.extras.noBall + innings.extras.bye + innings.extras.legBye;
  return (
    <details
      open={open}
      className="group rounded-card bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)]"
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-small font-semibold [&::-webkit-details-marker]:hidden">
        <span className="truncate">{live.teamName(innings.battingId)} scorecard</span>
        <span className="shrink-0 text-mist tabular">
          {innings.runs}/{innings.wickets} ({oversText(innings.balls)})
          <span
            aria-hidden
            className="ml-2 inline-block text-haze transition-transform group-open:rotate-45"
          >
            +
          </span>
        </span>
      </summary>
      <div className="flex flex-col gap-4 overflow-x-auto px-4 pb-4">
        <table className="w-full min-w-[20rem] text-small tabular">
          <caption className="sr-only">Batting</caption>
          <thead className="text-caption text-haze">
            <tr>
              <th scope="col" className="py-1.5 text-left font-semibold">
                Batter
              </th>
              <th scope="col" className="w-10 text-right font-semibold">
                R
              </th>
              <th scope="col" className="w-10 text-right font-semibold">
                B
              </th>
              <th scope="col" className="hidden w-10 text-right font-semibold sm:table-cell">
                4s
              </th>
              <th scope="col" className="hidden w-10 text-right font-semibold sm:table-cell">
                6s
              </th>
              <th scope="col" className="w-14 text-right font-semibold">
                SR
              </th>
            </tr>
          </thead>
          <tbody>
            {innings.batters.map((batter) => (
              <tr key={batter.id} className="shadow-[inset_0_1px_0_var(--color-rail)]">
                <td className="py-1.5">
                  <span className="block truncate font-semibold text-chalk">
                    {live.nameOf(batter.id)}
                  </span>
                  <span className="block truncate text-caption text-haze">
                    {dismissalText(innings, batter.id, live)}
                  </span>
                </td>
                <td className="text-right font-semibold text-chalk">{batter.runs}</td>
                <td className="text-right text-mist">{batter.balls}</td>
                <td className="hidden text-right text-mist sm:table-cell">{batter.fours}</td>
                <td className="hidden text-right text-mist sm:table-cell">{batter.sixes}</td>
                <td className="text-right text-mist">{strikeRate(batter.runs, batter.balls)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-small text-mist tabular">
          Extras {extras} (wd {innings.extras.wide}, nb {innings.extras.noBall}, b{' '}
          {innings.extras.bye}, lb {innings.extras.legBye})
        </p>
        {innings.fallOfWickets.length > 0 && (
          <p className="text-small text-mist tabular">
            <span className="text-haze">Fall of wickets: </span>
            {innings.fallOfWickets
              .map(
                (fall) =>
                  `${fall.runs}-${fall.wicket} (${live.nameOf(fall.playerId)}, ${oversText(fall.balls)})`,
              )
              .join(', ')}
          </p>
        )}
        <table className="w-full min-w-[20rem] text-small tabular">
          <caption className="sr-only">Bowling</caption>
          <thead className="text-caption text-haze">
            <tr>
              <th scope="col" className="py-1.5 text-left font-semibold">
                Bowler
              </th>
              <th scope="col" className="w-10 text-right font-semibold">
                O
              </th>
              <th scope="col" className="w-10 text-right font-semibold">
                M
              </th>
              <th scope="col" className="w-10 text-right font-semibold">
                R
              </th>
              <th scope="col" className="w-10 text-right font-semibold">
                W
              </th>
              <th scope="col" className="w-14 text-right font-semibold">
                Econ
              </th>
            </tr>
          </thead>
          <tbody>
            {innings.bowlers.map((bowler) => (
              <tr key={bowler.id} className="shadow-[inset_0_1px_0_var(--color-rail)]">
                <td className="truncate py-1.5 font-semibold text-chalk">
                  {live.nameOf(bowler.id)}
                </td>
                <td className="text-right text-mist">{oversText(bowler.balls)}</td>
                <td className="text-right text-mist">{bowler.maidens}</td>
                <td className="text-right text-mist">{bowler.runs}</td>
                <td className="text-right font-semibold text-chalk">{bowler.wickets}</td>
                <td className="text-right text-mist">{economy(bowler.runs, bowler.balls)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// --- the host's scoring pad ---------------------------------------------------------------------

const extraLabels: Record<CricketExtra, string> = {
  wide: 'Wide',
  no_ball: 'No-ball',
  bye: 'Bye',
  leg_bye: 'Leg bye',
};

export function CricketPad({
  state,
  live,
  busy,
  onRecord,
}: {
  state: CricketState;
  live: LiveScore;
  busy: boolean;
  onRecord: RecordEvent;
}) {
  const next = cricketNext(state);
  const current = state.innings.at(-1);
  return (
    <div className="flex flex-col gap-4 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-5">
      {next === 'innings' && (
        <StartInnings state={state} live={live} busy={busy} onRecord={onRecord} />
      )}
      {next === 'batter' && current && (
        <PickOne
          key={`batter-${current.wickets}`}
          label="Next batter"
          action="Send in"
          icon={<UserPlus className="size-4" aria-hidden />}
          squad={live.squad(current.battingId)}
          exclude={current.batters.map((batter) => batter.id)}
          busy={busy}
          onPick={(playerId) => void onRecord('new_batter', { playerId })}
        />
      )}
      {next === 'bowler' && current && (
        <PickOne
          key={`bowler-${current.balls}`}
          label={`Bowler for over ${Math.floor(current.balls / 6) + 1}`}
          action="Bowl the over"
          icon={<Play className="size-4" aria-hidden />}
          squad={live.squad(current.bowlingId)}
          exclude={[
            current.lastBowlerId,
            ...current.bowlers
              .filter((bowler) => bowler.balls >= state.maxBowlerOvers * 6)
              .map((bowler) => bowler.id),
          ]}
          busy={busy}
          onPick={(playerId) => void onRecord('new_bowler', { playerId })}
          hint={`A bowler can bowl ${state.maxBowlerOvers} ${state.maxBowlerOvers === 1 ? 'over' : 'overs'}, never two in a row.`}
        />
      )}
      {next === 'ball' && current && (
        <BallPad innings={current} live={live} busy={busy} onRecord={onRecord} />
      )}
      {next === 'over' && (
        <p className="text-body text-haze">Both innings are done. Record the result below.</p>
      )}
      {current && !current.closed && next !== 'innings' && (
        <Button
          variant="secondary"
          className="w-fit"
          disabled={busy}
          icon={<Flag className="size-4" aria-hidden />}
          onClick={() => {
            if (window.confirm('Close this innings now, for rain or a declaration?')) {
              void onRecord('end_innings', {});
            }
          }}
        >
          Close the innings
        </Button>
      )}
    </div>
  );
}

function StartInnings({
  state,
  live,
  busy,
  onRecord,
}: {
  state: CricketState;
  live: LiveScore;
  busy: boolean;
  onRecord: RecordEvent;
}) {
  const first = state.innings[0];
  const [battingId, setBattingId] = useState(first ? first.bowlingId : live.ctx.homeId);
  const bowlingId = battingId === live.ctx.homeId ? live.ctx.awayId : live.ctx.homeId;
  const [striker, setStriker] = useState<string | null>(null);
  const [nonStriker, setNonStriker] = useState<string | null>(null);
  const [bowler, setBowler] = useState<string | null>(null);
  const ready = striker && nonStriker && bowler && striker !== nonStriker;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) {
          void onRecord('innings_start', {
            battingId,
            strikerId: striker,
            nonStrikerId: nonStriker,
            bowlerId: bowler,
          });
        }
      }}
    >
      <h3 className="shout text-h3">{first ? 'Second innings' : 'First innings'}</h3>
      {first ? (
        <p className="text-body text-mist">
          {live.teamName(battingId)} need {state.target} to win from {state.overs}{' '}
          {state.overs === 1 ? 'over' : 'overs'}.
        </p>
      ) : (
        <Choice
          legend="Batting first"
          name="batting"
          value={battingId}
          onChange={(id) => {
            setBattingId(id);
            setStriker(null);
            setNonStriker(null);
            setBowler(null);
          }}
          options={[live.ctx.homeId, live.ctx.awayId].map((id) => ({
            value: id,
            label: live.teamName(id),
          }))}
        />
      )}
      <div key={battingId} className="grid gap-3 sm:grid-cols-3">
        <PlayerPicker
          label="Striker"
          squad={live.squad(battingId)}
          value={striker}
          onChange={setStriker}
          exclude={[nonStriker]}
        />
        <PlayerPicker
          label="Non-striker"
          squad={live.squad(battingId)}
          value={nonStriker}
          onChange={setNonStriker}
          exclude={[striker]}
        />
        <PlayerPicker
          label="Opening bowler"
          squad={live.squad(bowlingId)}
          value={bowler}
          onChange={setBowler}
        />
      </div>
      <Button
        type="submit"
        className="w-fit"
        loading={busy}
        disabled={!ready}
        icon={<Play className="size-4" aria-hidden />}
      >
        Start the innings
      </Button>
    </form>
  );
}

function PickOne({
  label,
  action,
  icon,
  squad,
  exclude,
  busy,
  onPick,
  hint,
}: {
  label: string;
  action: string;
  icon: ReactNode;
  squad: SquadMember[];
  exclude: (string | null)[];
  busy: boolean;
  onPick: (playerId: string) => void;
  hint?: string;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (picked) onPick(picked);
      }}
    >
      <PlayerPicker
        label={label}
        squad={squad}
        value={picked}
        onChange={setPicked}
        exclude={exclude}
      />
      {hint && <p className="text-caption text-haze">{hint}</p>}
      <Button type="submit" className="w-fit" loading={busy} disabled={!picked} icon={icon}>
        {action}
      </Button>
    </form>
  );
}

// One tap per ball: choose an extra or a wicket first if there was one, then the runs
function BallPad({
  innings,
  live,
  busy,
  onRecord,
}: {
  innings: Innings;
  live: LiveScore;
  busy: boolean;
  onRecord: RecordEvent;
}) {
  const [extra, setExtra] = useState<CricketExtra | null>(null);
  const [wicket, setWicket] = useState<Dismissal | null>(null);
  const [outId, setOutId] = useState<string | null>(null);

  const allowed = (kind: Dismissal) =>
    extra === 'wide'
      ? kind === 'stumped' || kind === 'run_out' || kind === 'hit_wicket'
      : extra === 'no_ball'
        ? kind === 'run_out'
        : true;

  const record = (runs: number) => {
    if (busy) return;
    void onRecord('ball', {
      runs,
      ...(extra ? { extra } : {}),
      ...(wicket
        ? {
            wicket: {
              kind: wicket,
              outId: wicket === 'run_out' ? (outId ?? innings.strikerId) : innings.strikerId,
            },
          }
        : {}),
    }).then((saved) => {
      if (!saved) return;
      setExtra(null);
      setWicket(null);
      setOutId(null);
    });
  };

  // Number keys score the ball on a keyboard
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Typing a name or picking from a list keeps its keys; a focused radio button does not
      const target = event.target as HTMLElement | null;
      const typing =
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLInputElement && !['radio', 'checkbox'].includes(target.type)) ||
        target?.isContentEditable === true;
      if (typing) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^[0-6]$/.test(event.key)) {
        event.preventDefault();
        record(Number(event.key));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const runsLabel =
    extra === 'wide'
      ? 'Extra runs run'
      : extra === 'bye' || extra === 'leg_bye'
        ? 'Runs run'
        : 'Runs';
  return (
    <div className="flex flex-col gap-4">
      <p className="text-small text-mist">
        <span className="font-semibold text-chalk">{live.nameOf(innings.bowlerId)}</span> to{' '}
        <span className="font-semibold text-chalk">{live.nameOf(innings.strikerId)}</span> · over{' '}
        {Math.floor(innings.balls / 6) + 1}, ball {(innings.balls % 6) + 1}
      </p>
      <Choice
        legend="Extra"
        name="extra"
        value={extra ?? 'none'}
        onChange={(value) => {
          const next = value === 'none' ? null : (value as CricketExtra);
          setExtra(next);
          if (wicket && next === 'no_ball' && wicket !== 'run_out') setWicket(null);
        }}
        options={[
          { value: 'none', label: 'None' },
          ...cricketExtras.map((value) => ({ value, label: extraLabels[value] })),
        ]}
      />
      <Choice
        legend="Wicket"
        name="wicket"
        value={wicket ?? 'none'}
        onChange={(value) => setWicket(value === 'none' ? null : (value as Dismissal))}
        options={[
          { value: 'none', label: 'Not out' },
          ...dismissals.map((kind) => ({
            value: kind,
            label: dismissalLabels[kind],
            disabled: !allowed(kind),
          })),
        ]}
      />
      {wicket === 'run_out' && (
        <Choice
          legend="Who is out"
          name="out"
          value={outId ?? innings.strikerId}
          onChange={setOutId}
          options={[innings.strikerId, innings.nonStrikerId]
            .filter((id): id is string => id !== null)
            .map((id) => ({ value: id, label: live.nameOf(id) }))}
        />
      )}
      <fieldset>
        <legend className="text-small font-semibold">{runsLabel}</legend>
        <div className="mt-2.5 grid grid-cols-4 gap-2 sm:grid-cols-7">
          {[0, 1, 2, 3, 4, 5, 6].map((runs) => (
            <button
              key={runs}
              type="button"
              disabled={busy}
              aria-keyshortcuts={String(runs)}
              onClick={() => record(runs)}
              className={cn(
                'shout h-14 rounded-control text-h3 tabular transition-[transform,translate,scale,rotate,background-color] duration-150 ease-snap active:scale-95 disabled:opacity-50',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle',
                runs === 4 || runs === 6
                  ? 'bg-flash/90 text-void hover:bg-flash'
                  : 'bg-stand text-chalk shadow-[inset_0_0_0_1px_var(--color-rail)] hover:bg-stand/70',
                wicket && 'bg-paddle text-paddle-ink hover:bg-paddle-bright',
              )}
            >
              {runs === 0 && !extra && !wicket ? '•' : runs}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="text-caption text-haze">
        {wicket
          ? `Tap the runs completed before the wicket (usually 0).`
          : 'Tap the runs to record the ball. On a keyboard, press 0 to 6.'}
      </p>
    </div>
  );
}
