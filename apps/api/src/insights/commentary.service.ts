import { Injectable, Logger } from '@nestjs/common';
import {
  formatMoney,
  type LiveResult,
  playerRoleLabels,
  type PlayerStats,
  type SaleCommentary,
  squadAdvice,
} from '@thedugout/shared';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { purseBalances } from '../auctions/ledger.js';
import { DatabaseService } from '../database/database.service.js';
import { auctions, bids, franchises, players } from '../database/schema.js';
import { filledGaps } from './squad-gaps.js';
import { GroqClient } from './groq.client.js';

const commentaryLine = z.object({ line: z.string().trim().min(8).max(220) });

const TASK = `Write one line of live auction commentary about the sale described.
Return {"line": string}. Under 22 words. Name the buying team. Mention the price only if it is notable (a record, far above base, or a bargain). If the sale fills a gap in their squad, or came after a bidding war, say so.`;

// A line of broadcast commentary for each sale, written after the server has recorded it and sent
// a moment later. It is only colour: the room has already shown the sale, and if Groq is slow or
// off the room simply keeps its own fixed lines.
@Injectable()
export class CommentaryService {
  private readonly logger = new Logger(CommentaryService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly groq: GroqClient,
  ) {}

  async forSale(
    orgId: string,
    auctionId: string,
    result: LiveResult,
  ): Promise<SaleCommentary | null> {
    if (!this.groq.enabled || result.type !== 'sold' || !result.franchiseId) return null;
    try {
      const facts = await this.database.withTenant({ orgId }, async (tx) => {
        const [auction] = await tx.select().from(auctions).where(eq(auctions.id, auctionId));
        const [player] = await tx.select().from(players).where(eq(players.id, result.playerId));
        const [buyer] = await tx
          .select()
          .from(franchises)
          .where(eq(franchises.id, result.franchiseId!));
        if (!auction || !player || !buyer) return null;
        const trail = await tx
          .select({ franchiseId: bids.franchiseId, amount: bids.amount })
          .from(bids)
          .where(and(eq(bids.auctionId, auctionId), eq(bids.playerId, player.id)))
          .orderBy(desc(bids.amount));
        const squad = await tx
          .select()
          .from(players)
          .where(and(eq(players.franchiseId, buyer.id), eq(players.status, 'sold')));
        const [record] = await tx
          .select({ price: players.soldPrice })
          .from(players)
          .where(and(eq(players.auctionId, auctionId), eq(players.status, 'sold')))
          .orderBy(desc(players.soldPrice))
          .limit(1);
        const purse = (await purseBalances(tx, [buyer.id])).get(buyer.id) ?? 0;

        const shape = (rows: typeof squad) =>
          rows.map((row) => ({ ...row, stats: row.stats as PlayerStats | null }));
        const rules = { squadMin: auction.squadMin, squadMax: auction.squadMax };
        const before = squadAdvice(
          auction.sport,
          shape(squad.filter((row) => row.id !== player.id)),
          rules,
        );
        const filled = filledGaps(before, squadAdvice(auction.sport, shape(squad), rules));
        const underbidder = trail.find((bid) => bid.franchiseId !== buyer.id)?.franchiseId;
        const money = (amount: number) => formatMoney(amount, auction.currency);
        const price = result.price ?? 0;
        return {
          sport: auction.sport,
          player: `${player.name}, ${playerRoleLabels[player.role]}${player.rating ? `, rated ${player.rating}` : ''}, from ${player.country}`,
          buyer: buyer.name,
          price: money(price),
          basePrice: money(player.basePrice),
          timesBase: Math.round((price / Math.max(1, player.basePrice)) * 10) / 10,
          recordOfTheAuction: (record?.price ?? 0) <= price,
          bids: trail.length,
          teamsBidding: new Set(trail.map((bid) => bid.franchiseId)).size,
          underbidder: underbidder
            ? ((
                await tx
                  .select({ name: franchises.name })
                  .from(franchises)
                  .where(eq(franchises.id, underbidder))
              )[0]?.name ?? null)
            : null,
          fillsGap: filled.map((a) => a.text).slice(0, 2),
          buyerSquadNow: squad.length,
          buyerPurseLeft: money(purse),
        };
      });
      if (!facts) return null;
      const written = await this.groq.json(commentaryLine, {
        fast: true,
        task: TASK,
        facts,
        timeoutMs: 4000,
        maxTokens: 220,
      });
      return written ? { seq: result.seq, playerId: result.playerId, line: written.line } : null;
    } catch (error) {
      this.logger.warn(`No commentary for lot ${result.seq}: ${(error as Error).message}`);
      return null;
    }
  }
}
