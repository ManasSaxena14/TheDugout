import { Injectable } from '@nestjs/common';
import {
  formatMoney,
  type OwnerHint,
  playerRoleLabels,
  type PlayerStats,
  squadAdvice,
  squadPlayers,
  mostTeamCanBid,
} from '@thedugout/shared';
import { and, eq, min, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '../auctions/auctions.service.js';
import { purseBalances } from '../auctions/ledger.js';
import { AppError, notFound } from '../common/app-error.js';
import { DatabaseService } from '../database/database.service.js';
import { auctions, franchises, players } from '../database/schema.js';
import { helpedGaps, realGaps } from './squad-gaps.js';
import { GroqClient } from './groq.client.js';

const hintWords = z.object({ text: z.string().trim().min(8).max(260) });

const TASK = `Write a private note to a team owner about the player now up for auction.
Return {"text": string}. One or two sentences, under 40 words, speaking to the owner as "you".
Say whether the player helps with a gap in their squad (helpsWith). If helpsWith is empty but playersStillNeeded is above zero, say the player would fill one of the places still needed; never say they do not help then. Then suggest stopping at suggestedLimit. Use the money exactly as written and mention no other amounts.`;

// Notes are the same for the same lot, squad and purse, so each is written once
const CACHE_LIMIT = 500;

// A private note for a team's owner about the player under the hammer: whether they fill a gap
// and what the purse allows. Only the owner of the team may read it, so it never tips off a rival.
@Injectable()
export class HintService {
  private readonly cache = new Map<string, OwnerHint>();

  constructor(
    private readonly database: DatabaseService,
    private readonly groq: GroqClient,
  ) {}

  async hint(
    actor: Actor,
    auctionId: string,
    franchiseId: string,
    playerId: string | null,
  ): Promise<OwnerHint> {
    const facts = await this.database.withTenant(
      { userId: actor.userId, orgId: actor.orgId },
      async (tx) => {
        const [auction] = await tx
          .select()
          .from(auctions)
          .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, actor.orgId)));
        if (!auction) throw notFound('Auction');
        const [team] = await tx
          .select()
          .from(franchises)
          .where(and(eq(franchises.id, franchiseId), eq(franchises.auctionId, auctionId)));
        if (!team) throw notFound('Team');
        if (team.ownerUserId !== actor.userId) {
          throw new AppError('forbidden', 'Only the owner of this team can see its notes');
        }
        const squad = await tx
          .select()
          .from(players)
          .where(and(eq(players.franchiseId, franchiseId), eq(players.status, 'sold')));
        const [lot] = playerId
          ? await tx
              .select()
              .from(players)
              .where(and(eq(players.id, playerId), eq(players.auctionId, auctionId)))
          : [];
        const [cheapest] = await tx
          .select({ price: min(players.basePrice) })
          .from(players)
          .where(
            and(
              eq(players.auctionId, auctionId),
              ne(players.status, 'sold'),
              ne(players.role, 'coach'),
            ),
          );
        const purse = (await purseBalances(tx, [franchiseId])).get(franchiseId) ?? 0;
        return { auction, squad, lot, purse, cheapest: cheapest?.price ?? 0 };
      },
    );

    const { auction, squad, lot, purse } = facts;
    const money = (amount: number) => formatMoney(amount, auction.currency);
    // A football manager is bought on top of the squad, so places count players only
    const bought = squadPlayers(squad);
    const spotsLeft = Math.max(0, auction.squadMax - bought.length);
    const needed = Math.max(0, auction.squadMin - bought.length);
    // The room's own rule: keep enough back to buy the rest of the minimum squad at the lowest
    // base price left
    const mostYouCanBid = mostTeamCanBid(
      { purse, squad: bought.length, overseas: 0, coaches: 0 },
      lot?.role === 'coach',
      {
        squadMin: auction.squadMin,
        squadMax: auction.squadMax,
        overseasMax: auction.overseasMax,
        managers: auction.sport === 'football',
        floor: Number(facts.cheapest),
      },
    );
    const perSpot = Math.floor(purse / Math.max(1, needed || spotsLeft));
    const shape = (rows: typeof squad) =>
      rows.map((row) => ({ ...row, stats: row.stats as PlayerStats | null }));
    const rules = { squadMin: auction.squadMin, squadMax: auction.squadMax };
    const advice = squadAdvice(auction.sport, shape(squad), rules);
    const gaps = realGaps(advice);
    const fills = lot
      ? helpedGaps(advice, squadAdvice(auction.sport, shape([...squad, lot]), rules)).map(
          (gap) => gap.text,
        )
      : [];
    // About a fair share of the purse for each place, more for a top player who fills a gap,
    // never more than the purse can spare, and never below the opening price
    const stretch =
      fills.length > 0 && (lot?.rating ?? 0) >= 85 ? 1.6 : fills.length > 0 ? 1.25 : 1;
    const suggestedLimit = lot
      ? Math.min(
          mostYouCanBid,
          Math.max(lot.basePrice, Math.min(mostYouCanBid, Math.round(perSpot * stretch))),
        )
      : perSpot;
    const overseasFull =
      Boolean(lot?.overseas) &&
      lot?.role !== 'coach' &&
      bought.filter((row) => row.overseas).length >= auction.overseasMax;
    const base = {
      playerId: lot?.id ?? null,
      facts: {
        purse,
        spotsLeft,
        perSpot,
        limit: lot ? suggestedLimit : null,
        fills: fills[0] ?? null,
      },
    };

    const key = `${franchiseId}:${lot?.id ?? '-'}:${squad.length}:${purse}`;
    const known = this.cache.get(key);
    if (known) return known;

    const plain = plainHint({
      name: lot?.name ?? null,
      fills,
      overseasFull,
      purse: money(purse),
      spotsLeft,
      perSpot: money(perSpot),
      limit: lot ? money(suggestedLimit) : null,
      needed,
    });
    const written =
      lot && !overseasFull && spotsLeft > 0
        ? await this.groq.json(hintWords, {
            fast: true,
            task: TASK,
            timeoutMs: 4000,
            maxTokens: 200,
            facts: {
              player: `${lot.name}, ${playerRoleLabels[lot.role]}${lot.rating ? `, rated ${lot.rating}` : ''}`,
              basePrice: money(lot.basePrice),
              helpsWith: fills,
              stillMissing: gaps.map((g) => g.text).slice(0, 4),
              purse: money(purse),
              spotsLeft,
              playersStillNeeded: needed,
              suggestedLimit: money(suggestedLimit),
            },
          })
        : null;
    const hint: OwnerHint = written
      ? { ...base, text: written.text, source: 'groq' }
      : { ...base, text: plain, source: 'plain' };
    if (this.cache.size >= CACHE_LIMIT) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, hint);
    return hint;
  }
}

export function plainHint(input: {
  name: string | null;
  fills: string[];
  overseasFull: boolean;
  purse: string;
  spotsLeft: number;
  perSpot: string;
  limit?: string | null;
  // Places still to fill before the squad reaches its minimum
  needed?: number;
}): string {
  if (input.spotsLeft === 0) return 'Your squad is full.';
  const budget = `You have ${input.purse} for ${input.spotsLeft} ${input.spotsLeft === 1 ? 'place' : 'places'}, about ${input.perSpot} each.`;
  if (!input.name) return budget;
  if (input.overseasFull) return `${input.name} is overseas and your overseas places are full.`;
  const gap = input.fills[0];
  const stop = input.limit ? ` A sensible limit is ${input.limit}.` : '';
  return gap
    ? `${input.name} would help with a gap (${gap.charAt(0).toLowerCase()}${gap.slice(1)}).${stop} ${budget}`
    : (input.needed ?? 0) > 0
      ? `${input.name} would fill one of the ${input.needed} ${input.needed === 1 ? 'place' : 'places'} you still need.${stop} ${budget}`
      : `${input.name} does not help with any gap in your squad.${stop} ${budget}`;
}
