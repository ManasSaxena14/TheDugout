import { Injectable, Logger } from '@nestjs/common';
import { type LiveLot, type LiveTeam, nextBid } from '@thedugout/shared';
import { type BotRoom, LiveStore, NO_PERSON } from './live-store.js';
import { LiveService } from './live.service.js';

// A bot thinks for a moment before answering, like a person at a table, but always answers
// before the hammer if it still wants the player
const THINK_MS: [number, number] = [900, 2300];
const OPENING_MS: [number, number] = [1400, 3200];
const LAST_CALL_MS = 1300;

// A steady number in [0, 1) for a pair of ids, so a bot's taste for a player does not change
// from one tick to the next, and differs from one bot to another
export function taste(...parts: string[]): number {
  let hash = 2166136261;
  for (const char of parts.join('|')) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

export interface BotLimits extends BotRoom {
  squadMax: number;
  overseasMax: number;
}

// The most a bot will pay for the player under the hammer. It values a player from their rating,
// keeps enough back to fill the squad it still needs, spreads its purse across the slots it has
// left, and passes on some lesser players so that bots build different sides.
export function botCeiling(
  lot: Pick<LiveLot, 'playerId' | 'rating' | 'basePrice' | 'overseas' | 'role'>,
  teamId: string,
  team: LiveTeam,
  limits: BotLimits,
): number {
  const quality = lot.rating ?? 70;
  // A football manager sits outside the squad: one each, paid for from what the players
  // still to buy do not need
  if (lot.role === 'coach') {
    if (team.coaches >= 1) return 0;
    const spendable = team.purse - Math.max(0, limits.squadMin - team.squad) * limits.floor;
    if (spendable < lot.basePrice) return 0;
    const worth = lot.basePrice * (1 + (Math.max(0, quality - 60) / 40) * 2);
    return Math.floor(Math.min(spendable, worth));
  }
  const slotsLeft = limits.squadMax - team.squad;
  if (slotsLeft <= 0) return 0;
  if (lot.overseas && team.overseas >= limits.overseasMax) return 0;
  const stillNeeded = Math.max(0, limits.squadMin - team.squad - 1);
  const spendable = team.purse - stillNeeded * limits.floor;
  if (spendable < lot.basePrice) return 0;

  const appetite = taste(lot.playerId, teamId);
  const short = limits.squadMin - team.squad >= slotsLeft;
  if (!short && quality < 85 && appetite < 0.3) return 0;

  const worth =
    lot.basePrice * (1 + (Math.max(0, quality - 60) / 40) * 3.5) * (0.65 + appetite * 0.75);
  // A star may take several slots' share of the purse, a squad player about one
  const share = (spendable / slotsLeft) * Math.max(1, 1 + (quality - 70) / 12);
  return Math.floor(Math.min(spendable, Math.max(lot.basePrice, Math.min(worth, share))));
}

const between = ([low, high]: [number, number]) => low + Math.random() * (high - low);

// Runs the bot teams of every live room. Each bot bids through the same atomic script as a
// person, so it can never break the rules; on several API nodes a second bot bid on the same
// price only loses the race.
@Injectable()
export class BotService {
  private readonly logger = new Logger(BotService.name);
  // Per room: the price it last saw and when its bots may next answer
  private readonly turns = new Map<string, { key: string; actAt: number }>();
  private readonly sealedIn = new Set<string>();

  constructor(
    private readonly store: LiveStore,
    private readonly live: LiveService,
  ) {}

  async tick(auctionId: string): Promise<void> {
    try {
      await this.play(auctionId);
    } catch (error) {
      this.logger.warn(`Bots skipped a turn: ${(error as Error).message}`);
    }
  }

  private async play(auctionId: string): Promise<void> {
    const room = await this.store.bots(auctionId);
    if (!room) {
      this.turns.delete(auctionId);
      return;
    }
    const snapshot = await this.store.snapshot(auctionId);
    const lot = snapshot?.lot;
    if (!snapshot || !lot || snapshot.phase !== 'bidding' || lot.deadline === null) return;
    // The floor the room enforces now, which rises as the cheaper players are sold
    const limits = { ...room, ...(await this.store.limits(auctionId)), floor: snapshot.floor };
    const now = snapshot.now;
    const bots = room.teams.filter((id) => snapshot.teams[id]);

    if (snapshot.format === 'sealed') {
      for (const teamId of bots) {
        const key = `${auctionId}:${lot.playerId}:${teamId}`;
        if (this.sealedIn.has(key)) continue;
        if (this.sealedIn.size > 5000) this.sealedIn.clear();
        this.sealedIn.add(key);
        const ceiling = botCeiling(lot, teamId, snapshot.teams[teamId]!, limits);
        if (ceiling < lot.basePrice) continue;
        await this.live.bid(NO_PERSON, {
          auctionId,
          franchiseId: teamId,
          amount: ceiling,
          requestId: `bot-${lot.playerId.slice(0, 8)}-${teamId.slice(0, 8)}`,
          playerId: lot.playerId,
        });
      }
      return;
    }

    const key = `${lot.playerId}:${lot.price}:${lot.leaderId ?? ''}`;
    let turn = this.turns.get(auctionId);
    if (!turn || turn.key !== key) {
      turn = { key, actAt: now + between(lot.leaderId ? THINK_MS : OPENING_MS) };
      this.turns.set(auctionId, turn);
    }
    if (now < turn.actAt && lot.deadline - now > LAST_CALL_MS) return;

    const amount = lot.leaderId
      ? nextBid(lot.price, await this.incrementsOf(auctionId))
      : lot.price;
    const keen = bots.filter(
      (teamId) =>
        teamId !== lot.leaderId &&
        botCeiling(lot, teamId, snapshot.teams[teamId]!, limits) >= amount,
    );
    // Nobody wants it at this price: wait for the next change rather than asking every tick
    turn.actAt = Number.POSITIVE_INFINITY;
    if (keen.length === 0) return;
    const teamId = keen[Math.floor(Math.random() * keen.length)]!;
    await this.live.bid(NO_PERSON, {
      auctionId,
      franchiseId: teamId,
      amount,
      requestId: `bot-${lot.playerId.slice(0, 8)}-${teamId.slice(0, 8)}-${amount}`,
      playerId: lot.playerId,
    });
  }

  private async incrementsOf(auctionId: string) {
    return (await this.store.lotState(auctionId))?.increments ?? [];
  }
}
