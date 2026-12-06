import {
  defaultMatchLength,
  type Sport,
  type TournamentFormat,
  tournamentFormatLabels,
  tournamentFormats,
  type TournamentPlan,
} from '@thedugout/shared';
import { Gavel, Trophy } from 'lucide-react';
import { cn } from '../../lib/cn';
import { type RunKind, runsTournament } from '../../lib/tournament';
import { BracketIcon } from '../ui/icons';
import { SelectedMark } from './SetupControls';

const formatHints: Record<TournamentFormat, string> = {
  league: 'Every team plays every other. The top of the table wins.',
  knockout: 'Lose once and you are out, all the way to a final.',
  league_knockout: 'A league first, then the best teams play off for the title.',
};

// The lengths a match can be, in each sport's own terms
const lengthChoices: Partial<
  Record<Sport, { key: 'overs' | 'halfMinutes'; values: number[]; unit: string }>
> = {
  cricket: { key: 'overs', values: [5, 6, 10, 20, 50], unit: 'overs' },
  kabaddi: { key: 'halfMinutes', values: [10, 15, 20], unit: 'min halves' },
  football: { key: 'halfMinutes', values: [10, 20, 30, 45], unit: 'min halves' },
};

// The first question when creating: just an auction, or an auction whose teams then play a
// tournament the host scores live
export function TournamentChoice({
  kind,
  onKind,
  plan,
  onPlan,
  sport,
  hideKind = false,
}: {
  // Adding a tournament to an existing auction: only the plan is asked for
  hideKind?: boolean;
  kind: RunKind;
  onKind: (kind: RunKind) => void;
  plan: TournamentPlan;
  onPlan: (plan: TournamentPlan) => void;
  sport: Sport;
}) {
  const update = (patch: Partial<TournamentPlan>) => onPlan({ ...plan, ...patch });
  const length = lengthChoices[sport];
  const options = [
    {
      value: 'auction' as const,
      icon: Gavel,
      title: 'Auction only',
      text: 'Run the auction. Squads, line-ups and ratings when it ends.',
    },
    {
      value: 'tournament' as const,
      icon: Trophy,
      title: 'Auction + tournament',
      text: 'Then the teams play it out: fixtures, live scoring and a points table.',
    },
    {
      value: 'tournament_only' as const,
      icon: BracketIcon,
      title: 'Tournament only',
      text: 'No auction. Enter the teams and the fixtures are drawn straight away.',
    },
  ];

  return (
    <fieldset className="flex flex-col gap-5">
      {!hideKind && (
        <>
          <legend className="tag text-mist">What are you running?</legend>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {options.map((option, index) => {
              const selected = kind === option.value;
              const Icon = option.icon;
              return (
                <label
                  key={option.value}
                  className={cn(
                    'relative flex cursor-pointer gap-4 rounded-card p-5',
                    // The odd one out fills the row until there is room for three side by side
                    index === options.length - 1 && 'sm:col-span-2 xl:col-span-1',
                    'transition-[box-shadow,background-color,transform,translate,scale,rotate] duration-200 ease-snap active:scale-[0.98]',
                    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-paddle',
                    selected
                      ? 'bg-paddle/10 shadow-[inset_0_0_0_2px_var(--color-paddle)]'
                      : 'bg-deck shadow-[inset_0_0_0_1px_var(--color-rail)] hover:shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
                  )}
                >
                  <input
                    type="radio"
                    name="run-kind"
                    checked={selected}
                    onChange={() => onKind(option.value)}
                    className="sr-only"
                  />
                  <Icon
                    aria-hidden
                    className={cn('mt-0.5 size-6 shrink-0', selected ? 'text-paddle' : 'text-haze')}
                  />
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="shout text-body leading-tight">{option.title}</span>
                    <span className="text-small text-haze">{option.text}</span>
                  </span>
                  <SelectedMark on={selected} className="absolute top-3 right-3" />
                </label>
              );
            })}
          </div>
        </>
      )}
      {runsTournament(kind) && (
        <div className="flex flex-col gap-5 rounded-card bg-deck p-5 shadow-[inset_0_0_0_1px_var(--color-rail)] motion-safe:animate-[rise_240ms_var(--ease-snap)]">
          <Chips
            label="Tournament format"
            name="tournament-format"
            value={plan.format}
            options={tournamentFormats.map((format) => ({
              value: format,
              label: tournamentFormatLabels[format],
            }))}
            onChange={(format) => update({ format })}
            hint={formatHints[plan.format]}
          />
          {plan.format !== 'knockout' && (
            <Chips
              label="League games"
              name="tournament-legs"
              value={plan.legs}
              options={[
                { value: 1, label: 'Play once' },
                { value: 2, label: 'Home and away' },
              ]}
              onChange={(legs) => update({ legs })}
            />
          )}
          {plan.format === 'league_knockout' && (
            <Chips
              label="Who goes through"
              name="tournament-playoffs"
              value={plan.playoffTeams}
              options={[
                { value: 2 as const, label: 'Top 2: a final' },
                { value: 4 as const, label: 'Top 4: semis and final' },
              ]}
              onChange={(playoffTeams) => update({ playoffTeams })}
            />
          )}
          {length && (
            <Chips
              label="Match length"
              name="tournament-length"
              value={plan.length[length.key] ?? defaultMatchLength[sport][length.key] ?? 0}
              options={length.values.map((value) => ({
                value,
                label: `${value} ${length.unit}`,
              }))}
              onChange={(value) => update({ length: { ...plan.length, [length.key]: value } })}
            />
          )}
          <p className="text-caption text-haze">
            {kind === 'tournament_only'
              ? 'The fixtures are drawn for every team as soon as you create it. You score every match live as the host.'
              : 'Fixtures are drawn for the teams that buy players once the auction ends. You score every match live as the host.'}
          </p>
        </div>
      )}
    </fieldset>
  );
}

function Chips<T extends string | number>({
  label,
  name,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  hint?: string;
}) {
  return (
    <fieldset>
      <legend className="text-small font-semibold">{label}</legend>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <label
              key={String(option.value)}
              className={cn(
                'flex h-11 cursor-pointer items-center rounded-control px-4 text-small font-semibold tabular',
                'transition-[background-color,color,box-shadow,transform,translate,scale,rotate] duration-150 ease-snap active:scale-95',
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-paddle',
                selected
                  ? 'bg-paddle text-paddle-ink'
                  : 'bg-stand text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
              )}
            >
              <input
                type="radio"
                name={name}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
      {hint && <p className="mt-2 text-caption text-haze">{hint}</p>}
    </fieldset>
  );
}
