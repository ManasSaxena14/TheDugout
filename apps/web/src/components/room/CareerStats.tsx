import { type PlayerRole, type PlayerStats } from '@leagueforge/shared';
import { cn } from '../../lib/cn';

interface Figure {
  label: string;
  value: string | number;
}

const years = (stats: PlayerStats) =>
  `${stats.seasons[0].slice(0, 4)}–${stats.seasons[1] === 'present' ? 'now' : stats.seasons[1].slice(0, 4)}`;

// The four numbers that say most about a player, picked by sport and position, and one line on
// where they come from. Four, not a box score: the room reads them from across the floor.
function keyFigures(
  role: PlayerRole,
  stats: PlayerStats,
): { figures: Figure[]; source: string } | null {
  const football = stats.football;
  if (football) {
    const coaching = football.coaching;
    if (role === 'coach' && coaching) {
      return {
        figures: [
          { label: 'European Cups', value: coaching.europeanCups },
          { label: 'Teams', value: coaching.teams.length },
          {
            label: 'Years',
            value: Number(coaching.to.slice(0, 4)) - Number(coaching.from.slice(0, 4)),
          },
          { label: 'Caps', value: football.caps },
        ],
        source: `Coaching ${coaching.from.slice(0, 4)}–${coaching.to.slice(0, 4)} · ${coaching.teams.slice(0, 3).join(', ')}`,
      };
    }
    const perGame = football.leagueApps > 0 ? football.leagueGoals / football.leagueApps : 0;
    const keeper = role === 'goalkeeper';
    return {
      figures: [
        { label: 'Club apps', value: football.leagueApps.toLocaleString('en-GB') },
        keeper
          ? { label: 'Major awards', value: football.honours.majorAwards }
          : { label: 'Club goals', value: football.leagueGoals.toLocaleString('en-GB') },
        keeper
          ? { label: 'Clubs', value: football.clubs.length }
          : { label: 'Goals a game', value: perGame.toFixed(2) },
        football.honours.ballonDor > 0
          ? { label: "Ballon d'Or", value: football.honours.ballonDor }
          : { label: 'Caps', value: football.caps },
      ],
      source: `Career ${years(stats)}${football.clubs.length > 0 ? ` · ${football.clubs.slice(0, 3).join(', ')}` : ''}`,
    };
  }
  const kabaddi = stats.kabaddi;
  if (kabaddi) {
    const perMatch = stats.matches > 0 ? kabaddi.totalPoints / stats.matches : 0;
    return {
      figures: [
        { label: 'Matches', value: stats.matches },
        { label: 'Per match', value: perMatch.toFixed(2) },
        role === 'kabaddi_defender'
          ? { label: 'Tackle pts', value: kabaddi.tacklePoints }
          : { label: 'Raid pts', value: kabaddi.raidPoints.toLocaleString('en-IN') },
        role === 'raider'
          ? { label: 'Super 10s', value: kabaddi.super10s }
          : { label: 'High 5s', value: kabaddi.high5s },
      ],
      source: `${stats.competition ?? 'League'} career to ${stats.seasons[1].slice(0, 4)}`,
    };
  }
  const basketball = stats.basketball;
  if (basketball) {
    const averages: Figure[] = (
      [
        ['PPG', basketball.ppg],
        ['RPG', basketball.rpg],
        ['APG', basketball.apg],
      ] as const
    )
      .filter(([, value]) => value !== undefined)
      .map(([label, value]) => ({ label, value: value!.toFixed(1) }));
    return {
      figures: [...averages, { label: 'Titles', value: basketball.championships }].slice(0, 4),
      source: `${stats.competition ?? 'League'} career · ${years(stats)}`,
    };
  }
  const wrestling = stats.wrestling;
  if (wrestling) {
    return {
      figures: [
        { label: 'Finisher', value: wrestling.finisher },
        { label: 'In the ring', value: years(stats) },
      ],
      source: '',
    };
  }
  const { bat, bowl } = stats;
  const batting: Figure[] = bat
    ? [
        { label: 'Runs', value: bat.runs.toLocaleString('en-IN') },
        { label: 'Average', value: bat.avg.toFixed(1) },
        { label: 'Strike rate', value: bat.sr.toFixed(1) },
        { label: 'Best', value: `${bat.hs}${bat.hsNotOut ? '*' : ''}` },
      ]
    : [];
  const bowling: Figure[] = bowl
    ? [
        { label: 'Wickets', value: bowl.wkts },
        { label: 'Economy', value: bowl.econ.toFixed(2) },
        { label: 'Average', value: bowl.avg === null ? '–' : bowl.avg.toFixed(1) },
        { label: 'Best', value: bowl.best },
      ]
    : [];
  const figures =
    role === 'bowler'
      ? bowling
      : role === 'all_rounder' && bowling.length > 0
        ? [batting[0], batting[2], bowling[0], bowling[1]].filter((f): f is Figure => Boolean(f))
        : role === 'wicket_keeper'
          ? [
              ...batting.slice(0, 3),
              { label: 'Dismissals', value: stats.catches + stats.stumpings },
            ]
          : batting;
  if (figures.length === 0) return null;
  return {
    figures,
    source: `${stats.competition ?? 'League'} career · ${stats.matches} matches · ${years(stats)}`,
  };
}

// The figures as a single row of cells split by hairlines, with where they come from beneath
export function CareerStats({ role, stats }: { role: PlayerRole; stats: PlayerStats | null }) {
  const key = stats ? keyFigures(role, stats) : null;
  if (!key) return null;
  return (
    <div className="flex flex-col gap-3">
      <dl
        className={cn(
          'grid overflow-hidden rounded-card bg-pit/50 shadow-[inset_0_0_0_1px_var(--color-rail)]',
          key.figures.length === 2 ? 'grid-cols-2' : 'grid-cols-2 @lg:grid-cols-4',
        )}
      >
        {key.figures.map((figure, i) => (
          <div
            key={figure.label}
            className={cn(
              'min-w-0 px-4 py-3',
              // Hairlines between cells, across both the two-up and four-up layouts
              i % 2 === 1 && 'shadow-[inset_1px_0_0_var(--color-rail)]',
              i >= 2 &&
                'shadow-[inset_0_1px_0_var(--color-rail)] @lg:shadow-[inset_1px_0_0_var(--color-rail)]',
              i === 3 &&
                'shadow-[inset_1px_1px_0_var(--color-rail)] @lg:shadow-[inset_1px_0_0_var(--color-rail)]',
            )}
          >
            <dt className="tag truncate text-haze">{figure.label}</dt>
            <dd
              className={cn(
                'shout mt-1 truncate leading-tight tabular',
                String(figure.value).length > 9 ? 'text-body' : 'text-h3',
              )}
            >
              {figure.value}
            </dd>
          </div>
        ))}
      </dl>
      {key.source && <p className="tag truncate text-smoke">{key.source}</p>}
    </div>
  );
}
