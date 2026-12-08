import { Injectable } from '@nestjs/common';
import {
  can,
  formationSlots,
  formationSport,
  type LineupsView,
  playingSide,
  sideNames,
  sideSizes,
  type TeamSheet,
  type TeamSheetView,
  type teamSheetRequestSchema,
  squadPlayers,
} from '@thedugout/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { AppError, notFound } from '../common/app-error.js';
import { DatabaseService } from '../database/database.service.js';
import { auctions, franchises, players, teamSheets } from '../database/schema.js';
import { type Actor, toPlayerSummary } from './auctions.service.js';
import { teamOrder } from './team-order.js';

const empty = (franchiseId: string): TeamSheet => ({
  franchiseId,
  battingOrder: [],
  formation: null,
  slots: {},
  headCoachId: null,
  captainId: null,
  viceCaptainId: null,
  confirmedAt: null,
  updatedAt: null,
});

// What each team does with the players it bought. Anyone in the league can read a team sheet;
// only the team's owner, or those running the auction, can change it, and only with players the
// team actually owns.
@Injectable()
export class TeamSheetsService {
  constructor(private readonly database: DatabaseService) {}

  async get(actor: Actor, auctionId: string, franchiseId: string): Promise<TeamSheetView> {
    return this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, async (tx) => {
      const team = await this.team(tx, actor.orgId, auctionId, franchiseId);
      return this.read(tx, actor, franchiseId, team.ownerUserId);
    });
  }

  // Every team that bought anyone, with its sheet, so the sides can be shown next to each other
  async lineups(actor: Actor, auctionId: string): Promise<LineupsView> {
    return this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, async (tx) => {
      const teams = await tx
        .select({ id: franchises.id, ownerUserId: franchises.ownerUserId })
        .from(franchises)
        .innerJoin(auctions, eq(auctions.id, franchises.auctionId))
        .where(and(eq(franchises.auctionId, auctionId), eq(auctions.organizationId, actor.orgId)))
        .orderBy(...teamOrder);
      const views: TeamSheetView[] = [];
      for (const team of teams) {
        const view = await this.read(tx, actor, team.id, team.ownerUserId);
        if (view.squad.length > 0) views.push(view);
      }
      return { teams: views };
    });
  }

  private async read(
    tx: Parameters<Parameters<DatabaseService['withTenant']>[1]>[0],
    actor: Actor,
    franchiseId: string,
    ownerUserId: string | null,
  ): Promise<TeamSheetView> {
    const squad = await tx
      .select()
      .from(players)
      .where(and(eq(players.franchiseId, franchiseId), eq(players.status, 'sold')))
      .orderBy(asc(players.lot));
    const [saved] = await tx
      .select()
      .from(teamSheets)
      .where(eq(teamSheets.franchiseId, franchiseId));
    // Sheets saved before captains existed read as having none
    const sheet: TeamSheet = saved
      ? {
          ...empty(franchiseId),
          ...(saved.sheet as unknown as Partial<TeamSheet>),
          updatedAt: saved.updatedAt.toISOString(),
        }
      : empty(franchiseId);
    // Players sold since the sheet was saved join at the end; players since undone drop out
    const owned = new Set(squad.map((row) => row.id));
    sheet.battingOrder = [
      ...sheet.battingOrder.filter((id) => owned.has(id)),
      ...squad.map((row) => row.id).filter((id) => !sheet.battingOrder.includes(id)),
    ];
    // A captain whose sale was undone no longer leads the side
    if (sheet.captainId && !owned.has(sheet.captainId)) sheet.captainId = null;
    if (sheet.viceCaptainId && !owned.has(sheet.viceCaptainId)) sheet.viceCaptainId = null;
    // A sale taken back after the sheet was saved leaves its player in a position, or as the
    // manager; the team no longer has them, so the place is shown empty
    if (sheet.headCoachId && !owned.has(sheet.headCoachId)) sheet.headCoachId = null;
    sheet.slots = Object.fromEntries(
      Object.entries(sheet.slots).map(([slot, id]) => [slot, id && owned.has(id) ? id : null]),
    );
    return {
      sheet,
      squad: squad.map(toPlayerSummary),
      canEdit: this.canEdit(actor, ownerUserId),
    };
  }

  async save(
    actor: Actor,
    auctionId: string,
    franchiseId: string,
    input: z.output<typeof teamSheetRequestSchema>,
  ): Promise<TeamSheetView> {
    await this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, async (tx) => {
      const team = await this.team(tx, actor.orgId, auctionId, franchiseId);
      if (!this.canEdit(actor, team.ownerUserId)) {
        throw new AppError('forbidden', "Only this team's owner or the organisers can change it");
      }
      const squad = await tx
        .select({ id: players.id, role: players.role })
        .from(players)
        .where(and(eq(players.franchiseId, franchiseId), eq(players.status, 'sold')));
      const roleOf = new Map(squad.map((row) => [row.id, row.role]));
      const notOurs = (id: string) => !roleOf.has(id);

      if (
        input.battingOrder.some(notOurs) ||
        new Set(input.battingOrder).size !== input.battingOrder.length
      ) {
        throw new AppError(
          'validation_failed',
          'The batting order must list each squad player once',
        );
      }
      const placed = Object.values(input.slots).filter((id): id is string => Boolean(id));
      if (placed.some(notOurs) || new Set(placed).size !== placed.length) {
        throw new AppError(
          'validation_failed',
          'Each position needs a different player from the squad',
        );
      }
      if (placed.some((id) => roleOf.get(id) === 'coach')) {
        throw new AppError('validation_failed', 'A manager cannot play in the side');
      }
      for (const [label, id] of [
        ['captain', input.captainId],
        ['vice-captain', input.viceCaptainId],
      ] as const) {
        if (id && (notOurs(id) || roleOf.get(id) === 'coach')) {
          throw new AppError('validation_failed', `The ${label} must be a player in this squad`);
        }
      }
      if (input.captainId && input.captainId === input.viceCaptainId) {
        throw new AppError('validation_failed', 'The captain and vice-captain must be different');
      }
      if (input.headCoachId && roleOf.get(input.headCoachId) !== 'coach') {
        throw new AppError('validation_failed', 'The manager must be one this team bought');
      }
      const [auction] = await tx
        .select({ sport: auctions.sport })
        .from(auctions)
        .where(eq(auctions.id, auctionId));
      if (input.formation && formationSport(input.formation) !== auction?.sport) {
        throw new AppError('validation_failed', `That formation is not for ${auction?.sport}`);
      }
      if (input.formation === null && placed.length > 0) {
        throw new AppError('validation_failed', 'Choose a formation first');
      }
      // Only someone in the playing side can lead it on the field
      const sport = auction?.sport ?? 'cricket';
      const side = playingSide(sport, input, squadPlayers(squad).length);
      for (const [label, id] of [
        ['captain', input.captainId],
        ['vice-captain', input.viceCaptainId],
      ] as const) {
        if (id && side && !side.has(id)) {
          throw new AppError(
            'validation_failed',
            `The ${label} must be in the ${sideNames[sport]}`,
          );
        }
      }

      if (input.confirm) {
        if (squad.length === 0) {
          throw new AppError('validation_failed', 'This team has nobody to pick from');
        }
        // A full side needs its shape filled; a squad smaller than a side just plays everyone
        const fieldable = squad.filter((row) => row.role !== 'coach').length;
        const lined = sport !== 'cricket' && sport !== 'wrestling' && fieldable >= sideSizes[sport];
        if (lined && input.formation === null) {
          throw new AppError('validation_failed', 'Choose a formation before confirming');
        }
        if (
          lined &&
          input.formation &&
          Object.values(input.slots).filter(Boolean).length < formationSlots(input.formation).length
        ) {
          throw new AppError('validation_failed', 'Fill every position before confirming');
        }
        if (!input.captainId) {
          throw new AppError('validation_failed', 'Appoint a captain before confirming');
        }
      }

      const sheet = {
        franchiseId,
        battingOrder: input.battingOrder,
        formation: input.formation,
        slots: input.slots,
        headCoachId: input.headCoachId,
        captainId: input.captainId,
        viceCaptainId: input.viceCaptainId,
        // Any change after confirming opens the side up again until it is confirmed afresh
        confirmedAt: input.confirm ? new Date().toISOString() : null,
      };
      await tx
        .insert(teamSheets)
        .values({
          franchiseId,
          auctionId,
          organizationId: actor.orgId,
          sheet,
          updatedBy: actor.userId,
        })
        .onConflictDoUpdate({
          target: teamSheets.franchiseId,
          set: { sheet, updatedBy: actor.userId, updatedAt: new Date() },
        });
    });
    return this.get(actor, auctionId, franchiseId);
  }

  private canEdit(actor: Actor, ownerUserId: string | null): boolean {
    return can(actor.role, 'auctions:manage') || ownerUserId === actor.userId;
  }

  private async team(
    tx: Parameters<Parameters<DatabaseService['withTenant']>[1]>[0],
    orgId: string,
    auctionId: string,
    franchiseId: string,
  ) {
    const [row] = await tx
      .select({ id: franchises.id, ownerUserId: franchises.ownerUserId })
      .from(franchises)
      .innerJoin(auctions, eq(auctions.id, franchises.auctionId))
      .where(
        and(
          eq(franchises.id, franchiseId),
          eq(franchises.auctionId, auctionId),
          eq(auctions.organizationId, orgId),
        ),
      );
    if (!row) throw notFound('Team');
    return row;
  }
}
