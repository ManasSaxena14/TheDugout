import {
  type Currency,
  currencies,
  moneyUnits,
  type Sport,
  sportLabels,
  sports,
} from '@thedugout/shared';
import { MAX_TEAMS, palette, resize, type ScratchPlan } from '../../lib/scratch-room';
import { SelectField, TextField } from '../ui/Field';
import { ClockChips, Switch } from './SetupControls';

const number = (value: string) => (value === '' ? 0 : Number(value));

export function ScratchRoomFields({
  plan,
  onChange,
  errors,
  teamsOnly = false,
}: {
  plan: ScratchPlan;
  onChange: (plan: ScratchPlan) => void;
  errors: Record<string, string>;
  // A tournament on its own has no purse, squads or clock: only the sport and the teams
  teamsOnly?: boolean;
}) {
  const set = (patch: Partial<ScratchPlan>) => onChange({ ...plan, ...patch });
  const unit = moneyUnits(plan.currency).large;
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="rules-heading" className="flex flex-col gap-4">
        <h2 id="rules-heading" className="tag text-mist">
          {teamsOnly ? '01 · The sport' : '01 · The rules'}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Sport"
            value={plan.sport}
            onChange={(event) => set({ sport: event.target.value as Sport })}
          >
            {sports.map((sport) => (
              <option key={sport} value={sport}>
                {sportLabels[sport]}
              </option>
            ))}
          </SelectField>
          {!teamsOnly && (
            <>
              <SelectField
                label="Currency"
                value={plan.currency}
                onChange={(event) => set({ currency: event.target.value as Currency })}
              >
                {currencies.map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </SelectField>
              <TextField
                label={`Purse per team (${unit.label})`}
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={plan.purse / unit.value || ''}
                onChange={(event) =>
                  set({ purse: Math.round(number(event.target.value) * unit.value) })
                }
                error={errors['rules.purse']}
              />
              <TextField
                label="Overseas per squad"
                type="number"
                inputMode="numeric"
                min={0}
                placeholder="No limit"
                value={plan.overseasMax ?? ''}
                onChange={(event) =>
                  set({
                    overseasMax: event.target.value === '' ? null : number(event.target.value),
                  })
                }
                error={errors['rules.overseasMax']}
              />
              <TextField
                label="Fewest players a team"
                type="number"
                inputMode="numeric"
                min={1}
                max={40}
                value={plan.squadMin || ''}
                onChange={(event) => set({ squadMin: number(event.target.value) })}
                error={errors['rules.squadMin']}
              />
              <TextField
                label="Most players a team"
                type="number"
                inputMode="numeric"
                min={1}
                max={40}
                value={plan.squadMax || ''}
                onChange={(event) => set({ squadMax: number(event.target.value) })}
                error={errors['rules.squadMax']}
              />
            </>
          )}
        </div>
        {!teamsOnly && (
          <>
            <ClockChips value={plan.bidSeconds} onChange={(bidSeconds) => set({ bidSeconds })} />
            <div className="flex flex-col gap-3">
              <Switch
                label="Sealed bids"
                hint="Each team bids once, blind; the highest bid wins at the hammer."
                checked={plan.format === 'sealed'}
                onChange={(sealed) => set({ format: sealed ? 'sealed' : 'open' })}
              />
              <Switch
                label="Unsold come back"
                hint="Unsold players return for another round at the end."
                checked={plan.unsoldReturn}
                onChange={(unsoldReturn) => set({ unsoldReturn })}
              />
              <Switch
                label="Hide upcoming players"
                hint="Players are called at random; bidders see only who has been called."
                checked={plan.hideUpcoming}
                onChange={(hideUpcoming) => set({ hideUpcoming })}
              />
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="teams-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="teams-heading" className="tag text-mist">
            02 · The teams
          </h2>
          <TextField
            label="How many"
            type="number"
            inputMode="numeric"
            min={2}
            max={MAX_TEAMS}
            className="w-24"
            value={plan.teamNames.length}
            onChange={(event) =>
              set({
                teamNames: resize(
                  plan.teamNames,
                  Math.min(MAX_TEAMS, Math.max(2, number(event.target.value))),
                ),
              })
            }
          />
        </div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {plan.teamNames.map((name, i) => (
            <li key={i} className="flex items-center gap-2">
              <span
                aria-hidden
                className="size-3 shrink-0 rounded-full"
                style={{ backgroundColor: palette[i % palette.length] }}
              />
              <input
                aria-label={`Team ${i + 1} name`}
                value={name}
                maxLength={60}
                onChange={(event) =>
                  set({
                    teamNames: plan.teamNames.map((n, j) => (j === i ? event.target.value : n)),
                  })
                }
                className="h-11 min-w-0 flex-1 rounded-control bg-pit px-3 text-small text-chalk shadow-[inset_0_0_0_1.5px_var(--color-rail-strong)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-paddle)] focus-visible:outline-none"
              />
            </li>
          ))}
        </ul>
        {errors.teams && <p className="text-small text-paddle">{errors.teams}</p>}
      </section>
    </div>
  );
}
