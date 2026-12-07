import { Injectable } from '@nestjs/common';
import {
  type AuctionReview,
  type Currency,
  formatMoney,
  playerRoleLabels,
  type PlayerStats,
  type ReviewPick,
  type TeamReview,
  squadPlayers,
} from '@thedugout/shared';
import { and, count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Actor } from '../auctions/auctions.service.js';
import { purseBalances } from '../auctions/ledger.js';
import { AppError, notFound } from '../common/app-error.js';
import { DatabaseService, type Transaction } from '../database/database.service.js';
import { auctionReviews, auctions, bids, franchises, players } from '../database/schema.js';
import { GroqClient } from './groq.client.js';
import { type ScoredPlayer, type ScoredTeam, scoreTeams } from './team-grades.js';
import { teamOrder } from '../auctions/team-order.js';

// A player rated this well going unsold makes the story
const BIG_NAME = 80;

const line = (max: number) => z.string().trim().min(1).max(max);
const reviewWords = z.object({
  headline: line(140),
  story: z.array(line(900)).min(1).max(5),
  teams: z
    .array(
      z.object({
        id: z.string(),
        verdict: line(400),
        strengths: z.array(line(160)).max(4),
        gaps: z.array(line(160)).max(4),
      }),
    )
    .max(20),
});
type ReviewWords = z.infer<typeof reviewWords>;

const TASK = `Write the end-of-auction review.
Return {"headline": string, "story": string[], "teams": [{"id": string, "verdict": string, "strengths": string[], "gaps": string[]}]}.
headline: one punchy line about how the auction went, under 14 words.
story: 2 to 4 short paragraphs telling the story of the room: the record buys, the bidding wars, the steals and the big names nobody bought. Only the first recordBuys entry is the record; call no other buy a record.
The user message says what format the auction was (format); judge every team by what that format asks of it, and say so in the verdicts.
teams: one entry per team, with the same id. verdict: two sentences explaining the grade it was given. strengths (the pros) and gaps (the cons): up to 3 short phrases each, drawn from its covered and missing lists.`;

// What kind of auction it was changes what a good side looks like, so the model is told
const formatOf = (mode: string | null) =>
  mode === 'mini'
    ? 'a mini auction: a small pool and short squads, so a few well-judged buys decide it and every rupee matters'
    : mode === 'small'
      ? 'a small quick auction with a modest pool, so sides are judged on the quality of a few picks'
      : 'a mega auction: every team builds a full squad from scratch, so balance, depth and purse planning all count';

interface Facts {
  auction: { name: string; sport: string; currency: Currency; mode: string | null };
  scored: ScoredTeam[];
  teamsById: Map<string, { name: string; spent: number; purseLeft: number; squad: ScoredPlayer[] }>;
  topBuys: (ScoredPlayer & { team: string })[];
  wars: (ScoredPlayer & { team: string; bids: number })[];
  unsold: ScoredPlayer[];
  totals: { sold: number; unsold: number; spent: number; bids: number };
}

// Every team's report card and the story of the room, once the last lot has gone. The grades
// and picks are worked out here; Groq only writes the sentences, and its first good answer is
// kept, so everyone reads the same review. Without Groq the review is written in plain sentences
// and not kept, so a later visit can still get the written one.
@Injectable()
export class ReviewService {
  constructor(
    private readonly database: DatabaseService,
    private readonly groq: GroqClient,
  ) {}

  async review(actor: Actor, auctionId: string): Promise<AuctionReview> {
    const tenant = { userId: actor.userId, orgId: actor.orgId };
    const facts = await this.database.withTenant(tenant, async (tx) => {
      const [auction] = await tx
        .select()
        .from(auctions)
        .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, actor.orgId)));
      if (!auction) throw notFound('Auction');
      if (auction.status !== 'completed') {
        throw new AppError('conflict', 'The review is written once the auction is over');
      }
      const [saved] = await tx
        .select()
        .from(auctionReviews)
        .where(eq(auctionReviews.auctionId, auctionId));
      if (saved) {
        const kept = saved.review as unknown as AuctionReview;
        const current = kept.teams.every(
          (team) => Array.isArray(team.picks) && team.picks.every((p) => Array.isArray(p.kinds)),
        );
        if (current) return kept;
        // Kept before report cards named their four players this way: the words stay, the picks
        // are worked out again
        const facts = await this.gather(tx, auction);
        const picks = new Map(facts.scored.map((team) => [team.id, team.picks]));
        const updated: AuctionReview = {
          ...kept,
          teams: kept.teams.map((team): TeamReview => ({
            franchiseId: team.franchiseId,
            grade: team.grade,
            score: team.score,
            parts: team.parts,
            verdict: team.verdict,
            strengths: team.strengths,
            gaps: team.gaps,
            picks: picks.get(team.franchiseId) ?? [],
            side: team.side,
          })),
        };
        await tx
          .update(auctionReviews)
          .set({ review: updated as unknown as Record<string, unknown> })
          .where(eq(auctionReviews.auctionId, auctionId));
        return updated;
      }
      return this.gather(tx, auction);
    });
    if ('createdAt' in facts) return facts;

    const words = await this.groq.json(reviewWords, {
      task: TASK,
      facts: this.prompt(facts),
      timeoutMs: 25_000,
      maxTokens: 3000,
    });
    const review = this.compose(auctionId, facts, words);
    if (review.source !== 'groq') return review;

    return this.database.withTenant(tenant, async (tx) => {
      await tx
        .insert(auctionReviews)
        .values({
          auctionId,
          organizationId: actor.orgId,
          review: review as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing();
      // Two people opening the results together both wrote one; the first kept wins for both
      const [kept] = await tx
        .select()
        .from(auctionReviews)
        .where(eq(auctionReviews.auctionId, auctionId));
      return (kept?.review as unknown as AuctionReview | undefined) ?? review;
    });
  }

  private async gather(tx: Transaction, auction: typeof auctions.$inferSelect): Promise<Facts> {
    const teams = await tx
      .select()
      .from(franchises)
      .where(eq(franchises.auctionId, auction.id))
      .orderBy(...teamOrder);
    const pool = await tx.select().from(players).where(eq(players.auctionId, auction.id));
    const bidCounts = await tx
      .select({ playerId: bids.playerId, n: count() })
      .from(bids)
      .where(eq(bids.auctionId, auction.id))
      .groupBy(bids.playerId)
      .orderBy(desc(count()));
    const bidsOn = new Map(bidCounts.map(({ playerId, n }) => [playerId, n]));
    const balances = await purseBalances(
      tx,
      teams.map((team) => team.id),
    );

    const scoredPlayer = (row: typeof players.$inferSelect): ScoredPlayer => ({
      id: row.id,
      name: row.name,
      role: row.role,
      price: row.soldPrice ?? 0,
      basePrice: row.basePrice,
      rating: row.rating,
      imageUrl: row.imageUrl,
      style: row.style,
      stats: row.stats as PlayerStats | null,
      overseas: row.overseas,
      bids: bidsOn.get(row.id) ?? 0,
    });
    const sold = pool.filter((row) => row.status === 'sold');
    const teamsById = new Map(
      teams.map((team) => {
        const squad = sold.filter((row) => row.franchiseId === team.id).map(scoredPlayer);
        return [
          team.id,
          {
            name: team.name,
            spent: squad.reduce((sum, p) => sum + p.price, 0),
            purseLeft: balances.get(team.id) ?? 0,
            squad,
          },
        ];
      }),
    );
    const scored = scoreTeams(
      auction.sport,
      { squadMin: auction.squadMin, squadMax: auction.squadMax },
      teams
        .map((team) => ({ id: team.id, ...teamsById.get(team.id)!, purseRemaining: 0 }))
        // A team that bought nobody took no part and gets no card
        .filter((team) => team.squad.length > 0),
    );
    const teamOf = (row: typeof players.$inferSelect) =>
      teams.find((team) => team.id === row.franchiseId)?.name ?? 'a team';
    const byId = new Map(pool.map((row) => [row.id, row]));

    return {
      auction: {
        name: auction.name,
        sport: auction.sport,
        currency: auction.currency,
        mode: auction.mode,
      },
      scored,
      teamsById,
      topBuys: [...sold]
        .sort((a, b) => (b.soldPrice ?? 0) - (a.soldPrice ?? 0))
        .slice(0, 5)
        .map((row) => ({ ...scoredPlayer(row), team: teamOf(row) })),
      wars: bidCounts
        .slice(0, 5)
        .map(({ playerId, n }) => ({ row: byId.get(playerId), n }))
        .filter((war) => war.row?.status === 'sold' && war.n >= 3)
        .slice(0, 3)
        .map(({ row, n }) => ({ ...scoredPlayer(row!), team: teamOf(row!), bids: n })),
      unsold: pool
        .filter((row) => row.status === 'unsold' && (row.rating ?? 0) >= BIG_NAME)
        .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
        .slice(0, 5)
        .map(scoredPlayer),
      totals: {
        sold: sold.length,
        unsold: pool.filter((row) => row.status === 'unsold').length,
        spent: sold.reduce((sum, row) => sum + (row.soldPrice ?? 0), 0),
        bids: bidCounts.reduce((sum, war) => sum + war.n, 0),
      },
    };
  }

  // What Groq is shown: money already written out, so it never has to do sums or conversions
  private prompt(facts: Facts) {
    const money = (amount: number) => formatMoney(amount, facts.auction.currency);
    const who = (p: ReviewPick | ScoredPlayer | null) =>
      p
        ? `${p.name} (${playerRoleLabels[p.role]}, rated ${p.rating ?? 'unrated'}, ${money(p.price)})`
        : null;
    return {
      auction: facts.auction.name,
      sport: facts.auction.sport,
      format: formatOf(facts.auction.mode),
      totals: {
        sold: facts.totals.sold,
        unsold: facts.totals.unsold,
        spent: money(facts.totals.spent),
      },
      teams: facts.scored.map((team) => {
        const info = facts.teamsById.get(team.id)!;
        return {
          id: team.id,
          name: team.name,
          grade: team.grade,
          rank: facts.scored.indexOf(team) + 1,
          marks: team.parts,
          spent: money(info.spent),
          purseLeft: money(info.purseLeft),
          squadSize: squadPlayers(info.squad).length,
          bestBuy: who(team.bestBuy),
          overpay: who(team.overpay),
          covered: team.advice
            .filter((a) => a.tone === 'good')
            .map((a) => a.text)
            .slice(0, 5),
          missing: team.advice
            .filter((a) => a.tone === 'need')
            .map((a) => a.text)
            .slice(0, 5),
        };
      }),
      recordBuys: facts.topBuys.map((p) => `${who(p)} to ${p.team}`),
      biddingWars: facts.wars.map(
        (p) => `${p.name}: ${p.bids} bids, went to ${p.team} for ${money(p.price)}`,
      ),
      bigNamesUnsold: facts.unsold.map(
        (p) => `${p.name} (${playerRoleLabels[p.role]}, rated ${p.rating})`,
      ),
    };
  }

  private compose(auctionId: string, facts: Facts, words: ReviewWords | null): AuctionReview {
    const money = (amount: number) => formatMoney(amount, facts.auction.currency);
    const written = new Map(words?.teams.map((team) => [team.id, team]));
    const teams: TeamReview[] = facts.scored.map((team) => {
      const mine = written.get(team.id);
      const plain = plainTeam(team, money);
      return {
        franchiseId: team.id,
        grade: team.grade,
        score: team.score,
        parts: team.parts,
        verdict: mine?.verdict ?? plain.verdict,
        strengths: mine?.strengths.length ? mine.strengths : plain.strengths,
        gaps: mine ? mine.gaps : plain.gaps,
        picks: team.picks,
        side: team.side,
      };
    });
    // Groq's words count only if it wrote for every team; otherwise the plain review stands
    const complete = Boolean(words) && facts.scored.every((team) => written.has(team.id));
    return {
      auctionId,
      source: complete ? 'groq' : 'plain',
      story:
        complete && words
          ? { headline: words.headline, body: words.story }
          : plainStory(facts, money),
      teams,
      createdAt: new Date().toISOString(),
    };
  }
}

function plainTeam(team: ScoredTeam, money: (amount: number) => string) {
  const strongest = Object.entries(team.parts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'strength';
  const reason: Record<string, string> = {
    strength: 'the strongest side on paper',
    balance: 'a well balanced squad',
    value: 'smart spending',
    depth: 'a full squad',
  };
  const buy = team.bestBuy
    ? ` ${team.bestBuy.name} at ${money(team.bestBuy.price)} was the buy of their auction.`
    : '';
  return {
    verdict: `${team.name} earn a ${team.grade}, built on ${reason[strongest] ?? 'their squad'}.${buy}`,
    strengths: team.advice
      .filter((a) => a.tone === 'good')
      .map((a) => a.text)
      .slice(0, 3),
    gaps: team.advice
      .filter((a) => a.tone === 'need')
      .map((a) => a.text)
      .slice(0, 3),
  };
}

function plainStory(facts: Facts, money: (amount: number) => string) {
  const top = facts.scored[0];
  const record = facts.topBuys[0];
  const war = facts.wars[0];
  const body: string[] = [
    `${facts.totals.sold} players sold for ${money(facts.totals.spent)}${facts.totals.unsold ? `, with ${facts.totals.unsold} left unsold` : ''}.`,
  ];
  if (record)
    body.push(
      `The record buy was ${record.name}, who went to ${record.team} for ${money(record.price)}.`,
    );
  if (war)
    body.push(
      `${war.name} drew the fiercest bidding: ${war.bids} bids before ${war.team} won at ${money(war.price)}.`,
    );
  if (facts.unsold.length > 0) {
    body.push(
      `Nobody bid for ${facts.unsold
        .map((p) => p.name)
        .slice(0, 3)
        .join(', ')}.`,
    );
  }
  return {
    headline: top
      ? `${top.name} come out on top with a ${top.grade}`
      : `${facts.auction.name} is over`,
    body,
  };
}
