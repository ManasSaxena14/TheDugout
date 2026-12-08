import { Injectable } from '@nestjs/common';
import { can, type RoomPreview } from '@thedugout/shared';
import { and, eq } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { AuditService } from '../audit/audit.service.js';
import type { ClientInfo } from '../common/decorators.js';
import { DatabaseService, type Transaction } from '../database/database.service.js';
import { auctions, franchises, memberships, organizations, users } from '../database/schema.js';
import { AuctionCache } from './auction-cache.js';
import { PresetsService } from './presets.service.js';
import { teamOrder } from './team-order.js';

type AuctionRow = typeof auctions.$inferSelect;

const UNIQUE_VIOLATION = '23505';
const isUnique = (error: unknown) => {
  const cause = (error as { cause?: { code?: string } }).cause ?? error;
  return (cause as { code?: string }).code === UNIQUE_VIOLATION;
};

const roomNotFound = () =>
  new AppError('not_found', 'This room link does not work. Ask the host for a new one.');

// A team can change hands until the bidding starts
const picking = (status: AuctionRow['status']) => status === 'draft' || status === 'ready';

// Rooms shared as links. The code is the only way in: it opens one auction, and joining makes the
// person a team owner in the league that runs it, so they can bid for the team they pick.
@Injectable()
export class RoomsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly cache: AuctionCache,
    private readonly presets: PresetsService,
  ) {}

  preview(code: string): Promise<RoomPreview> {
    return this.database.withTenant({ roomCode: code }, async (tx) => {
      const auction = await this.findRoom(tx, code);
      await this.database.setTenant(tx, { orgId: auction.organizationId });
      return this.describe(tx, auction);
    });
  }

  async join(
    userId: string,
    code: string,
    input: { displayName: string; franchiseId: string | null },
    client: ClientInfo,
  ): Promise<{ orgId: string; auctionId: string }> {
    const result = await this.database.withTenant({ userId, roomCode: code }, async (tx) => {
      const found = await this.findRoom(tx, code);
      const orgId = found.organizationId;
      // The code only lets its holder read the room; the lock is taken as the league
      await this.database.setTenant(tx, { userId, orgId });
      const auction = await this.lock(tx, orgId, found.id);

      await tx
        .update(users)
        .set({ displayName: input.displayName, updatedAt: new Date() })
        .where(eq(users.id, userId));
      // Someone already in the league keeps their role; a newcomer joins to run a team
      const [added] = await tx
        .insert(memberships)
        .values({ organizationId: orgId, userId, role: 'team_owner' })
        .onConflictDoNothing()
        .returning({ userId: memberships.userId });
      if (added) {
        await this.audit.record(tx, {
          action: 'room.joined',
          actorUserId: userId,
          organizationId: orgId,
          targetType: 'auction',
          targetId: auction.id,
          ip: client.ip,
        });
      }
      if (input.franchiseId) await this.take(tx, auction, userId, input.franchiseId, client);
      return { orgId, auctionId: auction.id };
    });
    await this.cache.invalidate(result.orgId, result.auctionId);
    return result;
  }

  // A member takes an open team for themselves, giving up any team they held before
  async claim(
    userId: string,
    orgId: string,
    auctionId: string,
    franchiseId: string,
    client: ClientInfo,
  ): Promise<void> {
    await this.database.withTenant({ userId, orgId }, async (tx) => {
      const auction = await this.lock(tx, orgId, auctionId);
      await this.take(tx, auction, userId, franchiseId, client);
    });
    await this.cache.invalidate(orgId, auctionId);
  }

  async release(
    userId: string,
    orgId: string,
    auctionId: string,
    franchiseId: string,
    client: ClientInfo,
  ): Promise<void> {
    await this.database.withTenant({ userId, orgId }, async (tx) => {
      const auction = await this.lock(tx, orgId, auctionId);
      if (!picking(auction.status)) {
        throw new AppError('conflict', 'Owners are fixed once bidding starts');
      }
      const [left] = await tx
        .update(franchises)
        .set({ ownerUserId: null })
        .where(
          and(
            eq(franchises.id, franchiseId),
            eq(franchises.auctionId, auctionId),
            eq(franchises.ownerUserId, userId),
          ),
        )
        .returning({ id: franchises.id });
      if (!left) throw new AppError('conflict', 'You do not run this team');
      await this.audit.record(tx, {
        action: 'franchise.released',
        actorUserId: userId,
        organizationId: orgId,
        targetType: 'franchise',
        targetId: franchiseId,
        metadata: { auctionId },
        ip: client.ip,
      });
    });
    await this.cache.invalidate(orgId, auctionId);
  }

  private async take(
    tx: Transaction,
    auction: AuctionRow,
    userId: string,
    franchiseId: string,
    client: ClientInfo,
  ): Promise<void> {
    if (!picking(auction.status)) {
      throw new AppError('conflict', 'The bidding has started, so teams can no longer be picked');
    }
    const [team] = await tx
      .select({ id: franchises.id, owner: franchises.ownerUserId, name: franchises.name })
      .from(franchises)
      .where(and(eq(franchises.id, franchiseId), eq(franchises.auctionId, auction.id)))
      .for('update');
    if (!team) throw new AppError('not_found', 'Team not found');
    if (team.owner === userId) return;
    // A viewer could hold a team but never bid for it, leaving it without anyone at the table
    const [member] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(eq(memberships.organizationId, auction.organizationId), eq(memberships.userId, userId)),
      );
    if (!member || !(can(member.role, 'auctions:bid') || can(member.role, 'auctions:run'))) {
      throw new AppError(
        'forbidden',
        'Viewers cannot run a team. Ask an organiser to make you a team owner.',
      );
    }
    if (team.owner) throw new AppError('conflict', `Someone already runs ${team.name}`);

    await tx
      .update(franchises)
      .set({ ownerUserId: null })
      .where(and(eq(franchises.auctionId, auction.id), eq(franchises.ownerUserId, userId)));
    await tx
      .update(franchises)
      .set({ ownerUserId: userId })
      .where(eq(franchises.id, team.id))
      .catch((error: unknown) => {
        if (isUnique(error)) throw new AppError('conflict', 'You already run a team here');
        throw error;
      });
    await this.audit.record(tx, {
      action: 'franchise.claimed',
      actorUserId: userId,
      organizationId: auction.organizationId,
      targetType: 'franchise',
      targetId: team.id,
      metadata: { auctionId: auction.id },
      ip: client.ip,
    });
  }

  private async findRoom(tx: Transaction, code: string): Promise<AuctionRow> {
    const [auction] = await tx.select().from(auctions).where(eq(auctions.joinCode, code));
    if (!auction) throw roomNotFound();
    return auction;
  }

  private async lock(tx: Transaction, orgId: string, auctionId: string): Promise<AuctionRow> {
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, orgId)))
      .for('update');
    if (!auction) throw new AppError('not_found', 'Auction not found');
    return auction;
  }

  private async describe(tx: Transaction, auction: AuctionRow): Promise<RoomPreview> {
    const [organization] = await tx
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, auction.organizationId));
    const teams = await tx
      .select({ franchise: franchises, owner: users.displayName })
      .from(franchises)
      .leftJoin(users, eq(users.id, franchises.ownerUserId))
      .where(eq(franchises.auctionId, auction.id))
      .orderBy(...teamOrder);
    return {
      orgId: auction.organizationId,
      auctionId: auction.id,
      name: auction.name,
      organizationName: organization?.name ?? '',
      sport: auction.sport,
      status: auction.status,
      competitionLogoUrl: auction.presetId
        ? (this.presets.get(auction.presetId)?.logoUrl ?? null)
        : null,
      open: picking(auction.status),
      teams: teams.map(({ franchise, owner }) => ({
        id: franchise.id,
        name: franchise.name,
        code: franchise.code,
        primaryColor: franchise.primaryColor,
        secondaryColor: franchise.secondaryColor,
        logoUrl: franchise.logoUrl,
        owner: franchise.ownerUserId ? (owner ?? 'Taken') : null,
      })),
    };
  }
}
