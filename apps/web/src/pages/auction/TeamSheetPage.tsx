import { playerCount } from '../../lib/format';
import {
  type FormationId,
  formationLabel,
  formationSlots,
  autoFill,
  formationsFor,
  type LineupSport,
  playerRoleLabels,
  type PlayerSummary,
  playingSide,
  sideNames,
  sideSizes,
  type Sport,
  suggestedOrder,
  type TeamSheet,
  type TeamSheetView,
  squadPlayers,
} from '@thedugout/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Check, GripVertical } from 'lucide-react';
import { BattingOrderIcon, LineupIcon } from '../../components/ui/icons';
import { createContext, type DragEvent, use, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Crest } from '../../components/ui/Crest';
import { Notice } from '../../components/ui/Notice';
import { PlayerPhoto } from '../../components/ui/PlayerPhoto';
import { RatingBadge } from '../../components/ui/RatingBadge';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { api, ApiError } from '../../lib/api';
import { auctionPath, useAuctionContext } from '../../lib/auctions';
import { cn } from '../../lib/cn';
import { useMoney } from '../../lib/money';

const byRating = (a: PlayerSummary, b: PlayerSummary) => (b.rating ?? 0) - (a.rating ?? 0);

// What a team does with the players it bought: the order they bat in, or the shape they line up
// in and who manages them. Saved for everyone in the league to see.
export function TeamSheetPage() {
  const { franchiseId = '' } = useParams();
  const { orgId, auction } = useAuctionContext();
  const team = auction.franchises.find((item) => item.id === franchiseId);
  const path = `${auctionPath(orgId, auction.id)}/franchises/${franchiseId}/sheet`;
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { format: money } = useMoney();
  const [draft, setDraft] = useState<TeamSheet | null>(null);
  const [error, setError] = useState<string | null>(null);

  const view = useQuery({
    queryKey: ['sheet', orgId, auction.id, franchiseId],
    queryFn: () => api<TeamSheetView>('GET', path),
  });
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: ({ sheet, confirm = false }: { sheet: TeamSheet; confirm?: boolean }) =>
      api<TeamSheetView>('PUT', path, {
        confirm,
        battingOrder: sheet.battingOrder,
        formation: sheet.formation,
        slots: sheet.slots,
        headCoachId: sheet.headCoachId,
        captainId: sheet.captainId,
        viceCaptainId: sheet.viceCaptainId,
      }),
    onSuccess: (fresh, { confirm }) => {
      queryClient.setQueryData(['sheet', orgId, auction.id, franchiseId], fresh);
      setDraft(null);
      setError(null);
      if (confirm) {
        notify(`${team?.name ?? 'Team'} side confirmed`);
        void queryClient.invalidateQueries({ queryKey: ['lineups', orgId, auction.id] });
        void navigate(`/orgs/${orgId}/auctions/${auction.id}/lineups`);
      } else {
        notify(`${team?.name ?? 'Team'} sheet saved`);
      }
    },
    onError: (failure) =>
      setError(failure instanceof ApiError ? failure.message : 'Could not save. Try again.'),
  });

  if (!team) return <Notice tone="danger">This team is not in the auction.</Notice>;
  if (view.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Loading the team sheet…
      </p>
    );
  }
  if (view.isError) return <Notice tone="danger">Could not load this team sheet.</Notice>;

  const { squad, canEdit } = view.data;
  const sheet = draft ?? view.data.sheet;
  const dirty = draft !== null;
  // A new line-up can leave the captain out of the side; whoever drops out gives up the role
  const update = (patch: Partial<TeamSheet>) => {
    const next = { ...sheet, ...patch };
    const playing = playingSide(auction.sport, next, squadPlayers(squad).length);
    if (playing) {
      if (next.captainId && !playing.has(next.captainId)) next.captainId = null;
      if (next.viceCaptainId && !playing.has(next.viceCaptainId)) next.viceCaptainId = null;
    }
    setDraft(next);
  };
  const playing = playingSide(auction.sport, sheet, squadPlayers(squad).length);
  // Once the hammer has fallen for the last time, owners lock their side in for the line-ups
  const over = auction.status === 'completed';
  const confirmed = view.data.sheet.confirmedAt !== null;

  return (
    <Leaders value={{ captainId: sheet.captainId, viceCaptainId: sheet.viceCaptainId }}>
      <div className="flex flex-col gap-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <Link
              to={`/orgs/${orgId}/auctions/${auction.id}`}
              aria-label="Back to teams"
              className="rounded-full p-2 text-haze transition-colors hover:bg-stand hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
            >
              <ArrowLeft className="size-5" aria-hidden />
            </Link>
            <Crest franchise={team} className="size-14" />
            <div className="min-w-0">
              <h2 className="shout truncate text-h2">{team.name}</h2>
              <p className="text-small text-haze tabular">
                {playerCount(squadPlayers(squad).length)}
                {team.coachCount > 0 && ' and a manager'}, {money(team.purseRemaining)} left
              </p>
            </div>
          </div>
          {canEdit && (
            <div className="flex gap-2">
              {dirty && (
                <Button variant="secondary" onClick={() => setDraft(null)}>
                  Discard
                </Button>
              )}
              {over ? (
                <Button
                  loading={save.isPending}
                  onClick={() => save.mutate({ sheet, confirm: true })}
                  icon={<Check className="size-4" aria-hidden />}
                >
                  {confirmed && !dirty ? 'Confirmed' : 'Confirm side'}
                </Button>
              ) : (
                <Button
                  disabled={!dirty}
                  loading={save.isPending}
                  onClick={() => save.mutate({ sheet })}
                >
                  {dirty ? 'Save team sheet' : 'Saved'}
                </Button>
              )}
            </div>
          )}
        </div>
        {!canEdit && (
          <Notice>Only this team&apos;s owner and the organisers can change its team sheet.</Notice>
        )}
        {over && canEdit && squad.length > 0 && (
          <Notice tone={confirmed && !dirty ? 'success' : 'info'}>
            <span className="flex flex-wrap items-center justify-between gap-3">
              {confirmed && !dirty
                ? 'Your side is locked in. Change anything and confirm again to update it.'
                : `The auction is over. Pick your ${sideNames[auction.sport]}${
                    auction.sport === 'cricket' || auction.sport === 'wrestling'
                      ? ''
                      : ', formation'
                  } and captain, then press Confirm side.`}
              <Link
                to={`/orgs/${orgId}/auctions/${auction.id}/lineups`}
                className="font-semibold text-paddle underline-offset-4 hover:underline"
              >
                Every line-up
              </Link>
            </span>
          </Notice>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
        {squad.length > 0 && (
          <CaptainPicker
            squad={squad}
            sport={auction.sport}
            playing={playing}
            captainId={sheet.captainId}
            viceCaptainId={sheet.viceCaptainId}
            editable={canEdit}
            onChange={update}
          />
        )}
        {squad.length === 0 ? (
          <Notice>
            This team has not bought anyone yet. The team sheet fills in as players are sold.
          </Notice>
        ) : auction.sport === 'cricket' ? (
          <BattingOrder
            squad={squad}
            order={sheet.battingOrder}
            editable={canEdit}
            onChange={(battingOrder) => update({ battingOrder })}
          />
        ) : auction.sport === 'wrestling' ? null : (
          <FootballSheet
            sport={auction.sport}
            sheet={sheet}
            squad={squad}
            editable={canEdit}
            onChange={update}
          />
        )}
      </div>
    </Leaders>
  );
}

// Who leads the side, shown beside their name wherever they appear on the sheet
const Leaders = createContext<{ captainId: string | null; viceCaptainId: string | null }>({
  captainId: null,
  viceCaptainId: null,
});

function CaptainPicker({
  squad,
  sport,
  playing,
  captainId,
  viceCaptainId,
  editable,
  onChange,
}: {
  squad: PlayerSummary[];
  sport: Sport;
  // The playing side, when the sheet has one; only they can lead it
  playing: Set<string> | null;
  captainId: string | null;
  viceCaptainId: string | null;
  editable: boolean;
  onChange: (patch: Partial<TeamSheet>) => void;
}) {
  // Managers run the side from the bench, so they cannot captain it, and neither can anyone
  // else on the bench
  const eligible = squad
    .filter((p) => p.role !== 'coach' && (!playing || playing.has(p.id)))
    .sort(byRating);
  const side = sideNames[sport];
  const pick = (
    label: string,
    id: string,
    value: string | null,
    other: string | null,
    key: 'captainId' | 'viceCaptainId',
  ) => (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <label htmlFor={id} className="tag text-mist">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ''}
        disabled={!editable || eligible.length === 0}
        onChange={(event) => {
          const next = event.target.value || null;
          // Choosing the vice-captain as captain swaps the two rather than refusing
          onChange(
            next && next === other
              ? { [key]: next, [key === 'captainId' ? 'viceCaptainId' : 'captainId']: value }
              : { [key]: next },
          );
        }}
        className="h-11 min-w-0 rounded-control bg-pit px-3 text-body text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] focus-visible:outline-2 focus-visible:outline-paddle disabled:text-mist"
      >
        <option value="">Not chosen</option>
        {eligible.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
  const captain = squad.find((p) => p.id === captainId);
  return (
    <section
      aria-labelledby="leaders-heading"
      className="glass flex flex-col gap-4 rounded-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="leaders-heading" className="shout text-h3">
          Captain
        </h3>
        <p className="text-small text-haze">
          {captain
            ? `${captain.name} leads the side`
            : eligible.length === 0
              ? `Pick your ${side} first, then appoint a captain from it`
              : `Appoint a captain from your ${side}`}
        </p>
      </div>
      <div className="flex flex-col gap-4 sm:flex-row">
        {pick('Captain', 'captain', captainId, viceCaptainId, 'captainId')}
        {pick('Vice-captain', 'vice-captain', viceCaptainId, captainId, 'viceCaptainId')}
      </div>
    </section>
  );
}

function LeaderMark({ playerId }: { playerId: string }) {
  const { captainId, viceCaptainId } = use(Leaders);
  const mark = playerId === captainId ? 'C' : playerId === viceCaptainId ? 'VC' : null;
  if (!mark) return null;
  return (
    <span
      title={mark === 'C' ? 'Captain' : 'Vice-captain'}
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-full px-1.5 font-mono text-caption font-semibold',
        'motion-safe:animate-[pop_var(--duration-state)_var(--ease-spring)]',
        mark === 'C' ? 'bg-paddle text-paddle-ink' : 'bg-ice/20 text-ice',
      )}
    >
      <span aria-hidden>{mark}</span>
      <span className="sr-only">{mark === 'C' ? 'Captain' : 'Vice-captain'}</span>
    </span>
  );
}

function PlayerLine({ player, index }: { player: PlayerSummary; index?: number }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      {index !== undefined && (
        <span className="shout w-7 shrink-0 text-right text-h3 text-haze tabular">{index + 1}</span>
      )}
      <PlayerPhoto
        name={player.name}
        imageUrl={player.imageUrl}
        className="size-11 shrink-0 rounded-control"
      />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 font-semibold text-chalk">
          <span className="truncate">{player.name}</span>
          <LeaderMark playerId={player.id} />
        </p>
        <p className="truncate text-small text-haze">
          {playerRoleLabels[player.role]}, {player.country}
        </p>
      </div>
      {player.rating != null && (
        <RatingBadge rating={player.rating} className="size-9 shrink-0 text-body" />
      )}
    </div>
  );
}

function BattingOrder({
  squad,
  order,
  editable,
  onChange,
}: {
  squad: PlayerSummary[];
  order: string[];
  editable: boolean;
  onChange: (order: string[]) => void;
}) {
  const byId = useMemo(() => new Map(squad.map((p) => [p.id, p])), [squad]);
  const [dragging, setDragging] = useState<number | null>(null);
  const side = sideSizes.cricket;
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    onChange(next);
  };
  const onDrop = (event: DragEvent, to: number) => {
    event.preventDefault();
    if (dragging !== null) move(dragging, to);
    setDragging(null);
  };

  return (
    <section aria-labelledby="order-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="order-heading" className="shout text-h3">
            Batting order
          </h3>
          <p className="mt-1 text-small text-haze">
            {editable
              ? 'Drag a player, or use the arrows, to change where they bat. The top eleven play; the rest wait on the bench.'
              : 'Top of the order first.'}
          </p>
        </div>
        {editable && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onChange(suggestedOrder(squad))}
            icon={<BattingOrderIcon className="size-4" aria-hidden />}
          >
            Suggest an order
          </Button>
        )}
      </div>
      <ol className="flex flex-col gap-2">
        {order.map((id, index) => {
          const player = byId.get(id);
          if (!player) return null;
          return [
            index === 0 && order.length > side && (
              <SideRule key="playing" label={sideNames.cricket} count={side} />
            ),
            index === side && (
              <SideRule key="bench" label="Bench" count={order.length - side} bench />
            ),
            <li
              key={id}
              draggable={editable}
              onDragStart={() => setDragging(index)}
              onDragOver={(event) => editable && event.preventDefault()}
              onDrop={(event) => onDrop(event, index)}
              onDragEnd={() => setDragging(null)}
              className={cn(
                'flex items-center gap-2 rounded-card bg-deck p-2.5 pr-3 shadow-[inset_0_0_0_1px_var(--color-rail)] transition-[opacity,box-shadow] duration-150',
                dragging === index && 'opacity-50',
                index >= side && 'bg-deck/50',
              )}
            >
              {editable && (
                <GripVertical className="size-5 shrink-0 cursor-grab text-smoke" aria-hidden />
              )}
              <PlayerLine player={player} index={index} />
              {editable && (
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Move ${player.name} up`}
                    className="rounded-control p-2 text-haze transition-colors hover:bg-stand hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle disabled:opacity-30"
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, index + 1)}
                    disabled={index === order.length - 1}
                    aria-label={`Move ${player.name} down`}
                    className="rounded-control p-2 text-haze transition-colors hover:bg-stand hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle disabled:opacity-30"
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </button>
                </div>
              )}
            </li>,
          ];
        })}
      </ol>
    </section>
  );
}

// Where the playing side starts and where the bench begins, in a list of players
function SideRule({ label, count, bench }: { label: string; count: number; bench?: boolean }) {
  return (
    <li role="presentation" className={cn('flex items-center gap-3 px-1', bench ? 'mt-4' : '')}>
      <span className={cn('tag font-bold', bench ? 'text-haze' : 'text-paddle')}>{label}</span>
      <span className="tag text-haze tabular">{count}</span>
      <span aria-hidden className="h-px flex-1 bg-rail" />
    </li>
  );
}

// Football, kabaddi and basketball share one sheet: a shape, a player in each place and the rest
// on the bench. Football adds a manager; kabaddi plays seven on a mat and basketball five on a
// half court.
function FootballSheet({
  sport,
  sheet,
  squad,
  editable,
  onChange,
}: {
  sport: LineupSport;
  sheet: TeamSheet;
  squad: PlayerSummary[];
  editable: boolean;
  onChange: (patch: Partial<TeamSheet>) => void;
}) {
  const kabaddi = sport === 'kabaddi';
  const court = sport === 'basketball';
  const formation = sheet.formation;
  const slots = formation ? formationSlots(formation) : [];
  const byId = new Map(squad.map((p) => [p.id, p]));
  const coaches = squad.filter((p) => p.role === 'coach');
  const outfield = squad.filter((p) => p.role !== 'coach');
  const placed = new Set(Object.values(sheet.slots).filter(Boolean));
  const bench = outfield.filter((p) => !placed.has(p.id));
  const coach = sheet.headCoachId ? byId.get(sheet.headCoachId) : undefined;

  const pickFormation = (id: FormationId) =>
    onChange({ formation: id, slots: autoFill(id, squad) });

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section aria-labelledby="pitch-heading" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 id="pitch-heading" className="shout text-h3">
            {kabaddi ? 'Playing seven' : court ? 'Starting five' : 'Formation'}
          </h3>
          {editable && formation && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onChange({ slots: autoFill(formation, squad) })}
              icon={<LineupIcon className="size-4" aria-hidden />}
            >
              {kabaddi ? 'Pick my best seven' : court ? 'Pick my best five' : 'Pick my best eleven'}
            </Button>
          )}
        </div>
        <div role="radiogroup" aria-label="Formation" className="flex flex-wrap gap-2">
          {formationsFor(sport).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={formation === id}
              disabled={!editable}
              onClick={() => pickFormation(id)}
              className={cn(
                'rounded-full px-3.5 py-2 text-small font-bold tabular transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle',
                formation === id
                  ? 'bg-paddle text-paddle-ink'
                  : 'bg-deck text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] enabled:hover:text-chalk',
                !editable && formation !== id && 'opacity-50',
              )}
            >
              {formationLabel(id)}
            </button>
          ))}
        </div>

        {!formation ? (
          <Notice>
            {kabaddi
              ? 'Choose how your seven line up; the best player for each place is picked for you. The rest of the squad is the bench.'
              : court
                ? 'Choose a line-up; the best player for each position is picked for you. The rest of the squad comes off the bench.'
                : 'Choose a formation. The best players for each position are placed for you.'}
          </Notice>
        ) : (
          <div
            className={cn(
              'relative mx-auto w-full max-w-xl overflow-hidden rounded-sheet shadow-[inset_0_0_0_1px_var(--color-rail-strong)]',
              kabaddi
                ? 'aspect-[4/3] bg-[color-mix(in_oklab,var(--color-ice)_9%,var(--color-deck))]'
                : court
                  ? 'aspect-[5/4] bg-[color-mix(in_oklab,var(--color-chalk)_6%,var(--color-deck))]'
                  : 'aspect-[3/4] bg-[color-mix(in_oklab,var(--color-paddle)_8%,var(--color-deck))]',
            )}
          >
            {court ? (
              <>
                {/* Half a court with the rim at the top: baseline, the key, its circle and the arc */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-3 rounded-[1.25rem] border-2 border-chalk/15"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute top-3 left-1/2 h-[66%] w-[84%] -translate-x-1/2 rounded-b-full border-2 border-t-0 border-chalk/15"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute top-3 left-1/2 h-[42%] w-[30%] -translate-x-1/2 border-2 border-t-0 border-chalk/20 bg-chalk/[0.04]"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute top-[calc(42%+0.75rem)] left-1/2 aspect-square w-[30%] -translate-1/2 rounded-full border-2 border-dashed border-chalk/15"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute top-[9%] left-1/2 size-5 -translate-x-1/2 rounded-full border-2 border-ice/60"
                />
              </>
            ) : kabaddi ? (
              <>
                {/* One half of a kabaddi mat: the midline at the top, then the baulk and bonus lines */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-3 rounded-[1.25rem] border-2 border-ice/25"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-3 top-3 border-t-4 border-ice/40"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-3 top-[30%] border-t-2 border-dashed border-ice/25"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-3 top-[45%] border-t-2 border-ice/20"
                />
              </>
            ) : (
              <>
                {/* Pitch markings: halfway line, centre circle and both boxes */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-3 rounded-[1.25rem] border-2 border-paddle/20"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-3 top-1/2 border-t-2 border-paddle/20"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-1/2 size-28 -translate-1/2 rounded-full border-2 border-paddle/20"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute bottom-3 left-1/2 h-[16%] w-[52%] -translate-x-1/2 border-2 border-b-0 border-paddle/20"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute top-3 left-1/2 h-[16%] w-[52%] -translate-x-1/2 border-2 border-t-0 border-paddle/20"
                />
              </>
            )}
            {slots.map((slot) => {
              const player = sheet.slots[slot.key] ? byId.get(sheet.slots[slot.key]!) : undefined;
              const wrongKind = player && player.role !== slot.group;
              return (
                <div
                  key={slot.key}
                  className="absolute flex w-[22%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-center"
                  style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
                >
                  <div
                    className={cn(
                      'relative rounded-full p-0.5',
                      player ? (wrongKind ? 'bg-ice' : 'bg-paddle') : 'bg-stand',
                    )}
                  >
                    {player ? (
                      <PlayerPhoto
                        name={player.name}
                        imageUrl={player.imageUrl}
                        className="size-11 rounded-full sm:size-13"
                      />
                    ) : (
                      <span className="flex size-11 items-center justify-center rounded-full bg-pit text-small font-bold text-haze sm:size-13">
                        {slot.label}
                      </span>
                    )}
                  </div>
                  <label className="sr-only" htmlFor={`slot-${slot.key}`}>
                    {slot.label}
                  </label>
                  <select
                    id={`slot-${slot.key}`}
                    value={sheet.slots[slot.key] ?? ''}
                    disabled={!editable}
                    onChange={(event) => {
                      const id = event.target.value || null;
                      const slotsNext = { ...sheet.slots };
                      // Taking a player already on the pitch swaps the two places
                      for (const [key, value] of Object.entries(slotsNext)) {
                        if (id && value === id) slotsNext[key] = sheet.slots[slot.key] ?? null;
                      }
                      slotsNext[slot.key] = id;
                      onChange({ slots: slotsNext });
                    }}
                    className="w-full max-w-full truncate rounded-full bg-void/85 px-2 py-1 text-center text-[0.7rem] font-semibold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] focus-visible:outline-2 focus-visible:outline-paddle disabled:appearance-none disabled:opacity-100 sm:text-small"
                  >
                    <option value="">{slot.label}</option>
                    {outfield.map((p) => (
                      <option key={p.id} value={p.id}>
                        {slot.label}: {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <aside className="flex flex-col gap-6">
        {sport === 'football' && (
          <section aria-labelledby="coach-heading" className="flex flex-col gap-3">
            <h3 id="coach-heading" className="shout text-h3">
              Manager
            </h3>
            {coaches.length === 0 ? (
              <p className="text-small text-haze">
                This team has not bought a manager. Managers come up in the auction like players.
              </p>
            ) : (
              <>
                {coach && (
                  <div className="rounded-card bg-deck p-3 shadow-[inset_0_0_0_1px_var(--color-rail)]">
                    <PlayerLine player={coach} />
                  </div>
                )}
                <label className="sr-only" htmlFor="head-coach">
                  Manager
                </label>
                <select
                  id="head-coach"
                  value={sheet.headCoachId ?? ''}
                  disabled={!editable}
                  onChange={(event) => onChange({ headCoachId: event.target.value || null })}
                  className="h-11 rounded-control bg-pit px-3 text-body text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] focus-visible:outline-2 focus-visible:outline-paddle"
                >
                  <option value="">No manager</option>
                  {coaches.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </>
            )}
          </section>
        )}
        <section aria-labelledby="bench-heading" className="flex flex-col gap-3">
          <h3 id="bench-heading" className="shout text-h3">
            Bench <span className="text-haze tabular">{bench.length}</span>
          </h3>
          <ul className="flex flex-col gap-2">
            {bench.sort(byRating).map((p) => (
              <li
                key={p.id}
                className="rounded-card bg-deck p-2.5 shadow-[inset_0_0_0_1px_var(--color-rail)]"
              >
                <PlayerLine player={p} />
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
