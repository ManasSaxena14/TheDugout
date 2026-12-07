import {
  type AuctionPreset,
  bidClockOptions,
  formatMoney,
  type PresetMode,
  managerSeats,
} from '@thedugout/shared';
import { Check, Minus, Plus } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { cn } from '../../lib/cn';
import { Crest } from '../ui/Crest';

// A league's teams as a grid of crests; picking one makes the creator its owner
export function FranchisePicker({
  preset,
  value,
  onChange,
}: {
  preset: AuctionPreset;
  value: string | null;
  onChange: (code: string | null) => void;
}) {
  return (
    <fieldset>
      <legend className="tag text-mist">01 · Pick your franchise</legend>
      <div className="stagger mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4 xl:grid-cols-5">
        {preset.teams.map((team) => {
          const selected = value === team.code;
          return (
            <label
              key={team.code}
              className={cn(
                'group relative flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-card px-2 py-4 text-center',
                'transition-[box-shadow,background-color,transform,translate,scale,rotate] duration-200 ease-snap active:scale-[0.97]',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-paddle',
                selected
                  ? 'bg-paddle/10 shadow-[inset_0_0_0_2px_var(--color-paddle)]'
                  : 'bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)] hover:bg-stand hover:shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
              )}
            >
              <input
                type="radio"
                name="franchise"
                checked={selected}
                onChange={() => onChange(team.code)}
                className="sr-only"
              />
              <Crest
                franchise={team}
                className="size-12 transition-transform duration-200 ease-spring group-hover:-translate-y-0.5 sm:size-14"
              />
              <span className="shout text-small leading-none">{team.code}</span>
              <span className="line-clamp-1 text-caption text-haze">{team.name}</span>
              <SelectedMark on={selected} className="absolute top-2 right-2" />
            </label>
          );
        })}
        <label
          className={cn(
            'relative flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-card px-3 py-4 text-center',
            'transition-[box-shadow,background-color] duration-200 ease-snap',
            'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-paddle',
            value === null
              ? 'bg-paddle/10 shadow-[inset_0_0_0_2px_var(--color-paddle)]'
              : 'shadow-[inset_0_0_0_1px_var(--color-rail)] hover:bg-stand',
          )}
        >
          <input
            type="radio"
            name="franchise"
            checked={value === null}
            onChange={() => onChange(null)}
            className="sr-only"
          />
          <span className="text-small font-semibold">No team</span>
          <span className="text-caption text-haze">Run the room only</span>
          <SelectedMark on={value === null} className="absolute top-2 right-2" />
        </label>
      </div>
    </fieldset>
  );
}

// The three ways to play a league, as cards led by the squad size
export function FormatPicker({
  preset,
  value,
  onChange,
}: {
  preset: AuctionPreset;
  value: PresetMode['mode'];
  onChange: (mode: PresetMode) => void;
}) {
  return (
    <fieldset>
      <legend className="tag text-mist">02 · Choose a format</legend>
      <div className="stagger mt-4 grid gap-2.5 sm:grid-cols-3">
        {preset.modes.map((mode) => {
          const selected = value === mode.mode;
          return (
            <label
              key={mode.mode}
              className={cn(
                'spotlight relative flex cursor-pointer flex-col gap-3 rounded-card p-5',
                'transition-[box-shadow,background-color,transform,translate,scale,rotate] duration-200 ease-snap active:scale-[0.98]',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-paddle',
                selected
                  ? 'bg-paddle/10 shadow-[inset_0_0_0_2px_var(--color-paddle)]'
                  : 'bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)] hover:shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
              )}
            >
              <input
                type="radio"
                name="format"
                checked={selected}
                onChange={() => onChange(mode)}
                className="sr-only"
              />
              <span className="flex items-start justify-between gap-2">
                <span
                  className={cn(
                    'font-display text-[2.75rem] leading-none font-extrabold tabular transition-colors duration-200',
                    selected ? 'text-paddle' : 'text-chalk',
                  )}
                >
                  {mode.squadMax + managerSeats(preset.sport)}
                </span>
                <SelectedMark on={selected} />
              </span>
              <span className="shout text-body leading-tight">{mode.label}</span>
              <dl className="grid gap-1 text-small">
                <Fact label="Purse">{formatMoney(mode.purse, preset.currency)}</Fact>
                <Fact label="Squad" extra={preset.sport === 'football' ? '+ 1 manager' : undefined}>
                  {mode.squadMin === mode.squadMax
                    ? `${mode.squadMax} players`
                    : `${mode.squadMin}–${mode.squadMax} players`}
                </Fact>
                <Fact
                  label="Pool"
                  extra={mode.coaches > 0 ? `+ ${mode.coaches} managers` : undefined}
                >
                  {mode.poolSize === null ? 'All' : 'Random'} {mode.players}
                </Fact>
              </dl>
            </label>
          );
        })}
      </div>
      <p className="mt-3 text-small text-haze">
        Mini and sprint pools are drawn at random with the league’s mix of roles, so every team can
        build a whole side. Two fifths of each pool come from the league’s best players.
        {preset.sport === 'football' &&
          ' Every football pool has a manager for each team and two more. The manager runs the side from the touchline: bought on top of the squad, never in the starting XI.'}
      </p>
    </fieldset>
  );
}

function Fact({
  label,
  extra,
  children,
}: {
  label: string;
  extra?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-haze">{label}</dt>
      <dd className="text-right font-semibold whitespace-nowrap tabular">
        {children}
        {extra && <span className="block font-normal text-mist">{extra}</span>}
      </dd>
    </div>
  );
}

export function SelectedMark({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-6 items-center justify-center rounded-full transition-[transform,translate,scale,rotate,opacity,background-color] duration-200 ease-spring',
        on ? 'scale-100 bg-paddle text-paddle-ink opacity-100' : 'scale-50 bg-stand opacity-0',
        className,
      )}
    >
      <Check className="size-4" />
    </span>
  );
}

// Seconds each bid gives the room, as a row of chips
export function ClockChips({
  value,
  onChange,
}: {
  value: number;
  onChange: (seconds: number) => void;
}) {
  return (
    <fieldset>
      <legend className="text-small font-semibold">Time per bid</legend>
      <div className="mt-2.5 grid grid-cols-6 gap-1.5">
        {bidClockOptions.map((seconds) => {
          const selected = value === seconds;
          return (
            <label
              key={seconds}
              className={cn(
                'flex h-11 cursor-pointer items-center justify-center rounded-control text-small font-semibold tabular',
                'transition-[background-color,color,box-shadow,transform,translate,scale,rotate] duration-150 ease-snap active:scale-95',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-paddle',
                selected
                  ? 'bg-paddle text-paddle-ink'
                  : 'bg-stand text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
              )}
            >
              <input
                type="radio"
                name="bid-clock"
                checked={selected}
                onChange={() => onChange(seconds)}
                className="sr-only"
              />
              {seconds}s
            </label>
          );
        })}
      </div>
      <p className="mt-2 text-caption text-haze">Every bid restarts the clock.</p>
    </fieldset>
  );
}

export function Switch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-small font-semibold">
          {label}
        </label>
        <p id={`${id}-hint`} className="text-caption text-haze">
          {hint}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-hint`}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ease-snap',
          // A wider hit area than the track, so the switch meets the 44px target
          'before:absolute before:-inset-2 before:content-[""]',
          checked ? 'bg-paddle' : 'bg-tier shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
        )}
      >
        <span
          className={cn(
            'absolute top-1 left-1 size-5 rounded-full transition-transform duration-200 ease-spring',
            checked ? 'translate-x-5 bg-paddle-ink' : 'translate-x-0 bg-mist',
          )}
        />
      </button>
    </div>
  );
}

// How many overseas players a squad may hold, or no limit
export function OverseasStepper({
  value,
  usual,
  squadMax,
  onChange,
}: {
  value: number | null;
  usual: number;
  squadMax: number;
  onChange: (value: number | null) => void;
}) {
  const shown = value ?? usual;
  const step = (by: number) => onChange(Math.min(squadMax, Math.max(0, shown + by)));
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-small font-semibold">Overseas per squad</span>
        <span className="text-caption text-haze">Usual {usual}</span>
      </div>
      <div className="flex items-center gap-2">
        <div
          className={cn(
            'flex h-11 flex-1 items-center justify-between rounded-control bg-stand shadow-[inset_0_0_0_1px_var(--color-rail)] transition-opacity duration-200',
            value === null && 'opacity-40',
          )}
        >
          <button
            type="button"
            aria-label="Fewer overseas players"
            disabled={value === null || shown <= 0}
            onClick={() => step(-1)}
            className="flex size-11 items-center justify-center rounded-control text-mist transition-[color,scale] duration-150 ease-snap enabled:hover:text-chalk enabled:active:scale-90 disabled:text-smoke"
          >
            <Minus className="size-4" aria-hidden />
          </button>
          <output aria-live="polite" className="font-display text-h3 font-extrabold tabular">
            {value === null ? '∞' : shown}
          </output>
          <button
            type="button"
            aria-label="More overseas players"
            disabled={value === null || shown >= squadMax}
            onClick={() => step(1)}
            className="flex size-11 items-center justify-center rounded-control text-mist transition-[color,scale] duration-150 ease-snap enabled:hover:text-chalk enabled:active:scale-90 disabled:text-smoke"
          >
            <Plus className="size-4" aria-hidden />
          </button>
        </div>
        <button
          type="button"
          aria-pressed={value === null}
          onClick={() => onChange(value === null ? usual : null)}
          className={cn(
            'h-11 rounded-control px-4 text-small font-semibold transition-[background-color,color,transform,translate,scale,rotate] duration-150 ease-snap active:scale-95',
            value === null
              ? 'bg-paddle text-paddle-ink'
              : 'bg-stand text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
          )}
        >
          No limit
        </button>
      </div>
    </div>
  );
}
