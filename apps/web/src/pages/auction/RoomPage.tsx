import {
  type AuctionDetail,
  type AuctionReport,
  bidBlocker,
  type BidRejection,
  bidRejectionMessages,
  type FranchiseSummary,
  formatMoney,
  type LiveLot,
  type LiveResult,
  type LiveSettingsInput,
  type LiveSnapshot,
  type SaleCommentary,
  liveTiming,
  nextBid,
  type PlayerPage,
  playerRoleLabels,
  sideNames,
  teamsInPlay,
  managerSeats,
  mostTeamCanBid,
} from '@thedugout/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BarChart3,
  Flag,
  Gavel,
  ListOrdered,
  Lock,
  Mic,
  MicOff,
  MonitorPlay,
  Pause,
  Play,
  SkipForward,
  Shirt,
  Undo2,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { AutoBid } from '../../components/room/AutoBid';
import { StartAuctionSheet } from '../../components/room/StartAuction';
import { runBy } from '../../lib/run-by';
import { Countdown } from '../../components/room/Countdown';
import { NewsTicker } from '../../components/room/NewsTicker';
import { ScoutNote } from '../../components/room/ScoutNote';
import { PlayerListSheet } from '../../components/room/PlayerList';
import { PlayerStage } from '../../components/room/PlayerStage';
import { RollingPrice } from '../../components/room/RollingPrice';
import {
  BetweenLots,
  BidTrail,
  RailHeading,
  type TrailBid,
  UpNext,
} from '../../components/room/RoomSides';
import { SealedBid } from '../../components/room/SealedBid';
import { HammerOverlay } from '../../components/room/HammerOverlay';
import { TeamsPanel } from '../../components/room/TeamsPanel';
import { Button } from '../../components/ui/Button';
import { CompetitionLogo } from '../../components/ui/CompetitionLogo';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Crest } from '../../components/ui/Crest';
import { Notice } from '../../components/ui/Notice';
import { Spinner } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { Announcer, spokenMoney } from '../../lib/announcer';
import { api, ApiError } from '../../lib/api';
import { auctionPath, useAuction, useHeldInAuction } from '../../lib/auctions';
import { useCurrentUser } from '../../lib/auth';
import { cn } from '../../lib/cn';
import { type Connection, useLiveRoom } from '../../lib/live';
import { MoneyContext } from '../../lib/money';
import { keys } from '../../lib/query';
import { type SaleRecord, saleRecord } from '../../lib/auction-record';
import { RoomSound } from '../../lib/room-sound';
import { useTitle } from '../../lib/useTitle';
import { RoomSettings } from '../../components/room/RoomSettings';

// How long the voice holds the next player's introduction for a sale's commentary
const COMMENTARY_WAIT_MS = 2500;

const connectionNotice: Partial<Record<Connection, string>> = {
  quiet: 'Your connection has gone quiet. Bidding is off on this screen until it catches up.',
  reconnecting: 'Reconnecting… bidding is off on this screen until the room is back.',
  offline: 'You are offline. Bidding is off until the connection is back.',
};

function statusOf(snapshot: LiveSnapshot | null): [string, string] {
  if (!snapshot) return ['Not started', 'bg-stand text-mist'];
  if (snapshot.phase === 'bidding') return ['Live', 'bg-ice text-ice-ink'];
  if (snapshot.phase === 'paused') return ['Paused', 'bg-chalk text-void'];
  if (snapshot.phase === 'ended') return ['Finished', 'bg-stand text-mist'];
  return ['Between lots', 'bg-ice text-ice-ink'];
}

// The room keeps a little memory of its own: which teams take part, what each lot has drawn and
// what the voice has already said, so that nothing is announced twice after a reconnect
function useTeamsInPlay(auction: AuctionDetail | undefined, snapshot: LiveSnapshot | null) {
  return useMemo(() => {
    const all = auction?.franchises ?? [];
    if (snapshot) return all.filter((team) => team.id in snapshot.teams);
    return teamsInPlay(all.map((team) => ({ ...team, ownerUserId: team.owner?.userId ?? null })));
  }, [auction, snapshot]);
}

// A side column of the room on wide screens: a darker, recessed well with a hairline edge,
// so the teams and the paddle read as their own places beside the stage
const well =
  'lg:rounded-sheet lg:bg-pit/70 lg:p-4 lg:shadow-[inset_0_0_0_1px_var(--color-rail),inset_0_18px_40px_-28px_rgb(0_0_0/0.9)]';

// Short words for the bid button when a team cannot take the lot
const blockedLabels: Partial<Record<BidRejection, string>> = {
  insufficient_purse: 'Purse too low',
  purse_reserve: 'Purse kept for the squad',
  squad_full: 'Squad full',
  manager_only: 'Only a manager now',
  coach_full: 'Manager signed',
  overseas_full: 'Overseas places full',
};

export function RoomPage() {
  const { orgId = '', auctionId = '' } = useParams();
  const auctionQuery = useAuction(orgId, auctionId);
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const sound = useRef(new RoomSound());
  const voice = useRef(new Announcer());
  // Sound and voice are on in every room; either can be turned off for the visit
  const [soundOn, setSoundOn] = useState(true);
  const [voiceOn, setVoiceOn] = useState(Announcer.supported());
  const [result, setResult] = useState<LiveResult | null>(null);
  // Set when the sale on screen beat every price paid before it
  const [record, setRecord] = useState<SaleRecord | null>(null);
  const topBuysRef = useRef<AuctionReport['topBuys'] | undefined>(undefined);
  // Every result this screen has seen, newest first, for the news ticker
  const [recent, setRecent] = useState<LiveResult[]>([]);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [bidError, setBidError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [alert, setAlert] = useState('');
  const [trail, setTrail] = useState<{ playerId: string | null; bids: TrailBid[] }>({
    playerId: null,
    bids: [],
  });
  // Sealed bids this screen has put in, by team and lot; the server never repeats the amounts
  const [sealedBids, setSealedBids] = useState<Record<string, number>>({});
  useTitle(auctionQuery.data ? `${auctionQuery.data.name} room` : 'Auction room');

  const auction = auctionQuery.data;
  const held = useHeldInAuction(orgId, auctionId);
  const { data: user } = useCurrentUser();
  // The team this person owns, which they pick a side for once the auction is over
  const myTeam = auction?.franchises.find((team) => team.owner?.userId === user?.id);
  const currency = auction?.rules.currency ?? 'INR';
  const teamsByIdRef = useRef(new Map<string, FranchiseSummary>());

  // Commentary on each sale, by result, for the ticker
  const [commentary, setCommentary] = useState<Record<number, string>>({});
  // After a sale the voice waits a moment for its commentary, holding back the next player's
  // introduction, so the room hears the sale, the comment, then the next lot, in that order
  const awaiting = useRef<{ seq: number; held: string[]; timer: number } | null>(null);
  const release = useCallback((line?: string) => {
    const wait = awaiting.current;
    if (!wait) return;
    window.clearTimeout(wait.timer);
    awaiting.current = null;
    if (line) voice.current.say(line);
    for (const held of wait.held) voice.current.say(held);
  }, []);
  const onCommentary = useCallback(
    ({ seq, line }: SaleCommentary) => {
      setCommentary((current) => ({ ...current, [seq]: line }));
      setAnnouncement(line);
      if (awaiting.current?.seq === seq) release(line);
    },
    [release],
  );

  const onResult = useCallback(
    (outcome: LiveResult) => {
      const best = saleRecord(outcome, topBuysRef.current);
      setResult(outcome);
      setRecord(best);
      setRecent((current) =>
        [outcome, ...current.filter((item) => item.seq !== outcome.seq)].slice(0, 8),
      );
      if (outcome.type === 'sold') {
        sound.current.sold(Boolean(best));
        const buyer = outcome.franchiseId ? teamsByIdRef.current.get(outcome.franchiseId) : null;
        voice.current.say(
          `Sold! ${outcome.name} to ${buyer?.name ?? 'a team'} for ${spokenMoney(outcome.price ?? 0, currency)}.${best ? ' A new auction record!' : ''}`,
          { interrupt: true },
        );
        release();
        awaiting.current = {
          seq: outcome.seq,
          held: [],
          timer: window.setTimeout(() => release(), COMMENTARY_WAIT_MS),
        };
      } else {
        sound.current.unsold();
        voice.current.say(`${outcome.name} goes unsold.`, { interrupt: true });
      }
      void queryClient.invalidateQueries({ queryKey: keys.auction(orgId, auctionId) });
    },
    [queryClient, orgId, auctionId, currency, release],
  );

  const room = useLiveRoom(orgId, auctionId, onResult, onCommentary);
  const { snapshot, biddableTeamIds, canRun, connection, serverNow } = room;
  const lot = snapshot?.lot ?? null;
  const inPlay = useTeamsInPlay(auction, snapshot);
  const teamsById = useMemo(
    () => new Map((auction?.franchises ?? []).map((team) => [team.id, team])),
    [auction],
  );
  useEffect(() => {
    teamsByIdRef.current = teamsById;
  }, [teamsById]);
  const biddable = useMemo(() => new Set(biddableTeamIds), [biddableTeamIds]);
  const leader = lot?.leaderId ? teamsById.get(lot.leaderId) : undefined;
  const bidder = selectedTeam && biddable.has(selectedTeam) ? selectedTeam : biddableTeamIds[0];
  const nextAmount =
    lot && auction ? (lot.leaderId ? nextBid(lot.price, auction.rules.increments) : lot.price) : 0;

  const lastSeq = snapshot?.lastResult?.seq ?? 0;
  const report = useQuery({
    queryKey: ['report', orgId, auctionId, lastSeq],
    enabled: Boolean(snapshot),
    queryFn: async () =>
      (await api<{ report: AuctionReport }>('GET', `${auctionPath(orgId, auctionId)}/report`))
        .report,
    placeholderData: (previous) => previous,
  });
  useEffect(() => {
    topBuysRef.current = report.data?.topBuys;
  }, [report.data]);
  const upcoming = useQuery({
    queryKey: ['up-next', orgId, auctionId, lastSeq],
    enabled:
      Boolean(snapshot) &&
      (snapshot?.settings?.hideUpcoming ?? auction?.rules.hideUpcoming) === false,
    queryFn: async () =>
      (
        await api<PlayerPage>(
          'GET',
          `${auctionPath(orgId, auctionId)}/players?status=available&limit=6`,
        )
      ).players,
    placeholderData: (previous) => previous,
  });

  // The trail of bids on the open lot, and what the room hears as the price moves
  const previous = useRef<{ playerId: string; price: number; leader: string | null } | null>(null);
  useEffect(() => {
    if (!lot) {
      previous.current = null;
      return;
    }
    const before = previous.current;
    previous.current = { playerId: lot.playerId, price: lot.price, leader: lot.leaderId };
    const newLot = before?.playerId !== lot.playerId;
    if (newLot) {
      setTrail({
        playerId: lot.playerId,
        bids: lot.leaderId ? [{ price: lot.price, teamId: lot.leaderId, seq: 0 }] : [],
      });
      // Queued, not cut in: the next player comes up straight after the hammer, so this
      // follows the "Sold!" line rather than drowning it
      const intro = `Lot ${lot.lot}. ${lot.name}, ${playerRoleLabels[lot.role]}. Opening at ${spokenMoney(lot.basePrice, currency)}.`;
      if (awaiting.current) awaiting.current.held.push(intro);
      else voice.current.say(intro);
      return;
    }
    if (!lot.leaderId || (before.leader === lot.leaderId && before.price === lot.price)) return;
    setTrail((current) => ({
      playerId: lot.playerId,
      bids: [
        ...current.bids,
        { price: lot.price, teamId: lot.leaderId!, seq: (current.bids.at(-1)?.seq ?? 0) + 1 },
      ],
    }));
    sound.current.bid();
    const name = teamsById.get(lot.leaderId)?.name ?? 'A team';
    setAnnouncement(`${formatMoney(lot.price, currency)} from ${name}`);
    voice.current.say(`${spokenMoney(lot.price, currency)}, ${name}`, { interrupt: true });
    if (before.leader && biddable.size === 1 && biddable.has(before.leader)) {
      setAlert(`You have been outbid at ${formatMoney(lot.price, currency)}`);
    }
  }, [lot, teamsById, biddable, currency]);

  // Switched on as the room opens. Browsers only let a page make sound once it has been tapped or
  // a key pressed, so the first touch anywhere unlocks both.
  const presetId = auction?.presetId ?? null;
  useEffect(() => {
    const sounds = sound.current;
    const speech = voice.current;
    void sounds.enable(presetId);
    speech.enable();
    const unlock = () => sounds.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      sounds.disable();
      speech.disable();
    };
  }, [presetId]);

  const awayBefore = useRef(false);
  useEffect(() => {
    const away = snapshot?.pausedBy === 'host-away' || snapshot?.pausedBy === 'team-away';
    if (away && !awayBefore.current) {
      voice.current.say(
        snapshot?.pausedBy === 'team-away'
          ? 'Bidding is paused while a team reconnects.'
          : 'Bidding is paused while the auctioneer reconnects.',
        { interrupt: true },
      );
    }
    awayBefore.current = away;
  }, [snapshot?.pausedBy]);

  const sealed = snapshot?.format === 'sealed';
  const placeBid = useCallback(async () => {
    if (!bidder || !lot || pending || sealed) return;
    setPending(true);
    setBidError(null);
    const ack = await room.bid(bidder, nextAmount, lot.playerId);
    setPending(false);
    if (!ack.ok) setBidError(ack.message);
  }, [bidder, lot, pending, room, nextAmount, sealed]);

  const placeSealed = async (amount: number) => {
    if (!bidder || !lot) return 'Choose a team first';
    const ack = await room.bid(bidder, amount, lot.playerId);
    if (!ack.ok) return ack.message;
    setSealedBids((current) => ({ ...current, [`${bidder}:${lot.playerId}`]: amount }));
    return null;
  };

  const armAutoBid = async (max: number | null) => {
    if (!bidder || !lot) return 'Choose a team first';
    const ack = await room.setAutoBid(bidder, lot.playerId, max);
    return ack.ok ? null : ack.message;
  };

  // Space or B bids, unless someone is typing
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, [contenteditable]')) return;
      if (event.key === ' ' || event.key.toLowerCase() === 'b') {
        if (!lot || !bidder) return;
        event.preventDefault();
        void placeBid();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [placeBid, lot, bidder]);

  async function command(action: string, body?: unknown) {
    setBusy(action);
    try {
      // A draft is marked ready on the way, as the setup page's Start does
      if (action === 'start' && auction?.status === 'draft') {
        await api('POST', `${auctionPath(orgId, auctionId)}/status`, {
          status: 'ready',
          expectedVersion: auction.version,
        });
      }
      await api('POST', `${auctionPath(orgId, auctionId)}/live/${action}`, body);
      if (action === 'start' || action === 'end' || action === 'settings') {
        await queryClient.invalidateQueries({ queryKey: keys.auction(orgId, auctionId) });
      }
    } catch (error) {
      notify(error instanceof ApiError ? error.message : 'That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  }

  async function toggleSound() {
    if (soundOn) {
      sound.current.disable();
      setSoundOn(false);
    } else {
      await sound.current.enable(auction?.presetId ?? null);
      setSoundOn(true);
    }
  }

  function toggleVoice() {
    if (voiceOn) {
      voice.current.disable();
      setVoiceOn(false);
    } else {
      voice.current.enable();
      setVoiceOn(true);
      voice.current.say(
        lot ? `${lot.name}. ${spokenMoney(lot.price, currency)}.` : 'The auctioneer voice is on.',
      );
    }
  }

  if (auctionQuery.isPending) {
    return (
      <p className="flex items-center gap-3 text-mist">
        <Spinner /> Opening the room…
      </p>
    );
  }
  if (!auction) {
    return <Notice tone="danger">This auction could not be loaded.</Notice>;
  }

  const bidderTeam = bidder ? teamsById.get(bidder) : undefined;
  const bidderLive = bidder ? snapshot?.teams[bidder] : undefined;
  const leading = Boolean(bidder && lot?.leaderId === bidder);
  const bidRules = {
    squadMin: auction.rules.squadMin,
    squadMax: auction.rules.squadMax,
    overseasMax: auction.rules.overseasMax,
    managers: managerSeats(auction.sport) > 0,
    floor: snapshot?.floor ?? 0,
  };
  // What would stop this team bidding the next amount, checked as the server checks it
  const blocked = bidderLive && lot ? bidBlocker(bidderLive, lot, nextAmount, bidRules) : null;
  const canBid =
    connection === 'live' && snapshot?.phase === 'bidding' && !leading && !blocked && !pending;
  const [statusLabel, statusTone] = statusOf(snapshot);
  const upNext = (upcoming.data ?? []).filter((player) => player.id !== lot?.playerId).slice(0, 4);

  const paddle =
    lot && snapshot && biddableTeamIds.length > 0 ? (
      <div className="flex flex-col gap-3 max-lg:rounded-sheet max-lg:bg-void/85 max-lg:p-2 max-lg:backdrop-blur-md">
        {biddableTeamIds.length > 1 && (
          <div
            role="radiogroup"
            aria-label="Bid for"
            className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]"
          >
            {biddableTeamIds.map((id) => {
              const team = teamsById.get(id);
              if (!team) return null;
              const active = id === bidder;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setSelectedTeam(id)}
                  className={cn(
                    'flex h-11 shrink-0 items-center gap-2 rounded-full py-1 pr-3 pl-1 text-small font-bold transition-colors duration-200',
                    active
                      ? 'bg-chalk text-void'
                      : 'bg-deck text-mist shadow-[inset_0_0_0_1px_var(--color-rail)] hover:text-chalk',
                  )}
                >
                  <Crest franchise={team} className="size-8" />
                  {team.code}
                </button>
              );
            })}
          </div>
        )}
        {sealed ? (
          <SealedBid
            key={lot.playerId}
            basePrice={lot.basePrice}
            purse={bidderLive?.purse ?? 0}
            most={bidderLive ? mostTeamCanBid(bidderLive, lot.role === 'coach', bidRules) : 0}
            placed={sealedBids[`${bidder}:${lot.playerId}`] ?? null}
            disabled={connection !== 'live' || snapshot.phase !== 'bidding'}
            teamCode={biddableTeamIds.length > 1 ? bidderTeam?.code : undefined}
            onSubmit={placeSealed}
          />
        ) : (
          <>
            <button
              type="button"
              onClick={() => void placeBid()}
              disabled={!canBid}
              className={cn(
                'sheen shout relative flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-sheet px-5 py-4 text-[clamp(1.75rem,3vw,2.5rem)] leading-none transition-[transform,translate,scale,rotate,box-shadow,background-color,opacity] duration-150 ease-snap sm:min-h-32',
                'bg-paddle text-paddle-ink shadow-[0_10px_0_var(--color-paddle-deep),0_30px_60px_-20px_rgb(255_61_90/0.45)] enabled:hover:bg-paddle-bright enabled:active:translate-y-[9px] enabled:active:shadow-[0_1px_0_var(--color-paddle-deep)]',
                'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paddle',
                'disabled:cursor-not-allowed disabled:bg-stand disabled:text-smoke disabled:shadow-none',
              )}
            >
              {pending ? (
                <>
                  <Spinner /> Placing…
                </>
              ) : connection !== 'live' ? (
                'Waiting for connection'
              ) : snapshot.phase === 'paused' ? (
                'Bidding paused'
              ) : leading ? (
                'You lead'
              ) : blocked ? (
                <span className="px-2 text-center font-sans text-lead font-bold tracking-normal normal-case">
                  {blockedLabels[blocked] ?? bidRejectionMessages[blocked]}
                </span>
              ) : (
                <>
                  <span
                    key={nextAmount}
                    className="inline-block tabular motion-safe:animate-[tick_300ms_var(--ease-snap)]"
                  >
                    Bid {formatMoney(nextAmount, currency)}
                  </span>
                  {bidderTeam && (
                    <span className="font-sans text-small font-bold tracking-normal normal-case opacity-70">
                      for {bidderTeam.name}
                    </span>
                  )}
                </>
              )}
            </button>
            <p className="min-h-5 text-center text-small" aria-live="polite">
              {bidError ? (
                <span className="text-flare">{bidError}</span>
              ) : (
                <span className="hidden text-haze lg:inline">
                  Press <kbd className="rounded bg-stand px-1.5 font-mono">Space</kbd> or{' '}
                  <kbd className="rounded bg-stand px-1.5 font-mono">B</kbd> to bid
                </span>
              )}
            </p>
          </>
        )}
      </div>
    ) : null;

  // The auto-bid on this lot, and whether the price has gone past it: then the box opens again,
  // empty, so a higher ceiling can be set
  const armed =
    bidder && lot && room.autoBids[bidder]?.playerId === lot.playerId
      ? room.autoBids[bidder]
      : undefined;
  const armedSpent = Boolean(armed && lot?.leaderId !== bidder && nextAmount > armed.max);
  const autoBid =
    lot && snapshot && biddableTeamIds.length > 0 && !sealed ? (
      <AutoBid
        key={`${bidder}:${lot.playerId}`}
        current={armed && !armedSpent ? armed.max : null}
        spent={armed && armedSpent ? armed.max : null}
        minimum={nextAmount}
        disabled={connection !== 'live' || snapshot.phase !== 'bidding'}
        onSet={armAutoBid}
      />
    ) : null;
  // Only for a team this person owns and that is bidding in the room
  const myStanding = myTeam ? snapshot?.teams[myTeam.id] : undefined;
  const scout =
    myTeam && lot && myStanding ? (
      <ScoutNote
        orgId={orgId}
        auctionId={auctionId}
        franchiseId={myTeam.id}
        playerId={lot.playerId}
        squadSize={myStanding.squad}
      />
    ) : null;

  const teams = (
    <TeamsPanel
      orgId={orgId}
      auction={auction}
      teams={inPlay}
      snapshot={snapshot}
      biddable={biddable}
    />
  );

  return (
    <MoneyContext value={currency}>
      <div className="flex flex-col gap-6 pb-14">
        <div aria-live="polite" className="sr-only">
          {announcement}
        </div>
        <div aria-live="assertive" className="sr-only">
          {alert}
        </div>

        {/* The room's bar: where you are, how the room stands, and what this screen plays */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {!held && (
            <Link
              to={`/orgs/${orgId}/auctions/${auctionId}`}
              aria-label="Back to setup"
              className="flex size-10 shrink-0 items-center justify-center rounded-control text-haze shadow-[inset_0_0_0_1px_var(--color-rail)] transition-colors hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle"
            >
              <ArrowLeft className="size-4" aria-hidden />
            </Link>
          )}
          <CompetitionLogo
            src={auction.competitionLogoUrl}
            name={auction.name}
            className="size-10"
          />
          <div className="min-w-[12rem] flex-1">
            <h1 className="shout truncate text-[clamp(1.25rem,2.4vw,1.75rem)] leading-tight">
              {auction.name}
            </h1>
            <p className="flex flex-wrap items-center gap-x-3 text-small text-haze">
              <span
                className={cn(
                  'tag inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-bold',
                  statusTone,
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 rounded-full bg-current',
                    snapshot?.phase === 'bidding' && 'motion-safe:animate-pulse',
                  )}
                />
                {statusLabel}
              </span>
              {snapshot && (
                <span className="tabular">
                  {lot ? `Lot ${lot.lot} · ` : ''}
                  {snapshot.remainingLots} to go
                </span>
              )}
              <span>{inPlay.length} teams</span>
              {connection !== 'live' && connection !== 'connecting' && (
                <span className="inline-flex items-center gap-1 text-flare">
                  <WifiOff className="size-3.5" aria-hidden />
                  {connection === 'quiet' ? 'Weak connection' : 'Offline'}
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ToggleButton
              on={soundOn}
              onClick={() => void toggleSound()}
              label="Sound"
              iconOn={Volume2}
              iconOff={VolumeX}
            />
            {Announcer.supported() && (
              <ToggleButton
                on={voiceOn}
                onClick={toggleVoice}
                label="Voice"
                iconOn={Mic}
                iconOff={MicOff}
              />
            )}
            <button type="button" onClick={() => setListOpen(true)} className={barLink}>
              <ListOrdered className="size-4" aria-hidden />
              <span className="max-md:sr-only">All players</span>
            </button>
            <Link
              to={`/orgs/${orgId}/auctions/${auctionId}/projector`}
              target="_blank"
              className={barLink}
            >
              <MonitorPlay className="size-4" aria-hidden />
              <span className="max-md:sr-only">Projector</span>
            </Link>
            <Link to={`/orgs/${orgId}/auctions/${auctionId}/results`} className={barLink}>
              <BarChart3 className="size-4" aria-hidden />
              <span className="max-md:sr-only">Results</span>
            </Link>
          </div>
        </header>

        {connection === 'denied' && (
          <Notice tone="danger">{room.message ?? 'You cannot join this auction.'}</Notice>
        )}
        {connectionNotice[connection] && <Notice>{connectionNotice[connection]}</Notice>}
        {snapshot?.phase === 'paused' && snapshot.pausedBy === 'team-away' && (
          <Notice>
            Bidding is paused because a team lost connection, so nobody is outbid while they cannot
            bid. The lot carries on, with its time back on the clock, as soon as they return, or
            after two minutes at most.
          </Notice>
        )}
        {snapshot?.phase === 'paused' && snapshot.pausedBy === 'host-away' && (
          <Notice>
            Bidding is paused because the auctioneer lost connection. It carries on, with time back
            on the clock, as soon as they return, or after two minutes at most.
          </Notice>
        )}
        {snapshot?.recovered && (
          <Notice tone="danger">
            <span className="flex flex-wrap items-center justify-between gap-3">
              The room was rebuilt from the record after an interruption. Check the price and the
              leader, then resume.
              {canRun && (
                <Button
                  size="sm"
                  loading={busy === 'resume'}
                  onClick={() => void command('resume')}
                  icon={<Play className="size-4" aria-hidden />}
                >
                  Confirm and resume
                </Button>
              )}
            </span>
          </Notice>
        )}

        {/* Three places: the teams on the left and the paddle on the right sit in recessed wells
            running the full height of the room, so the lit stage between them reads as the floor */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[18rem_minmax(0,1fr)_23rem]">
          <aside aria-label="Teams in the room" className={cn(well, 'hidden xl:block')}>
            <div className="flex flex-col gap-3 xl:sticky xl:top-20">
              <RailHeading>Teams in the room</RailHeading>
              {teams}
            </div>
          </aside>

          <section aria-label="Auction floor" className="flex min-w-0 flex-col gap-4 self-start">
            {!snapshot ? (
              <NotStarted
                auction={auction}
                inPlay={inPlay}
                canRun={canRun}
                busy={busy === 'start'}
                onStart={(bots) => void command('start', { bots })}
              />
            ) : lot ? (
              <>
                <PlayerStage lot={lot} accent={leader?.primaryColor ?? null}>
                  <PriceDesk
                    lot={lot}
                    leader={leader}
                    sealed={sealed}
                    serverNow={serverNow}
                    windowMs={
                      snapshot?.settings
                        ? Math.max(snapshot.settings.openSeconds, snapshot.settings.bidSeconds) *
                          1000
                        : Math.max(liveTiming.openMs, liveTiming.extendMs)
                    }
                    onTick={() => sound.current.tick()}
                  />
                </PlayerStage>
                {/* Pinned to the bottom of a phone screen, so a team owner never scrolls to bid */}
                {paddle && <div className="sticky bottom-17 z-20 lg:hidden">{paddle}</div>}
                {autoBid && <div className="lg:hidden">{autoBid}</div>}
                {scout && <div className="lg:hidden">{scout}</div>}
              </>
            ) : (
              <BetweenLots
                wrapUp={
                  <div className="flex flex-wrap gap-3 pt-2">
                    {myTeam && myTeam.squadSize > 0 && (
                      <Link
                        to={`/orgs/${orgId}/auctions/${auctionId}/teams/${myTeam.id}`}
                        className="inline-flex h-12 items-center gap-2 rounded-control bg-paddle px-5 text-body font-semibold text-paddle-ink transition-[transform,translate,scale,rotate,background-color] duration-150 hover:bg-paddle-bright active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paddle"
                      >
                        <Shirt className="size-5" aria-hidden />
                        Pick your {sideNames[auction.sport]} and captain
                      </Link>
                    )}
                    <Link
                      to={`/orgs/${orgId}/auctions/${auctionId}/lineups`}
                      className="inline-flex h-12 items-center gap-2 rounded-control px-5 text-body font-semibold text-chalk shadow-[inset_0_0_0_1px_var(--color-rail-strong)] transition-colors hover:bg-stand focus-visible:outline-2 focus-visible:outline-paddle"
                    >
                      <Users className="size-5" aria-hidden />
                      Every team&apos;s line-up
                    </Link>
                  </div>
                }
                snapshot={snapshot}
                serverNow={serverNow}
                canRun={canRun}
                teamsById={teamsById}
              />
            )}

            {canRun && snapshot && snapshot.phase !== 'ended' && (
              <AuctioneerControls
                snapshot={snapshot}
                busy={busy}
                onCommand={command}
                onSettings={(change) => command('settings', change)}
              />
            )}
          </section>

          <aside aria-label="Room details" className={cn(well, 'min-w-0')}>
            <div className="flex flex-col gap-8 lg:sticky lg:top-20">
              {/* On wide screens the paddle sits up here, always in reach beside the trail */}
              {paddle && (
                <section aria-labelledby="your-paddle" className="hidden flex-col gap-3 lg:flex">
                  <RailHeading id="your-paddle" index="01">
                    Your paddle
                  </RailHeading>
                  {paddle}
                  {autoBid}
                  {scout}
                </section>
              )}
              {snapshot && (
                <BidTrail
                  trail={trail.playerId === lot?.playerId ? trail.bids : []}
                  teamsById={teamsById}
                  openingPrice={lot?.basePrice ?? null}
                />
              )}
              {snapshot && snapshot.phase !== 'ended' && (
                <UpNext players={upNext} onShowAll={() => setListOpen(true)} />
              )}
              <div className="flex flex-col gap-3 xl:hidden">
                <RailHeading>Teams in the room</RailHeading>
                {teams}
              </div>
            </div>
          </aside>
        </div>

        {snapshot && (
          <NewsTicker
            lot={lot}
            report={report.data}
            recent={recent.length > 0 ? recent : snapshot.lastResult ? [snapshot.lastResult] : []}
            commentary={commentary}
            teams={inPlay}
            remainingLots={snapshot.remainingLots}
          />
        )}

        <PlayerListSheet
          orgId={orgId}
          auctionId={auctionId}
          open={listOpen}
          onOpenChange={setListOpen}
          version={lastSeq}
          onBlockId={lot?.playerId ?? null}
          report={report.data}
          teams={teamsById}
          orderHidden={auction.rules.hideUpcoming}
        />

        {result && (
          <HammerOverlay
            key={result.seq}
            result={result}
            team={result.franchiseId ? (teamsById.get(result.franchiseId) ?? null) : null}
            standing={
              result.franchiseId && snapshot?.teams[result.franchiseId]
                ? {
                    squad:
                      snapshot.teams[result.franchiseId]!.squad +
                      snapshot.teams[result.franchiseId]!.coaches,
                    squadMax: auction.rules.squadMax + managerSeats(auction.sport),
                    purse: snapshot.teams[result.franchiseId]!.purse,
                  }
                : undefined
            }
            returns={auction.rules.unsoldReturn}
            record={record}
            onDone={() => setResult(null)}
          />
        )}
      </div>
    </MoneyContext>
  );
}

const barLink =
  'inline-flex h-10 items-center gap-2 rounded-control px-3 text-small font-semibold text-haze shadow-[inset_0_0_0_1px_var(--color-rail)] transition-colors hover:text-chalk focus-visible:outline-2 focus-visible:outline-paddle';

function ToggleButton({
  on,
  onClick,
  label,
  iconOn: On,
  iconOff: Off,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  iconOn: typeof Volume2;
  iconOff: typeof Volume2;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        barLink,
        on &&
          'bg-paddle/10 text-paddle shadow-[inset_0_0_0_1px_var(--color-paddle)] hover:text-paddle',
      )}
    >
      {on ? <On className="size-4" aria-hidden /> : <Off className="size-4" aria-hidden />}
      <span className="max-md:sr-only">{label}</span>
    </button>
  );
}

// The price, the clock and who leads, read from across the room
function PriceDesk({
  lot,
  leader,
  sealed,
  serverNow,
  windowMs,
  onTick,
}: {
  lot: LiveLot;
  leader: FranchiseSummary | undefined;
  sealed: boolean;
  serverNow: () => number;
  windowMs: number;
  onTick: () => void;
}) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-5 p-5 sm:gap-7 sm:px-8 sm:py-6">
      <Countdown lot={lot} serverNow={serverNow} windowMs={windowMs} onTick={onTick} />
      {sealed ? (
        <div className="min-w-0">
          <p className="tag text-haze">Sealed bids</p>
          <p className="shout mt-1 flex items-center gap-4 text-[clamp(2.75rem,7vw,5rem)] leading-none text-ice tabular">
            <Lock className="size-[0.7em] text-ice/60" aria-hidden />
            <span key={lot.sealedCount} className="animate-[pop_300ms_var(--ease-spring)]">
              {lot.sealedCount ?? 0}
            </span>
          </p>
          <p className="mt-3 text-body text-haze">
            {lot.sealedCount === 1 ? 'team has bid' : 'teams have bid'}. Amounts stay hidden until
            the hammer.
          </p>
        </div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="relative min-w-0">
            {/* Each accepted bid sends a soft pulse out from the price, so a raise is felt */}
            {leader && (
              <span
                key={`${lot.price}-${leader.id}`}
                aria-hidden
                className="pointer-events-none absolute -inset-x-8 -inset-y-6 bg-[radial-gradient(closest-side,rgb(236_213_168/0.2),transparent)] opacity-0 motion-safe:animate-[pulse-out_900ms_var(--ease-snap)]"
              />
            )}
            <p className="tag text-haze">{leader ? 'Highest bid' : 'Opening at'}</p>
            <RollingPrice
              value={lot.price}
              className="shout mt-1 text-[clamp(2.5rem,6vw,4.5rem)] leading-none text-ice tabular"
            />
          </div>
          <div className="flex min-h-11 items-center gap-3">
            {leader ? (
              <>
                <Crest
                  key={leader.id}
                  franchise={leader}
                  className="size-11 animate-[pop_300ms_var(--ease-spring)]"
                />
                <span
                  key={`name-${leader.id}`}
                  className="min-w-0 motion-safe:animate-[tick_320ms_var(--ease-snap)]"
                >
                  <span className="block truncate font-semibold text-chalk">{leader.name}</span>
                  <span className="block truncate text-small text-haze">{runBy(leader)}</span>
                </span>
              </>
            ) : (
              <span className="text-body text-haze">No bids yet</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AuctioneerControls({
  snapshot,
  busy,
  onCommand,
  onSettings,
}: {
  snapshot: LiveSnapshot;
  busy: string | null;
  onCommand: (action: string) => Promise<void>;
  onSettings: (change: LiveSettingsInput) => Promise<void>;
}) {
  const { phase, lot } = snapshot;
  const idle = phase === 'idle';
  // Between lots the same button holds the flow or lets it carry on
  const holding = idle ? snapshot.held : phase === 'paused';
  const [ending, setEnding] = useState(false);
  return (
    <section
      aria-labelledby="auctioneer"
      className="rounded-card bg-deck/70 p-2 shadow-[inset_0_0_0_1px_var(--color-rail)]"
    >
      <h2 id="auctioneer" className="sr-only">
        Auctioneer
      </h2>
      <div
        role="toolbar"
        aria-label="Auctioneer controls"
        className="grid grid-cols-3 gap-2 md:grid-cols-6"
      >
        <Button
          size="sm"
          disabled={!idle}
          loading={busy === 'next'}
          onClick={() => void onCommand('next')}
          icon={<SkipForward className="size-4" aria-hidden />}
        >
          Next now
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={phase !== 'bidding' && phase !== 'paused' && !idle}
          loading={busy === 'pause' || busy === 'resume'}
          onClick={() => void onCommand(holding ? 'resume' : 'pause')}
          icon={
            holding ? (
              <Play className="size-4" aria-hidden />
            ) : (
              <Pause className="size-4" aria-hidden />
            )
          }
        >
          {holding ? 'Resume' : idle ? 'Hold' : 'Pause'}
        </Button>
        <Button
          size="sm"
          variant="ice"
          disabled={!lot?.leaderId}
          loading={busy === 'sold'}
          onClick={() => void onCommand('sold')}
          icon={<Gavel className="size-4" aria-hidden />}
        >
          Sold now
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!lot}
          loading={busy === 'unsold'}
          onClick={() => void onCommand('unsold')}
          icon={<X className="size-4" aria-hidden />}
        >
          Unsold
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!idle || !snapshot.lastResult}
          loading={busy === 'undo'}
          onClick={() => void onCommand('undo')}
          icon={<Undo2 className="size-4" aria-hidden />}
        >
          Undo
        </Button>
        <Button
          size="sm"
          variant="ghost"
          loading={busy === 'end'}
          onClick={() => setEnding(true)}
          icon={<Flag className="size-4" aria-hidden />}
        >
          End
        </Button>
      </div>
      {snapshot.settings && (
        <div className="mt-2 border-t border-rail pt-2">
          <RoomSettings settings={snapshot.settings} onChange={onSettings} />
        </div>
      )}
      <ConfirmDialog
        open={ending}
        onOpenChange={setEnding}
        title="End the auction now?"
        description={
          lot
            ? `${lot.name} is under the hammer and goes back unsold. Every player not yet called stays unsold, and the squads stand as they are.`
            : 'Every player not yet called stays unsold, and the squads stand as they are. This cannot be undone.'
        }
        confirmLabel="End auction"
        pending={busy === 'end'}
        onConfirm={() => {
          void onCommand('end').finally(() => setEnding(false));
        }}
      />
    </section>
  );
}

// Before the first lot: who is taking part, and the way in for the auctioneer
function NotStarted({
  auction,
  inPlay,
  canRun,
  busy,
  onStart,
}: {
  auction: AuctionDetail;
  inPlay: FranchiseSummary[];
  canRun: boolean;
  busy: boolean;
  onStart: (bots: string[]) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const owned = inPlay.filter((team) => team.owner).length;
  return (
    <div className="flex flex-col items-start gap-5 rounded-sheet bg-deck p-6 shadow-[inset_0_0_0_1px_var(--color-rail-strong)] sm:p-8">
      <span className="flex size-14 items-center justify-center rounded-full bg-ice text-ice-ink">
        <Gavel className="size-7" aria-hidden />
      </span>
      <h2 className="shout text-h2">
        {auction.status === 'draft'
          ? 'Still in setup'
          : auction.status === 'completed'
            ? 'This auction is over'
            : 'The room is ready'}
      </h2>
      <p className="max-w-xl text-body text-mist">
        {owned >= 2
          ? `${owned} teams have owners, so only they take part, plus any bots you add when you start. Anyone who joins later can watch.`
          : 'Add bots for the empty teams when you start, or every team takes part and the auctioneer calls the bids.'}
      </p>
      {!canRun && auction.status !== 'completed' && (
        <p className="text-body text-haze">
          The host starts the auction; this screen follows along.
        </p>
      )}
      {canRun && (auction.status === 'draft' || auction.status === 'ready') && (
        <>
          <Button
            size="lg"
            loading={busy}
            onClick={() => setChoosing(true)}
            icon={<Play className="size-5" aria-hidden />}
          >
            Start auction
          </Button>
          <StartAuctionSheet
            auction={auction}
            open={choosing}
            onOpenChange={setChoosing}
            busy={busy}
            onStart={onStart}
          />
        </>
      )}
      {!canRun && auction.status === 'ready' && (
        <p className="text-body text-haze">Waiting for the auctioneer to start.</p>
      )}
    </div>
  );
}
