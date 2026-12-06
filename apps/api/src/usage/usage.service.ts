import { Injectable } from '@nestjs/common';
import type { UsageMonth, UsageReport } from '@thedugout/shared';
import { sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';

interface MonthRow extends Record<string, unknown> {
  month: string;
  auctions_run: number;
  matches_played: number;
  leagues_active: number;
  leagues_returning: number;
}

interface TotalsRow extends Record<string, unknown> {
  auctions_run: number;
  matches_played: number;
  leagues: number;
  leagues_returned: number;
  since: string | null;
}

@Injectable()
export class UsageService {
  constructor(private readonly database: DatabaseService) {}

  async report(now = new Date()): Promise<UsageReport> {
    const db = this.database.db;
    const { rows } = await db.execute<MonthRow>(sql`
      WITH firsts AS (
        SELECT organization_id, min(month) AS first FROM usage_events GROUP BY organization_id
      ),
      league_months AS (
        SELECT month, organization_id,
               count(*) FILTER (WHERE kind = 'auction_run') AS auctions,
               count(*) FILTER (WHERE kind = 'match_played') AS matches
        FROM usage_events
        WHERE month >= date_trunc('month', now()) - interval '11 months'
        GROUP BY month, organization_id
      )
      SELECT to_char(l.month, 'YYYY-MM') AS month,
             sum(l.auctions)::int AS auctions_run,
             sum(l.matches)::int AS matches_played,
             count(*)::int AS leagues_active,
             (count(*) FILTER (WHERE f.first < l.month))::int AS leagues_returning
      FROM league_months l JOIN firsts f USING (organization_id)
      GROUP BY l.month
      ORDER BY l.month
    `);
    const { rows: totals } = await db.execute<TotalsRow>(sql`
      WITH per_league AS (
        SELECT organization_id, count(DISTINCT month) AS months FROM usage_events
        GROUP BY organization_id
      )
      SELECT
        (SELECT count(*) FROM usage_events WHERE kind = 'auction_run')::int AS auctions_run,
        (SELECT count(*) FROM usage_events WHERE kind = 'match_played')::int AS matches_played,
        (SELECT count(*) FROM per_league)::int AS leagues,
        (SELECT count(*) FROM per_league WHERE months > 1)::int AS leagues_returned,
        (SELECT to_char(min(month), 'YYYY-MM') FROM usage_events) AS since
    `);
    const byMonth = new Map(rows.map((row) => [row.month, row]));
    const months: UsageMonth[] = lastTwelveMonths(now).map((month) => {
      const row = byMonth.get(month);
      return {
        month,
        auctionsRun: row?.auctions_run ?? 0,
        matchesPlayed: row?.matches_played ?? 0,
        leaguesActive: row?.leagues_active ?? 0,
        leaguesReturning: row?.leagues_returning ?? 0,
      };
    });
    const total = totals[0];
    return {
      months,
      totals: {
        auctionsRun: total?.auctions_run ?? 0,
        matchesPlayed: total?.matches_played ?? 0,
        leagues: total?.leagues ?? 0,
        leaguesReturned: total?.leagues_returned ?? 0,
      },
      since: total?.since ?? null,
    };
  }
}

export function lastTwelveMonths(now: Date): string[] {
  return Array.from({ length: 12 }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (11 - index), 1));
    return date.toISOString().slice(0, 7);
  });
}
