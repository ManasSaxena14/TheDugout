import { z } from 'zod';
import type {
  AuctionFormat,
  BowlingStyle,
  LiveSettings,
  PlayerRole,
  PlayerStats,
} from './auctions.js';

// A lot opens with this long on the clock; any bid leaves at least EXTEND_MS to answer it
// nextMs: the pause after a hammer before the next player comes up on their own; none, so the
// room goes straight from one player to the next
export const liveTiming = { openMs: 15_000, extendMs: 10_000, nextMs: 0, saleMs: 3800 } as const;
// saleMs: the sold or unsold moment every screen plays after the hammer. The next player waits for
// it to finish, so nobody can bid while the room is still watching the last sale.

export const LIVE_SOCKET_PATH = '/api/live';

export type LivePhase = 'idle' | 'bidding' | 'paused' | 'ended';
// host: paused by the auctioneer; host-away and team-away: paused by the room itself because the
// auctioneer's or a bidder's connection went quiet
export type PauseReason = 'host' | 'host-away' | 'team-away';

export interface LiveLot {
  playerId: string;
  lot: number;
  name: string;
  role: PlayerRole;
  country: string;
  overseas: boolean;
  capped: boolean;
  setName: string | null;
  imageUrl: string | null;
  rating: number | null;
  style: BowlingStyle | null;
  stats: PlayerStats | null;
  basePrice: number;
  price: number;
  leaderId: string | null;
  // Server clock, in milliseconds; null while paused
  deadline: number | null;
  remainingMs: number | null;
  // Sealed format: how many teams have a bid in; the amounts stay hidden until the hammer
  sealedCount?: number;
}

export interface LiveTeam {
  purse: number;
  // Players bought; a football manager is counted in coaches instead
  squad: number;
  overseas: number;
  coaches: number;
}

export interface LiveResult {
  type: 'sold' | 'unsold';
  playerId: string;
  name: string;
  imageUrl?: string | null;
  franchiseId: string | null;
  price: number | null;
  seq: number;
  overseas?: boolean;
  coach?: boolean;
  lot?: number;
}

export interface LiveSnapshot {
  auctionId: string;
  phase: LivePhase;
  seq: number;
  now: number;
  lot: LiveLot | null;
  teams: Record<string, LiveTeam>;
  lastResult: LiveResult | null;
  remainingLots: number;
  format: AuctionFormat;
  // Server clock time the next player comes up on their own; null while the room is held
  nextLotAt: number | null;
  // Why bidding stopped: the auctioneer's Pause, or the auctioneer's connection dropping
  pausedBy: PauseReason | null;
  // Between lots the flow can be held, so no new player comes up until the auctioneer is ready
  held: boolean;
  // True after the room was rebuilt from the event log; the auctioneer confirms before play resumes
  recovered: boolean;
  // The pace and visibility the room runs with now; the auctioneer can change them mid-auction
  settings: LiveSettings;
  // What every place still needed for the minimum squad costs at least: the lowest base price
  // left in the pool. A bid must leave that much for each of them.
  floor: number;
}

export interface BidRules {
  squadMin: number;
  squadMax: number;
  overseasMax: number;
  // Football keeps a place for the manager outside the playing squad
  managers: boolean;
  floor: number;
}

// The most a team can bid on a lot and still afford the rest of its minimum squad. A manager
// takes no player place, so it leaves every remaining place to be paid for.
export function mostTeamCanBid(team: LiveTeam, coachLot: boolean, rules: BidRules): number {
  const placesAfter = rules.squadMin - team.squad - (coachLot ? 0 : 1);
  return Math.max(0, team.purse - Math.max(0, placesAfter) * rules.floor);
}

// Why a team cannot bid `amount` on this lot, or null if it can. The same checks, in the same
// order, as the server's bid script, so the room can say so before the bid is sent.
export function bidBlocker(
  team: LiveTeam,
  lot: { role: string; overseas: boolean },
  amount: number,
  rules: BidRules,
): BidRejection | null {
  const coachLot = lot.role === 'coach';
  if (coachLot) {
    if (team.coaches >= 1) return 'coach_full';
  } else {
    if (team.squad >= rules.squadMax) {
      return rules.managers && team.coaches === 0 ? 'manager_only' : 'squad_full';
    }
    if (lot.overseas && team.overseas >= rules.overseasMax) return 'overseas_full';
  }
  if (amount > team.purse) return 'insufficient_purse';
  if (amount > mostTeamCanBid(team, coachLot, rules)) return 'purse_reserve';
  return null;
}

export const liveEventTypes = [
  'open',
  'bid',
  'seal',
  'sold',
  'unsold',
  'pause',
  'resume',
  'end',
  'undo',
] as const;
export type LiveEventType = (typeof liveEventTypes)[number];

export interface LiveEventRecord {
  seq: number;
  type: LiveEventType;
  payload: Record<string, unknown>;
  at: string;
}

export interface ReconcileReport {
  ok: boolean;
  redisSeq: number;
  loggedSeq: number;
  deadLetters: number;
  differences: string[];
}

// Sent to everyone in the room after an accepted bid; the only delta, since bids are the hot path
export interface LiveBidEvent {
  seq: number;
  playerId: string;
  price: number;
  leaderId: string;
  deadline: number;
  now: number;
}

export const bidRejections = [
  'not_open',
  'closed',
  'already_leading',
  'stale_amount',
  'no_team',
  'insufficient_purse',
  'squad_full',
  'overseas_full',
  'coach_full',
  'manager_only',
  'purse_reserve',
  'not_allowed',
  'rate_limited',
  'below_base',
  'moved_on',
] as const;
export type BidRejection = (typeof bidRejections)[number];

export const bidRejectionMessages: Record<BidRejection, string> = {
  not_open: 'No player is under the hammer',
  closed: 'Too late, the hammer fell',
  already_leading: 'You already hold the highest bid',
  stale_amount: 'Someone bid first. Try the new price.',
  no_team: 'That team is not in this auction',
  insufficient_purse: 'Not enough purse left for this bid',
  squad_full: 'This squad is full',
  overseas_full: 'This squad has its maximum overseas players',
  coach_full: 'This team already has its manager',
  manager_only: 'Every player place is taken: the last place is for a manager',
  purse_reserve: 'Keep enough purse to complete the minimum squad',
  not_allowed: 'You cannot bid for that team',
  rate_limited: 'Slow down a little',
  below_base: 'A sealed bid must be at least the base price',
  moved_on: 'Too late, the next player is up',
};

export type BidAck =
  | { ok: true; seq: number; price: number; sealed?: boolean }
  | { ok: false; code: BidRejection; message: string };

// Sealed format: told to the room when a team puts in or revises a bid, without the amount
export interface LiveSealEvent {
  seq: number;
  playerId: string;
  count: number;
}

// Auto-bid: the server bids for a team, one step at a time, up to a ceiling the team sets for the
// current lot. Only the team itself ever sees its ceiling.
export const autoBidRequestSchema = z.object({
  auctionId: z.uuid(),
  franchiseId: z.uuid(),
  max: z.number().int().positive().nullable(),
});

export type AutoBidAck = { ok: true; max: number | null } | { ok: false; message: string };

// Starting a room: the teams nobody took that the server should bid for
export const startRequestSchema = z.object({
  bots: z.array(z.uuid()).max(20).default([]),
});

export const bidRequestSchema = z.object({
  auctionId: z.uuid(),
  franchiseId: z.uuid(),
  amount: z.number().int().positive(),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  // The player the bidder saw, so a bid that arrives late never lands on the next lot
  playerId: z.uuid().optional(),
});

export const joinRequestSchema = z.object({ orgId: z.uuid(), auctionId: z.uuid() });

export interface JoinAck {
  ok: boolean;
  message?: string;
  snapshot?: LiveSnapshot;
  canRun?: boolean;
  // Teams this person may bid for: their own, or every team for those running the room
  biddableTeamIds?: string[];
  // Auto-bid ceilings this person's teams have on the open lot
  autoBids?: Record<string, number>;
}

// Which teams take part once bidding starts. A room where two or more teams have an owner or a bot
// runs with just those teams, so nobody bids against a team no one is running. With fewer, every
// team takes part and the auctioneer calls the bids for them, as at a table.
export function teamsInPlay<T extends { id: string; ownerUserId: string | null; bot?: boolean }>(
  teams: T[],
): T[] {
  const taken = teams.filter((team) => team.ownerUserId || team.bot);
  return taken.length >= 2 ? taken : teams;
}

// Sent back for each heartbeat: the server's clock, which keeps countdowns in step
export interface BeatAck {
  ok: boolean;
  now: number;
}
