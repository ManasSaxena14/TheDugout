import { isDoOrDie, type KabaddiState, type TournamentTeam } from '@thedugout/shared';
import { Coffee, Swords } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../../lib/cn';
import type { LiveScore, RecordEvent } from '../../lib/live-scoring';
import { Button } from '../ui/Button';
import { Crest } from '../ui/Crest';
import { Choice } from './Choice';
import { PlayerPicker } from './PlayerPicker';

// Both scores, where the points came from, and whose raid is next
export function KabaddiBoard({
  state,
  live,
  teams,
}: {
  state: KabaddiState;
  live: LiveScore;
  teams: Map<string, TournamentTeam>;
}) {
  const sides = [live.ctx.homeId, live.ctx.awayId];
  const raiders = Object.entries(state.raiderPoints)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 5);
  return (
    <section aria-labelledby="scoreboard" className="flex flex-col gap-4">
      <h2 id="scoreboard" className="sr-only">
        Scoreboard
      </h2>
      <div className="rounded-sheet bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-7">
        <p className="text-small text-haze">
          {state.half === 1 ? 'First half' : 'Second half'} · {state.raids.length}{' '}
          {state.raids.length === 1 ? 'raid' : 'raids'}
        </p>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4">
          {sides.map((id, index) => {
            const team = teams.get(id);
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
                {state.nextRaiding === id && (
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1 text-caption font-semibold',
                      isDoOrDie(state, id) ? 'bg-paddle text-paddle-ink' : 'bg-ice/15 text-ice',
                    )}
                  >
                    {isDoOrDie(state, id) ? 'Do-or-die raid next' : 'Raids next'}
                  </span>
                )}
              </div>
            );
          })}
          <span className="col-start-2 row-start-1 shout text-h3 text-haze">v</span>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <table className="w-full rounded-card bg-deck text-small tabular shadow-[inset_0_0_0_1px_var(--color-rail)]">
          <caption className="sr-only">Where the points came from</caption>
          <thead className="text-caption text-haze">
            <tr>
              <th scope="col" className="py-2.5 pl-4 text-left font-semibold">
                Points
              </th>
              {sides.map((id) => (
                <th
                  key={id}
                  scope="col"
                  className="max-w-24 truncate py-2.5 pr-4 text-right font-semibold"
                >
                  {teams.get(id)?.code ?? live.teamName(id)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['raid', 'Raid'],
                ['tackle', 'Tackle'],
                ['allOut', 'All out'],
                ['extra', 'Extra'],
              ] as const
            ).map(([key, label]) => (
              <tr key={key} className="shadow-[inset_0_1px_0_var(--color-rail)]">
                <th scope="row" className="py-2 pl-4 text-left font-normal text-mist">
                  {label}
                </th>
                {sides.map((id) => (
                  <td key={id} className="py-2 pr-4 text-right font-semibold text-chalk">
                    {state.breakdown[id]?.[key] ?? 0}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)]">
          <p className="text-caption font-semibold text-haze">Top raiders</p>
          {raiders.length === 0 ? (
            <p className="mt-2 text-small text-haze">No raider named yet.</p>
          ) : (
            <ol className="mt-2 flex flex-col gap-1.5 text-small tabular">
              {raiders.map(([id, points]) => (
                <li key={id} className="flex justify-between gap-3">
                  <span className="truncate text-chalk">{live.nameOf(id)}</span>
                  <span className="font-semibold text-chalk">{points}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}

// One raid at a time: who raided, the points the raider took, and whether the defence caught them
export function KabaddiPad({
  state,
  live,
  busy,
  onRecord,
}: {
  state: KabaddiState;
  live: LiveScore;
  busy: boolean;
  onRecord: RecordEvent;
}) {
  const sides = [live.ctx.homeId, live.ctx.awayId];
  const [chosen, setChosen] = useState(live.ctx.homeId);
  const raiding = state.nextRaiding ?? chosen;
  const defending = raiding === live.ctx.homeId ? live.ctx.awayId : live.ctx.homeId;
  const [raider, setRaider] = useState<string | null>(null);
  const [touch, setTouch] = useState(0);
  const [bonus, setBonus] = useState(false);
  const [outcome, setOutcome] = useState<'back' | 'tackled' | 'super'>('back');
  const doOrDie = isDoOrDie(state, raiding);

  const reset = () => {
    setRaider(null);
    setTouch(0);
    setBonus(false);
    setOutcome('back');
  };

  return (
    <div className="flex flex-col gap-5 rounded-card bg-deck p-4 shadow-[inset_0_0_0_1px_var(--color-rail)] sm:p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void onRecord('kabaddi_raid', {
            teamId: raiding,
            touch: outcome === 'back' ? touch : 0,
            bonus,
            tackled: outcome !== 'back',
            superTackle: outcome === 'super',
            ...(raider ? { raiderId: raider } : {}),
          }).then((saved) => saved && reset());
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="shout text-h3">
            {doOrDie ? 'Do-or-die raid' : 'Raid'}: {live.teamName(raiding)}
          </h3>
          {state.nextRaiding === null && (
            <Choice
              legend="First raid"
              name="first-raid"
              value={chosen}
              onChange={setChosen}
              options={sides.map((id) => ({ value: id, label: live.teamName(id) }))}
            />
          )}
        </div>
        <PlayerPicker
          key={`${raiding}-${state.raids.length}`}
          label="Raider"
          squad={live.squad(raiding)}
          value={raider}
          onChange={setRaider}
          optional
        />
        <Choice
          legend="How it ended"
          name="outcome"
          value={outcome}
          onChange={(value) => setOutcome(value as typeof outcome)}
          options={[
            { value: 'back', label: 'Raider got back' },
            { value: 'tackled', label: 'Tackled' },
            { value: 'super', label: 'Super tackle' },
          ]}
        />
        {outcome === 'back' && (
          <Choice
            legend="Touch points"
            name="touch"
            value={String(touch)}
            onChange={(value) => setTouch(Number(value))}
            options={[0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }))}
          />
        )}
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3 text-small font-semibold">
          <input
            type="checkbox"
            checked={bonus}
            onChange={(event) => setBonus(event.target.checked)}
            className="size-5 accent-[var(--color-paddle)]"
          />
          Bonus point
        </label>
        <p className="text-caption text-haze">
          {doOrDie
            ? `Two empty raids in a row: if this one is empty too, the raider is out and ${live.teamName(defending)} get a point.`
            : 'Raids alternate between the teams.'}
        </p>
        <Button
          type="submit"
          className="w-fit"
          loading={busy}
          icon={<Swords className="size-4" aria-hidden />}
        >
          Record the raid
        </Button>
      </form>

      <div className="flex flex-col gap-3 border-t border-rail pt-4">
        <p className="text-small font-semibold">Other points</p>
        <div className="flex flex-wrap gap-2">
          {sides.map((id) => (
            <Button
              key={`all-${id}`}
              variant="secondary"
              disabled={busy}
              onClick={() => void onRecord('kabaddi_all_out', { teamId: id })}
            >
              All out: +2 {live.teamName(id)}
            </Button>
          ))}
          {sides.map((id) => (
            <Button
              key={`tech-${id}`}
              variant="secondary"
              disabled={busy}
              onClick={() => void onRecord('kabaddi_technical', { teamId: id })}
            >
              Technical: +1 {live.teamName(id)}
            </Button>
          ))}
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
      </div>
    </div>
  );
}
