import { Injectable } from '@nestjs/common';
import type { LiveEventRecord } from '@leagueforge/shared';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { DatabaseService, type Transaction } from '../database/database.service.js';
import { auctionEvents, auctions, auctionSnapshots, franchises } from '../database/schema.js';
import { initialState, replay, type ReplayState } from './replay.js';

// Reads the permanent event log: replays it into state, and saves a snapshot every so often so a
// long auction is rebuilt from near its end instead of from lot one
@Injectable()
export class EventLogService {
  constructor(private readonly database: DatabaseService) {}

  async replayState(tx: Transaction, auctionId: string): Promise<ReplayState> {
    const [auction] = await tx
      .select({ purse: auctions.purse })
      .from(auctions)
      .where(eq(auctions.id, auctionId));
    const teams = await tx
      .select({ id: franchises.id })
      .from(franchises)
      .where(eq(franchises.auctionId, auctionId));
    const [snapshot] = await tx
      .select()
      .from(auctionSnapshots)
      .where(eq(auctionSnapshots.auctionId, auctionId))
      .orderBy(desc(auctionSnapshots.seq))
      .limit(1);
    const start =
      (snapshot?.state as ReplayState | undefined) ??
      initialState(
        teams.map((team) => team.id),
        auction?.purse ?? 0,
      );
    const events = await tx
      .select({ seq: auctionEvents.seq, type: auctionEvents.type, payload: auctionEvents.payload })
      .from(auctionEvents)
      .where(and(eq(auctionEvents.auctionId, auctionId), gt(auctionEvents.seq, start.seq)))
      .orderBy(asc(auctionEvents.seq));
    return replay(start, events);
  }

  async snapshotIfDue(orgId: string, auctionId: string, every: number): Promise<void> {
    await this.database.withTenant({ orgId }, async (tx) => {
      const [last] = await tx
        .select({ seq: auctionSnapshots.seq })
        .from(auctionSnapshots)
        .where(eq(auctionSnapshots.auctionId, auctionId))
        .orderBy(desc(auctionSnapshots.seq))
        .limit(1);
      const state = await this.replayState(tx, auctionId);
      if (state.seq - (last?.seq ?? 0) < every) return;
      await tx
        .insert(auctionSnapshots)
        .values({
          auctionId,
          organizationId: orgId,
          seq: state.seq,
          state: state as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing();
    });
  }

  async history(
    orgId: string,
    auctionId: string,
    after: number,
    limit: number,
  ): Promise<LiveEventRecord[]> {
    const rows = await this.database.withTenant({ orgId }, (tx) =>
      tx
        .select()
        .from(auctionEvents)
        .where(and(eq(auctionEvents.auctionId, auctionId), gt(auctionEvents.seq, after)))
        .orderBy(asc(auctionEvents.seq))
        .limit(limit),
    );
    return rows.map((row) => ({
      seq: row.seq,
      type: row.type,
      payload: row.payload,
      at: row.occurredAt.toISOString(),
    }));
  }
}
