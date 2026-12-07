import { playerCount } from '../../lib/format';
import {
  type FranchiseSummary,
  formationLabel,
  formationSlots,
  type LineupsView,
  playerRoleLabels,
  type PlayerSummary,
  sideNames,
  sideSizes,
  type Sport,
  squadPlayers,
  suggestedSheet,
  type TeamSheet,
  type TeamReview,
  type TeamSheetView,
} from '@thedugout/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, Hourglass } from 'lucide-react';
import { Link } from 'react-router';
import { Crest } from '../../components/ui/Crest';
import { Notice } from '../../components/ui/Notice';
import { PlayerPhoto } from '../../components/ui/PlayerPhoto';
import { Spinner } from '../../components/ui/Spinner';
import { api } from '../../lib/api';
import { auctionPath, useAuctionContext } from '../../lib/auctions';
import { useCurrentUser } from '../../lib/auth';
import { cn } from '../../lib/cn';
import { gradeTone, useReview } from '../../lib/review';
import { useTitle } from '../../lib/useTitle';

interface Placed {
  label: string;
  player: PlayerSummary;
}

// The side as it stands on the sheet, in batting order or position order, and who sits out
function sideOf(
  sport: Sport,
  sheet: Omit<TeamSheet, 'updatedAt' | 'confirmedAt'>,
  squad: PlayerSummary[],
): { playing: Placed[]; bench: PlayerSummary[]; coach: PlayerSummary | undefined } {
  const byId = new Map(squad.map((p) => [p.id, p]));
  // The manager named on the sheet, or else the one the team bought
  const coach =
    (sheet.headCoachId ? byId.get(sheet.headCoachId) : undefined) ??
    squad.find((p) => p.role === 'coach');
  let playing: Placed[];
  if (sheet.formation) {
    playing = formationSlots(sheet.formation).flatMap((slot) => {
      const player = byId.get(sheet.slots[slot.key] ?? '');
      return player ? [{ label: slot.label, player }] : [];
    });
  } else {
    const order = sport === 'cricket' ? sheet.battingOrder : squadPlayers(squad).map((p) => p.id);
    playing = order
      .slice(0, sport === 'cricket' ? sideSizes.cricket : order.length)
      .flatMap((id, i) => {
        const player = byId.get(id);
        return player ? [{ label: String(i + 1), player }] : [];
      });
  }
  const used = new Set([...playing.map((p) => p.player.id), coach?.id]);
  return { playing, bench: squad.filter((p) => !used.has(p.id)), coach };
}

// Every team's side next to the others once the auction is over: who plays, in what shape, who
// leads them and who waits on the bench. Each owner locks theirs in from the team sheet; until
// then the page shows where they have got to, and refreshes itself as sides come in.
export function LineupsPage() {
  const { orgId, auction } = useAuctionContext();
  useTitle(`${auction.name} line-ups`);
  const { data: user } = useCurrentUser();
  const lineups = useQuery({
    queryKey: ['lineups', orgId, auction.id],
    queryFn: () => api<LineupsView>('GET', `${auctionPath(orgId, auction.id)}/lineups`),
    refetchInterval: (query) =>
      query.state.data?.teams.every((team) => team.sheet.confirmedAt) ? false : 5000,
  });
  // Once the auction is over every side is scored out of 100, and the best leads the page
  const review = useReview(auctionPath(orgId, auction.id), auction.status === 'completed');

  if (lineups.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading the line-ups…
      </p>
    );
  }
  if (lineups.isError) return <Notice tone="danger">Could not load the line-ups.</Notice>;

  const scores = new Map(
    (review.data?.teams ?? []).map((card, index) => [card.franchiseId, { card, rank: index + 1 }]),
  );
  const teams = [...lineups.data.teams].sort(
    (a, b) =>
      (scores.get(a.sheet.franchiseId)?.rank ?? Infinity) -
      (scores.get(b.sheet.franchiseId)?.rank ?? Infinity),
  );
  const franchises = new Map(auction.franchises.map((team) => [team.id, team]));
  const locked = teams.filter((team) => team.sheet.confirmedAt).length;
  const mine = teams.find(
    (team) => franchises.get(team.sheet.franchiseId)?.owner?.userId === user?.id,
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="shout text-h2">Line-ups</h2>
          <p className="mt-1 text-body text-haze tabular">
            {scores.size > 0 && teams.length > 1 ? 'Best rated first. ' : ''}
            {teams.length === 0
              ? 'No team bought anyone.'
              : locked === teams.length
                ? teams.length === 1
                  ? 'The only side is locked in.'
                  : `All ${teams.length} sides are locked in.`
                : `${locked} of ${teams.length} sides locked in. The rest show up as their owners confirm.`}
          </p>
        </div>
        {mine && !mine.sheet.confirmedAt && auction.status === 'completed' && (
          <Link
            to={`/orgs/${orgId}/auctions/${auction.id}/teams/${mine.sheet.franchiseId}`}
            className="inline-flex h-11 items-center gap-2 rounded-control bg-paddle px-5 text-body font-semibold text-paddle-ink transition-[transform,translate,scale,rotate,background-color] duration-150 hover:bg-paddle-bright active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle"
          >
            Pick your side
          </Link>
        )}
      </div>

      <ol className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
        {teams.map((view) => {
          const team = franchises.get(view.sheet.franchiseId);
          if (!team) return null;
          return (
            <li key={view.sheet.franchiseId} className="min-w-0">
              <LineupCard
                view={view}
                team={team}
                sport={auction.sport}
                score={scores.get(view.sheet.franchiseId)}
              />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function LineupCard({
  view,
  team,
  sport,
  score,
}: {
  view: TeamSheetView;
  team: FranchiseSummary;
  sport: Sport;
  score: { card: TeamReview; rank: number } | undefined;
}) {
  const confirmed = view.sheet.confirmedAt !== null;
  // A team still picking shows the sheet so far, or the natural side if it has not started
  const sheet =
    confirmed || view.sheet.updatedAt
      ? view.sheet
      : suggestedSheet(sport, view.sheet.franchiseId, view.squad);
  const { playing, bench, coach } = sideOf(sport, sheet, view.squad);

  return (
    <article
      aria-label={team.name}
      className="flex h-full flex-col overflow-hidden rounded-sheet bg-deck shadow-[inset_0_0_0_1px_var(--color-rail-strong)]"
      style={{ borderTop: `3px solid ${team.primaryColor}` }}
    >
      <header className="flex items-center gap-4 p-5 sm:p-6">
        <Crest franchise={team} className="size-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <h3 className="shout truncate text-h3 text-chalk">{team.name}</h3>
          <p className="mt-1 flex min-w-0 items-center gap-2 text-small text-haze">
            <span className="truncate">
              {team.bot ? 'Bot' : (team.owner?.displayName ?? 'No owner')}
            </span>
            <span
              className={cn(
                'tag inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-bold',
                confirmed
                  ? 'bg-paddle/15 text-paddle'
                  : 'text-haze shadow-[inset_0_0_0_1px_var(--color-rail)]',
              )}
            >
              {confirmed ? (
                <Check className="size-3.5" aria-hidden />
              ) : (
                <Hourglass className="size-3.5 motion-safe:animate-pulse" aria-hidden />
              )}
              {confirmed ? 'Locked in' : 'Picking'}
            </span>
          </p>
        </div>
        {score && (
          <div className="shrink-0 text-right">
            <p className="tag text-haze tabular">#{score.rank}</p>
            <p className="flex items-baseline justify-end gap-1">
              <span
                className={cn(
                  'shout text-[2.5rem] leading-none tabular',
                  gradeTone(score.card.grade),
                )}
              >
                {score.card.score}
              </span>
              <span className="text-small text-haze">/100</span>
            </p>
            <p className={cn('tag font-bold', gradeTone(score.card.grade))}>
              Grade {score.card.grade}
            </p>
          </div>
        )}
      </header>

      <div
        className={cn(
          'flex flex-1 flex-col gap-4 px-5 pb-5 sm:px-6 sm:pb-6',
          !confirmed && 'opacity-75',
        )}
      >
        <p className="flex items-baseline justify-between gap-2 border-y border-rail py-2.5">
          <span className="tag font-bold text-paddle">
            {sheet.formation || (sport === 'cricket' && view.squad.length >= sideSizes.cricket)
              ? sideNames[sport]
              : 'Squad'}
          </span>
          <span className="tag text-haze">
            {sheet.formation ? formationLabel(sheet.formation) : playerCount(playing.length)}
          </span>
        </p>
        {sport === 'football' && (
          <div className="flex items-center gap-3 rounded-control bg-pit/60 px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-rail)]">
            {coach ? (
              <>
                <PlayerPhoto
                  name={coach.name}
                  imageUrl={coach.imageUrl}
                  accent={team.primaryColor}
                  className="size-11 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-semibold text-chalk">
                    {coach.name}
                  </span>
                  <span className="block truncate text-caption text-haze">
                    Manager, on the touchline
                  </span>
                </span>
                <span className="tag inline-flex h-6 shrink-0 items-center rounded-full px-2 font-bold text-mist shadow-[inset_0_0_0_1px_var(--color-rail-strong)]">
                  MGR
                </span>
              </>
            ) : (
              <span className="text-small text-haze">No manager signed</span>
            )}
          </div>
        )}
        <ol className="flex flex-col gap-1.5">
          {playing.map(({ label, player }) => (
            <li key={player.id} className="flex items-center gap-3 py-1">
              <span className="w-7 shrink-0 text-right text-small font-semibold text-haze tabular">
                {label}
              </span>
              <PlayerPhoto
                name={player.name}
                imageUrl={player.imageUrl}
                accent={team.primaryColor}
                className="size-11 shrink-0"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold text-chalk">
                  {player.name}
                </span>
                <span className="block truncate text-caption text-haze">
                  {playerRoleLabels[player.role]}
                </span>
              </span>
              {player.id === sheet.captainId && <Mark>C</Mark>}
              {player.id === sheet.viceCaptainId && <Mark vice>VC</Mark>}
            </li>
          ))}
        </ol>
        {bench.length > 0 && (
          <div className="mt-auto border-t border-rail pt-3">
            <p className="tag text-haze tabular">Bench · {bench.length}</p>
            <p className="mt-1 text-small leading-relaxed text-mist">
              {bench.map((p) => `${p.name} (${playerRoleLabels[p.role]})`).join(', ')}
            </p>
          </div>
        )}
      </div>
    </article>
  );
}

function Mark({ children, vice }: { children: string; vice?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center rounded-full px-2 text-caption font-bold',
        vice ? 'bg-ice/20 text-ice' : 'bg-paddle text-paddle-ink',
      )}
      title={vice ? 'Vice-captain' : 'Captain'}
    >
      {children}
    </span>
  );
}
