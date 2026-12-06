import { Injectable } from '@nestjs/common';
import {
  type AuctionReport,
  playerRoles,
  type PlayerRole,
  type ReportPlayer,
} from '@thedugout/shared';
import { and, asc, count, eq } from 'drizzle-orm';
import { notFound } from '../common/app-error.js';
import { DatabaseService } from '../database/database.service.js';
import { auctions, bids, franchises, players } from '../database/schema.js';
import type { Actor } from './auctions.service.js';
import { purseBalances } from './ledger.js';
import { teamOrder } from './team-order.js';

type PlayerRow = typeof players.$inferSelect;

const reportPlayer = (row: PlayerRow): ReportPlayer => ({
  id: row.id,
  lot: row.lot,
  name: row.name,
  role: row.role,
  country: row.country,
  overseas: row.overseas,
  basePrice: row.basePrice,
  price: row.soldPrice,
  rating: row.rating,
  imageUrl: row.imageUrl,
});

// Rupees as plain integers, and every text field quoted, so a spreadsheet reads it unchanged
const csvCell = (value: string | number | boolean | null) => {
  if (value === null) return '';
  const text = String(value);
  // A leading =, +, - or @ would be run as a formula by a spreadsheet
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return typeof value === 'number' ? text : `"${safe.replaceAll('"', '""')}"`;
};

// Read-only views of an auction's outcome. Purses come from the ledger, the permanent record,
// rather than from the live room.
@Injectable()
export class ReportsService {
  constructor(private readonly database: DatabaseService) {}

  async report(actor: Actor, auctionId: string): Promise<AuctionReport> {
    return this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, async (tx) => {
      const [auction] = await tx
        .select()
        .from(auctions)
        .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, actor.orgId)));
      if (!auction) throw notFound('Auction');
      const teams = await tx
        .select()
        .from(franchises)
        .where(eq(franchises.auctionId, auctionId))
        .orderBy(...teamOrder);
      const pool = await tx
        .select()
        .from(players)
        .where(eq(players.auctionId, auctionId))
        .orderBy(asc(players.lot));
      const [bidCount] = await tx
        .select({ n: count() })
        .from(bids)
        .where(eq(bids.auctionId, auctionId));
      const balances = await purseBalances(
        tx,
        teams.map((team) => team.id),
      );

      const sold = pool.filter((row) => row.status === 'sold');
      const byPrice = (a: ReportPlayer, b: ReportPlayer) =>
        (b.price ?? 0) - (a.price ?? 0) || a.lot - b.lot;

      return {
        auction: {
          id: auction.id,
          name: auction.name,
          status: auction.status,
          purse: auction.purse,
          format: auction.format,
          sport: auction.sport,
          currency: auction.currency,
        },
        totals: {
          players: pool.length,
          sold: sold.length,
          unsold: pool.filter((row) => row.status === 'unsold').length,
          available: pool.filter((row) => row.status === 'available').length,
          spent: sold.reduce((sum, row) => sum + (row.soldPrice ?? 0), 0),
          bids: bidCount?.n ?? 0,
        },
        teams: teams.map((team) => {
          const squad = sold
            .filter((row) => row.franchiseId === team.id)
            .map(reportPlayer)
            .sort(byPrice);
          const byRole = Object.fromEntries(playerRoles.map((role) => [role, 0])) as Record<
            PlayerRole,
            number
          >;
          for (const player of squad) byRole[player.role]++;
          return {
            id: team.id,
            name: team.name,
            code: team.code,
            primaryColor: team.primaryColor,
            secondaryColor: team.secondaryColor,
            logoUrl: team.logoUrl,
            spent: squad.reduce((sum, player) => sum + (player.price ?? 0), 0),
            purseRemaining: balances.get(team.id) ?? 0,
            overseas: squad.filter((player) => player.overseas).length,
            byRole,
            squad,
          };
        }),
        topBuys: sold
          .map((row) => ({ ...reportPlayer(row), franchiseId: row.franchiseId! }))
          .sort(byPrice)
          .slice(0, 10),
        unsold: pool.filter((row) => row.status === 'unsold').map(reportPlayer),
      };
    });
  }

  // One row per player in the pool, grouped by team, for spreadsheets
  async csv(actor: Actor, auctionId: string): Promise<{ name: string; body: string }> {
    const report = await this.report(actor, auctionId);
    const unit = report.auction.currency;
    const header = [
      'Team',
      'Lot',
      'Player',
      'Role',
      'Country',
      'Overseas',
      `Base price (${unit})`,
      `Price (${unit})`,
    ];
    const row = (team: string, player: ReportPlayer) =>
      [
        team,
        player.lot,
        player.name,
        player.role,
        player.country,
        player.overseas,
        player.basePrice,
        player.price,
      ]
        .map(csvCell)
        .join(',');
    const lines = [
      header.map(csvCell).join(','),
      ...report.teams.flatMap((team) => team.squad.map((player) => row(team.name, player))),
      ...report.unsold.map((player) => row('Unsold', player)),
    ];
    const slug = report.auction.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    return { name: `${slug || 'auction'}-results.csv`, body: `\uFEFF${lines.join('\r\n')}\r\n` };
  }
}
