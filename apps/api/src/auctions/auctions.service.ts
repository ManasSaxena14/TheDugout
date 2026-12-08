import { Injectable } from '@nestjs/common';
import {
  can,
  coachesFor,
  planFor,
  playerRoleLabels,
  rolesBySport,
  type Sport,
  sportLabels,
  sportOfRole,
  type AuctionDetail,
  type AuctionPreset,
  type AuctionRules,
  type AuctionSummary,
  defaultAuctionRules,
  type FranchiseSummary,
  type ImportResult,
  type PlayerPage,
  type PlayerRole,
  playerRoles,
  type PlayerStats,
  type PlayerStatus,
  playerStatuses,
  type PlayerSummary,
  type PresetMode,
  formatMoney,
} from '@thedugout/shared';
import { and, asc, count, eq, gt, ilike, inArray, lt, ne, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  createAuctionRequestSchema,
  franchiseInputSchema,
  playerInputSchema,
  playerListQuerySchema,
  updateFranchiseRequestSchema,
  updatePlayerRequestSchema,
} from '@thedugout/shared';
import { AuditService } from '../audit/audit.service.js';
import { AppError, notFound } from '../common/app-error.js';
import type { ClientInfo } from '../common/decorators.js';
import type { MembershipContext } from '../common/request-context.js';
import { DatabaseService, type Transaction } from '../database/database.service.js';
import {
  auctions,
  franchises,
  memberships,
  players,
  tournaments,
  users,
} from '../database/schema.js';
import { AuctionCache } from './auction-cache.js';
import { movePurse, purseBalances } from './ledger.js';
import { type PlayerRow, parsePlayers } from './player-csv.js';
import { PresetsService } from './presets.service.js';
import { arrangeLots } from './arrange-lots.js';
import { teamOrder } from './team-order.js';

export interface Actor extends MembershipContext {
  userId: string;
}

type AuctionRow = typeof auctions.$inferSelect;

const UNIQUE_VIOLATION = '23505';
const uniqueConstraint = (error: unknown): string | null => {
  const cause = (error as { cause?: { code?: string; constraint?: string } }).cause ?? error;
  const pg = cause as { code?: string; constraint?: string };
  return pg.code === UNIQUE_VIOLATION ? (pg.constraint ?? 'unique') : null;
};

// A player's position must belong to the auction's sport
const roleMismatch = (role: PlayerRole, sport: Sport): string | null =>
  sportOfRole(role) === sport
    ? null
    : `Use a ${sportLabels[sport].toLowerCase()} position: ${rolesBySport[sport]
        .map((item) => playerRoleLabels[item].toLowerCase())
        .join(', ')}`;

const rulesOf = (row: AuctionRow): AuctionRules => ({
  purse: row.purse,
  squadMin: row.squadMin,
  squadMax: row.squadMax,
  overseasMax: row.overseasMax,
  homeCountry: row.homeCountry,
  increments: row.increments,
  format: row.format,
  currency: row.currency,
  bidSeconds: row.bidSeconds,
  openSeconds: row.openSeconds,
  breakSeconds: row.breakSeconds,
  unsoldReturn: row.unsoldReturn,
  hideUpcoming: row.hideUpcoming,
});

const rulesColumns = (rules: AuctionRules) => ({
  purse: rules.purse,
  squadMin: rules.squadMin,
  squadMax: rules.squadMax,
  overseasMax: rules.overseasMax,
  homeCountry: rules.homeCountry,
  increments: rules.increments,
  format: rules.format ?? 'open',
  currency: rules.currency ?? 'INR',
  bidSeconds: rules.bidSeconds ?? null,
  openSeconds: rules.openSeconds ?? null,
  breakSeconds: rules.breakSeconds ?? null,
  unsoldReturn: rules.unsoldReturn ?? true,
  hideUpcoming: rules.hideUpcoming ?? false,
});

// Keyset cursor over the lot number: stable while players are added, unlike OFFSET
const encodeCursor = (lot: number) => Buffer.from(`lot:${lot}`).toString('base64url');
function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const match = /^lot:(\d{1,9})$/.exec(Buffer.from(cursor, 'base64url').toString());
  if (!match?.[1]) throw new AppError('validation_failed', 'Invalid cursor');
  return Number(match[1]);
}

// The rules a new room starts with: the league's own, then its chosen mode, then the choices
// made in the control room
export function roomRules(
  base: AuctionRules,
  mode: PresetMode | undefined,
  settings: z.output<typeof createAuctionRequestSchema>['settings'],
): AuctionRules {
  const rules: AuctionRules = mode
    ? {
        ...base,
        purse: mode.purse,
        squadMin: mode.squadMin,
        squadMax: mode.squadMax,
        overseasMax: Math.min(mode.overseasMax, mode.squadMax),
      }
    : { ...base };
  if (!settings) return rules;
  return {
    ...rules,
    bidSeconds: settings.bidSeconds ?? rules.bidSeconds,
    unsoldReturn: settings.unsoldReturn ?? rules.unsoldReturn,
    hideUpcoming: settings.hideUpcoming ?? rules.hideUpcoming,
    overseasMax:
      settings.overseasMax === undefined
        ? rules.overseasMax
        : settings.overseasMax === null
          ? rules.squadMax
          : Math.min(settings.overseasMax, rules.squadMax),
  };
}

// The share of a random pool kept for stars: in a pool of 135, about 54 of the best players
const STAR_SHARE = 0.4;

// A random pool that keeps the league's mix of roles, so every team can still build a whole side.
// Each role gets its share of the places. Two fifths of each share are drawn from the best-rated
// in that role, twice as many candidates as places so the stars differ from room to room, and the
// rest are drawn from everyone else. The chosen players keep their order from the list.
export function samplePool<
  T extends { input: { name?: string; role: string; rating?: number | null } },
>(
  rows: readonly T[],
  size: number | null,
  random: () => number = Math.random,
  keep: readonly string[] = [],
): T[] {
  if (size === null || size >= rows.length) return [...rows];
  const byRole = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const list = byRole.get(row.input.role) ?? [];
    list.push(index);
    byRole.set(row.input.role, list);
  });
  const shares = [...byRole.entries()].map(([role, list]) => {
    const exact = (list.length / rows.length) * size;
    return { role, list, take: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = size - shares.reduce((sum, share) => sum + share.take, 0);
  for (const share of [...shares].sort((a, b) => b.rest - a.rest)) {
    if (left === 0) break;
    if (share.take < share.list.length) {
      share.take += 1;
      left -= 1;
    }
  }
  const shuffle = (list: number[]) => {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [list[i], list[j]] = [list[j] as number, list[i] as number];
    }
    return list;
  };
  const ratingOf = (index: number) => rows[index]?.input.rating ?? 0;
  // Players the league always includes take their role's places first
  const kept = new Set(keep.map((name) => name.toLowerCase()));
  const mustHave = (index: number) => kept.has((rows[index]?.input.name ?? '').toLowerCase());
  const chosen: number[] = [];
  for (const share of shares) {
    const must = share.list.filter(mustHave).slice(0, share.take);
    const mustSet = new Set(must);
    const open = share.list.filter((index) => !mustSet.has(index));
    share.list = open;
    share.take -= must.length;
    chosen.push(...must);
    const best = [...share.list].sort((a, b) => ratingOf(b) - ratingOf(a) || a - b);
    const stars = Math.round(share.take * STAR_SHARE);
    const tier = best.slice(0, Math.min(best.length, stars * 2));
    const picked = shuffle(tier).slice(0, stars);
    const taken = new Set(picked);
    const others = shuffle(share.list.filter((index) => !taken.has(index)));
    chosen.push(...picked, ...others.slice(0, share.take - picked.length));
  }
  return chosen.sort((a, b) => a - b).map((index) => rows[index] as T);
}

// A preset's pool for a new room. In football the managers are drawn on their own, so every
// size of room has the same number of them, and the players fill the rest of the pool.
export function drawPool<
  T extends { input: { name?: string; role: string; rating?: number | null } },
>(
  sport: Sport,
  rows: readonly T[],
  size: number | null,
  teams: number,
  keep: readonly string[] = [],
  random: () => number = Math.random,
): T[] {
  const coaches = rows.filter((row) => row.input.role === 'coach');
  if (sport !== 'football' || coaches.length === 0) return samplePool(rows, size, random, keep);
  const outfield = rows.filter((row) => row.input.role !== 'coach');
  const bench = samplePool(coaches, coachesFor(teams), random, keep);
  const squad = samplePool(outfield, size === null ? null : size - bench.length, random, keep);
  const chosen = new Set<T>([...squad, ...bench]);
  return rows.filter((row) => chosen.has(row));
}

@Injectable()
export class AuctionsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly cache: AuctionCache,
    private readonly presets: PresetsService,
  ) {}

  listPresets(): AuctionPreset[] {
    return this.presets.list();
  }

  async list(actor: Actor): Promise<AuctionSummary[]> {
    return this.tenant(actor, async (tx) => {
      const rows = await tx
        .select({
          auction: auctions,
          franchiseCount: sql<number>`(SELECT count(*)::int FROM franchises f WHERE f.auction_id = "auctions"."id")`,
          playerCount: sql<number>`(SELECT count(*)::int FROM players p WHERE p.auction_id = "auctions"."id")`,
        })
        .from(auctions)
        .where(eq(auctions.organizationId, actor.orgId))
        .orderBy(sql`${auctions.createdAt} DESC`);
      return rows.map(({ auction, franchiseCount, playerCount }) =>
        this.toSummary(auction, franchiseCount, playerCount),
      );
    });
  }

  async create(
    actor: Actor,
    input: z.output<typeof createAuctionRequestSchema>,
    client: ClientInfo,
  ): Promise<AuctionDetail> {
    const preset = input.presetId ? this.presets.get(input.presetId) : undefined;
    const sport = preset?.sport ?? input.sport ?? 'cricket';
    if (input.presetId && !preset) throw notFound('Preset');
    const mode = preset && input.mode ? this.presets.mode(preset.id, input.mode) : undefined;
    if (preset && input.franchiseCode) {
      if (!preset.franchises.some((team) => team.code === input.franchiseCode)) {
        throw new AppError('validation_failed', 'Check the highlighted fields', {
          franchiseCode: 'This league has no such team',
        });
      }
    }
    // A room from scratch may bring its own rules; a ready-made league always uses its own
    const base = preset?.rules ?? (input.rules ? { ...input.rules } : defaultAuctionRules);
    const rules = roomRules(base, mode, input.settings);
    const tournamentOnly = input.kind === 'tournament';
    const pool =
      preset && !tournamentOnly
        ? drawPool(
            sport,
            preset.players,
            mode?.poolSize ?? null,
            preset.franchises.length,
            preset.keep,
          )
        : [];

    const auctionId = await this.tenant(actor, async (tx) => {
      const [auction] = await tx
        .insert(auctions)
        .values({
          organizationId: actor.orgId,
          name: input.name,
          presetId: preset?.id ?? null,
          createdBy: actor.userId,
          sport,
          mode: mode?.mode ?? null,
          kind: input.kind,
          // With no auction to run, the teams are final from the start
          ...(tournamentOnly ? { status: 'completed' as const } : {}),
          ...rulesColumns(rules),
        })
        .returning()
        .catch((error: unknown) => {
          if (uniqueConstraint(error)) {
            throw new AppError('conflict', 'An auction with this name already exists', {
              name: 'Choose another name',
            });
          }
          throw error;
        });
      if (!auction) throw new Error('Insert returned no row');

      if (preset) {
        for (const franchise of preset.franchises) {
          const id = await this.insertFranchise(tx, auction, franchise);
          // The creator picked this team in the control room, so they run it whatever their role
          if (franchise.code === input.franchiseCode) {
            await tx
              .update(franchises)
              .set({ ownerUserId: actor.userId })
              .where(eq(franchises.id, id));
          }
        }
        if (pool.length > 0) {
          await this.insertPlayers(tx, auction, pool, 1);
          await arrangeLots(tx, auction.id, sport);
        }
      } else {
        for (const team of input.teams ?? []) {
          await this.insertFranchise(tx, auction, { ...team, logoUrl: team.logoUrl ?? null });
        }
      }
      if (input.tournament) {
        await tx.insert(tournaments).values({
          organizationId: actor.orgId,
          auctionId: auction.id,
          format: input.tournament.format,
          plan: planFor(sport, input.tournament),
        });
      }
      await this.audit.record(tx, {
        action: 'auction.created',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'auction',
        targetId: auction.id,
        metadata: {
          name: input.name,
          preset: preset?.id ?? null,
          mode: mode?.mode ?? null,
          kind: input.kind,
        },
        ip: client.ip,
      });
      return auction.id;
    });
    return this.get(actor, auctionId);
  }

  get(actor: Actor, auctionId: string): Promise<AuctionDetail> {
    return this.cache.getOrLoad(actor.orgId, auctionId, () =>
      this.tenant(actor, (tx) => this.loadDetail(tx, actor.orgId, auctionId)),
    );
  }

  async update(
    actor: Actor,
    auctionId: string,
    input: { expectedVersion: number; name?: string | undefined; rules?: AuctionRules | undefined },
    client: ClientInfo,
  ): Promise<AuctionDetail> {
    await this.write(actor, auctionId, async (tx, auction) => {
      this.requireVersion(auction, input.expectedVersion);
      if (input.rules) this.requireStatus(auction, ['draft'], 'Rules can only change in draft');
      if (input.rules) await this.checkPoolFits(tx, auction.id, input.rules);

      await tx
        .update(auctions)
        .set({
          ...(input.name ? { name: input.name } : {}),
          ...(input.rules ? rulesColumns(input.rules) : {}),
          version: auction.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(auctions.id, auction.id))
        .catch((error: unknown) => {
          if (uniqueConstraint(error)) {
            throw new AppError('conflict', 'An auction with this name already exists', {
              name: 'Choose another name',
            });
          }
          throw error;
        });

      // A new purse is applied to every franchise as a balanced adjustment, never a rewrite
      const difference = input.rules ? input.rules.purse - auction.purse : 0;
      if (difference !== 0) {
        const teams = await tx
          .select({ id: franchises.id })
          .from(franchises)
          .where(eq(franchises.auctionId, auction.id));
        for (const team of teams) {
          await movePurse(tx, {
            organizationId: actor.orgId,
            auctionId: auction.id,
            franchiseId: team.id,
            kind: 'adjustment',
            amount: difference,
          });
        }
      }
      await this.audit.record(tx, {
        action: 'auction.updated',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'auction',
        targetId: auction.id,
        metadata: { name: input.name ?? null, rulesChanged: Boolean(input.rules) },
        ip: client.ip,
      });
    });
    return this.get(actor, auctionId);
  }

  async setStatus(
    actor: Actor,
    auctionId: string,
    input: { status: 'draft' | 'ready'; expectedVersion: number },
    client: ClientInfo,
  ): Promise<AuctionDetail> {
    await this.write(actor, auctionId, async (tx, auction) => {
      this.requireVersion(auction, input.expectedVersion);
      if (input.status === 'ready') {
        this.requireStatus(auction, ['draft'], 'Only a draft auction can be marked ready');
        await this.checkReady(tx, auction);
      } else {
        this.requireStatus(auction, ['ready'], 'Only a ready auction can go back to draft');
      }
      await tx
        .update(auctions)
        .set({ status: input.status, version: auction.version + 1, updatedAt: new Date() })
        .where(eq(auctions.id, auction.id));
      await this.audit.record(tx, {
        action: input.status === 'ready' ? 'auction.ready' : 'auction.reopened',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'auction',
        targetId: auction.id,
        ip: client.ip,
      });
    });
    return this.get(actor, auctionId);
  }

  async remove(actor: Actor, auctionId: string, client: ClientInfo): Promise<void> {
    await this.write(actor, auctionId, async (tx, auction) => {
      this.requireStatus(auction, ['draft', 'ready'], 'A started auction cannot be deleted');
      await tx.delete(auctions).where(eq(auctions.id, auction.id));
      await this.audit.record(tx, {
        action: 'auction.deleted',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'auction',
        targetId: auction.id,
        metadata: { name: auction.name },
        ip: client.ip,
      });
    });
  }

  async addFranchise(
    actor: Actor,
    auctionId: string,
    input: z.output<typeof franchiseInputSchema>,
    client: ClientInfo,
  ): Promise<AuctionDetail> {
    await this.write(actor, auctionId, async (tx, auction) => {
      this.requireStatus(auction, ['draft'], 'Teams can only be added in draft');
      const id = await this.insertFranchise(tx, auction, {
        ...input,
        logoUrl: input.logoUrl ?? null,
      });
      await this.audit.record(tx, {
        action: 'franchise.created',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'franchise',
        targetId: id,
        metadata: { auctionId, name: input.name },
        ip: client.ip,
      });
    });
    return this.get(actor, auctionId);
  }

  async updateFranchise(
    actor: Actor,
    auctionId: string,
    franchiseId: string,
    input: z.output<typeof updateFranchiseRequestSchema>,
    client: ClientInfo,
  ): Promise<AuctionDetail> {
    await this.write(actor, auctionId, async (tx, auction) => {
      const { ownerUserId, ...details } = input;
      const changesDetails = Object.values(details).some((value) => value !== undefined);
      if (changesDetails) this.requireStatus(auction, ['draft'], 'Teams can only change in draft');
      if (ownerUserId !== undefined) {
        this.requireStatus(auction, ['draft', 'ready'], 'Owners are fixed once bidding starts');
        if (ownerUserId) await this.requireTeamOwner(tx, actor.orgId, ownerUserId);
      }

      const [updated] = await tx
        .update(franchises)
        .set({ ...details, ...(ownerUserId !== undefined ? { ownerUserId } : {}) })
        .where(and(eq(franchises.id, franchiseId), eq(franchises.auctionId, auction.id)))
        .returning({ id: franchises.id })
        .catch((error: unknown) => this.franchiseConflict(error));
      if (!updated) throw notFound('Team');
      await this.audit.record(tx, {
        action: 'franchise.updated',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'franchise',
        targetId: franchiseId,
        metadata: { auctionId, ownerUserId: ownerUserId ?? undefined },
        ip: client.ip,
      });
    });
    return this.get(actor, auctionId);
  }

  async removeFranchise(
    actor: Actor,
    auctionId: string,
    franchiseId: string,
    client: ClientInfo,
  ): Promise<AuctionDetail> {
    await this.write(actor, auctionId, async (tx, auction) => {
      this.requireStatus(auction, ['draft'], 'Teams can only be removed in draft');
      // The ledger legs go with the franchise; both legs of each transaction carry its id
      const [removed] = await tx
        .delete(franchises)
        .where(and(eq(franchises.id, franchiseId), eq(franchises.auctionId, auction.id)))
        .returning({ name: franchises.name });
      if (!removed) throw notFound('Team');
      await this.audit.record(tx, {
        action: 'franchise.deleted',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'franchise',
        targetId: franchiseId,
        metadata: { auctionId, name: removed.name },
        ip: client.ip,
      });
    });
    return this.get(actor, auctionId);
  }

  async listPlayers(
    actor: Actor,
    auctionId: string,
    query: z.output<typeof playerListQuerySchema>,
  ): Promise<PlayerPage> {
    const after = decodeCursor(query.cursor);
    return this.tenant(actor, async (tx) => {
      const auction = await this.requireAuction(tx, auctionId);
      const filters: SQL[] = [eq(players.auctionId, auctionId), gt(players.lot, after)];
      // A room that hides who is coming shows bidders only the players already called
      if (auction.hideUpcoming && auction.status !== 'draft' && !can(actor.role, 'auctions:run')) {
        filters.push(ne(players.status, 'available'));
      }
      if (query.role) filters.push(eq(players.role, query.role));
      if (query.status) filters.push(eq(players.status, query.status));
      if (query.q) filters.push(ilike(players.name, `%${query.q.replace(/[%_\\]/g, '\\$&')}%`));

      const rows = await tx
        .select()
        .from(players)
        .where(and(...filters))
        .orderBy(asc(players.lot))
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return {
        players: page.map((row) => this.toPlayer(row)),
        nextCursor: rows.length > query.limit && last ? encodeCursor(last.lot) : null,
      };
    });
  }

  async addPlayer(
    actor: Actor,
    auctionId: string,
    input: z.output<typeof playerInputSchema>,
    client: ClientInfo,
  ): Promise<PlayerSummary> {
    const player = await this.write(actor, auctionId, async (tx, auction) => {
      this.requireStatus(auction, ['draft'], 'Players can only be added in draft');
      this.requireBaseWithinPurse(input.basePrice, auction.purse);
      const wrongSport = roleMismatch(input.role, auction.sport);
      if (wrongSport) throw new AppError('validation_failed', wrongSport, { role: wrongSport });
      const lot = (await this.maxLot(tx, auction.id)) + 1;
      const overseas =
        input.overseas ?? input.country.toLowerCase() !== auction.homeCountry.toLowerCase();
      const [row] = await tx
        .insert(players)
        .values({
          auctionId: auction.id,
          organizationId: auction.organizationId,
          externalRef: `manual-${lot}-${Date.now().toString(36)}`,
          lot,
          name: input.name,
          role: input.role,
          country: input.country,
          overseas,
          capped: input.capped,
          basePrice: input.basePrice,
          setName: input.setName ?? null,
          imageUrl: input.imageUrl ?? null,
          rating: input.rating ?? (await this.estimateRating(tx, auction.id, input)),
          style: input.style ?? null,
        })
        .returning();
      if (!row) throw new Error('Insert returned no row');
      await this.audit.record(tx, {
        action: 'player.created',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'player',
        targetId: row.id,
        metadata: { auctionId, name: input.name },
        ip: client.ip,
      });
      return row;
    });
    return this.toPlayer(player);
  }

  async updatePlayer(
    actor: Actor,
    auctionId: string,
    playerId: string,
    input: z.output<typeof updatePlayerRequestSchema>,
    client: ClientInfo,
  ): Promise<PlayerSummary> {
    const player = await this.write(actor, auctionId, async (tx, auction) => {
      this.requireStatus(auction, ['draft'], 'Players can only change in draft');
      if (input.basePrice) this.requireBaseWithinPurse(input.basePrice, auction.purse);
      const [row] = await tx
        .update(players)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(players.id, playerId), eq(players.auctionId, auction.id)))
        .returning();
      if (!row) throw notFound('Player');
      await this.audit.record(tx, {
        action: 'player.updated',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'player',
        targetId: playerId,
        metadata: { auctionId },
        ip: client.ip,
      });
      return row;
    });
    return this.toPlayer(player);
  }

  async removePlayer(
    actor: Actor,
    auctionId: string,
    playerId: string,
    client: ClientInfo,
  ): Promise<void> {
    await this.write(actor, auctionId, async (tx, auction) => {
      this.requireStatus(auction, ['draft'], 'Players can only be removed in draft');
      const [removed] = await tx
        .delete(players)
        .where(and(eq(players.id, playerId), eq(players.auctionId, auction.id)))
        .returning({ name: players.name });
      if (!removed) throw notFound('Player');
      await this.audit.record(tx, {
        action: 'player.deleted',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'player',
        targetId: playerId,
        metadata: { auctionId, name: removed.name },
        ip: client.ip,
      });
    });
  }

  // Upserts by the file's player key: new players get the next lots, changed ones are updated,
  // identical ones are left alone. Importing the same file twice reports everything unchanged.
  async importPlayers(
    actor: Actor,
    auctionId: string,
    csv: string,
    client: ClientInfo,
  ): Promise<ImportResult> {
    return this.write(actor, auctionId, async (tx, auction) => {
      this.requireStatus(auction, ['draft'], 'Players can only be imported in draft');
      const parsed = parsePlayers(csv, auction.homeCountry, undefined, auction.sport);
      const errors = [...parsed.errors];
      const rows = parsed.rows.filter((row) => {
        const wrongSport = roleMismatch(row.input.role, auction.sport);
        if (wrongSport) {
          errors.push({ row: row.row, message: wrongSport });
          return false;
        }
        if (row.input.basePrice <= auction.purse) return true;
        errors.push({ row: row.row, message: 'Base price is above the purse' });
        return false;
      });

      const existing = rows.length
        ? await tx
            .select()
            .from(players)
            .where(
              and(
                eq(players.auctionId, auction.id),
                inArray(
                  players.externalRef,
                  rows.map((row) => row.ref),
                ),
              ),
            )
        : [];
      const byRef = new Map(existing.map((row) => [row.externalRef, row]));

      const fresh = rows.filter((row) => !byRef.has(row.ref));
      await this.insertPlayers(tx, auction, fresh, (await this.maxLot(tx, auction.id)) + 1);

      let updated = 0;
      let locked = 0;
      for (const row of rows) {
        const current = byRef.get(row.ref);
        if (!current) continue;
        if (current.status !== 'available') {
          errors.push({ row: row.row, message: 'Already sold or unsold; left as it is' });
          locked++;
          continue;
        }
        const next = this.playerColumns(row);
        const changed = (Object.keys(next) as (keyof typeof next)[]).some(
          (key) => next[key] !== current[key],
        );
        if (!changed) continue;
        await tx
          .update(players)
          .set({ ...next, updatedAt: new Date() })
          .where(eq(players.id, current.id));
        updated++;
      }

      const result: ImportResult = {
        created: fresh.length,
        updated,
        unchanged: rows.length - fresh.length - updated - locked,
        errors: errors.sort((a, b) => a.row - b.row),
      };
      await this.audit.record(tx, {
        action: 'players.imported',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'auction',
        targetId: auction.id,
        metadata: { created: result.created, updated, errors: result.errors.length },
        ip: client.ip,
      });
      return result;
    });
  }

  // --- internals -------------------------------------------------------------------------------

  private tenant<T>(actor: Actor, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, fn);
  }

  // Every structural write locks the auction row first, so concurrent edits to the same auction
  // (two imports, an import and a purse change) run one after another instead of interleaving.
  private async write<T>(
    actor: Actor,
    auctionId: string,
    fn: (tx: Transaction, auction: AuctionRow) => Promise<T>,
  ): Promise<T> {
    const result = await this.tenant(actor, async (tx) => {
      const [auction] = await tx
        .select()
        .from(auctions)
        .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, actor.orgId)))
        .for('update');
      if (!auction) throw notFound('Auction');
      return fn(tx, auction);
    });
    await this.cache.invalidate(actor.orgId, auctionId);
    return result;
  }

  private async requireAuction(tx: Transaction, auctionId: string) {
    const [row] = await tx
      .select({ id: auctions.id, status: auctions.status, hideUpcoming: auctions.hideUpcoming })
      .from(auctions)
      .where(eq(auctions.id, auctionId));
    if (!row) throw notFound('Auction');
    return row;
  }

  private requireVersion(auction: AuctionRow, expected: number): void {
    if (auction.version !== expected) {
      throw new AppError(
        'conflict',
        'Someone else changed this auction. Reload to see their changes, then try again.',
      );
    }
  }

  private requireStatus(auction: AuctionRow, allowed: AuctionRow['status'][], message: string) {
    if (!allowed.includes(auction.status)) throw new AppError('conflict', message);
  }

  private requireBaseWithinPurse(basePrice: number, purse: number): void {
    if (basePrice > purse) {
      throw new AppError('validation_failed', 'Check the highlighted fields', {
        basePrice: 'Base price is above the purse',
      });
    }
  }

  private async requireTeamOwner(tx: Transaction, orgId: string, userId: string): Promise<void> {
    const [member] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId)));
    if (member?.role !== 'team_owner') {
      throw new AppError('validation_failed', 'Check the highlighted fields', {
        ownerUserId: 'Choose a member with the team owner role',
      });
    }
  }

  // Rules cannot be tightened below what the existing pool already holds
  private async checkPoolFits(tx: Transaction, auctionId: string, rules: AuctionRules) {
    const [row] = await tx
      .select({ highest: sql<string | null>`max(${players.basePrice})` })
      .from(players)
      .where(eq(players.auctionId, auctionId));
    if (row?.highest && Number(row.highest) > rules.purse) {
      throw new AppError('validation_failed', 'Check the highlighted fields', {
        'rules.purse': 'A player in the pool has a higher base price',
      });
    }
  }

  private async checkReady(tx: Transaction, auction: AuctionRow): Promise<void> {
    const [teams] = await tx
      .select({ total: count() })
      .from(franchises)
      .where(eq(franchises.auctionId, auction.id));
    // A football manager is bought on top of the squad, so only players count here
    const [pool] = await tx
      .select({ total: count() })
      .from(players)
      .where(and(eq(players.auctionId, auction.id), ne(players.role, 'coach')));
    const teamCount = teams?.total ?? 0;
    const needed = teamCount * auction.squadMin;
    if (teamCount < 2) throw new AppError('conflict', 'Add at least two teams first');
    if ((pool?.total ?? 0) < needed) {
      throw new AppError(
        'conflict',
        `The pool needs at least ${needed} players so every team can reach its minimum squad`,
      );
    }
    // Every bid must leave enough for the rest of the minimum squad at the cheapest base price,
    // so a purse below that could never buy anyone
    const [cheapest] = await tx
      .select({ price: sql<string | null>`min(${players.basePrice})` })
      .from(players)
      .where(and(eq(players.auctionId, auction.id), ne(players.role, 'coach')));
    const floor = Number(cheapest?.price ?? 0);
    if (floor * auction.squadMin > auction.purse) {
      throw new AppError(
        'conflict',
        `A purse of ${formatMoney(auction.purse, auction.currency)} cannot buy ${auction.squadMin} players at the lowest base price of ${formatMoney(floor, auction.currency)}. Raise the purse or lower the minimum squad.`,
      );
    }
  }

  private franchiseConflict(error: unknown): never {
    const constraint = uniqueConstraint(error);
    if (constraint?.includes('owner')) {
      throw new AppError('conflict', 'That person already runs a team in this auction', {
        ownerUserId: 'Already runs another team',
      });
    }
    if (constraint?.includes('code')) {
      throw new AppError('conflict', 'Another team uses this code', { code: 'Already taken' });
    }
    if (constraint) {
      throw new AppError('conflict', 'Another team has this name', { name: 'Already taken' });
    }
    throw error;
  }

  private async insertFranchise(
    tx: Transaction,
    auction: AuctionRow,
    input: z.output<typeof franchiseInputSchema> & { logoUrl: string | null },
  ): Promise<string> {
    const [row] = await tx
      .insert(franchises)
      .values({
        auctionId: auction.id,
        organizationId: auction.organizationId,
        name: input.name,
        code: input.code,
        primaryColor: input.primaryColor,
        secondaryColor: input.secondaryColor,
        logoUrl: input.logoUrl,
        // After the teams already in, so a league keeps the order its preset lists them in
        position: sql`(SELECT coalesce(max(position), 0) + 1 FROM franchises WHERE auction_id = ${auction.id})`,
      })
      .returning({ id: franchises.id })
      .catch((error: unknown) => this.franchiseConflict(error));
    if (!row) throw new Error('Insert returned no row');
    await movePurse(tx, {
      organizationId: auction.organizationId,
      auctionId: auction.id,
      franchiseId: row.id,
      kind: 'allocation',
      amount: auction.purse,
    });
    return row.id;
  }

  // A player added by hand without a rating is rated like the rest of the sheet: by where their
  // base price ranks among the players of their role
  private async estimateRating(
    tx: Transaction,
    auctionId: string,
    input: { role: string; basePrice: number },
  ): Promise<number> {
    const same = and(eq(players.auctionId, auctionId), eq(players.role, input.role as never));
    const [{ total = 0 } = {}] = await tx.select({ total: count() }).from(players).where(same);
    if (total === 0) return 70;
    const [{ below = 0 } = {}] = await tx
      .select({ below: count() })
      .from(players)
      .where(and(same, lt(players.basePrice, input.basePrice)));
    return Math.round(40 + 55 * (below / total));
  }

  private playerColumns(row: PlayerRow) {
    return {
      name: row.input.name,
      role: row.input.role,
      country: row.input.country,
      overseas: row.input.overseas,
      capped: row.input.capped,
      basePrice: row.input.basePrice,
      setName: row.input.setName ?? null,
      imageUrl: row.input.imageUrl ?? null,
      // Only sent when the preset has them, so re-importing a plain CSV never wipes a rating
      ...(row.input.rating != null ? { rating: row.input.rating } : {}),
      ...(row.input.style ? { style: row.input.style } : {}),
      ...(row.input.stats ? { stats: row.input.stats as unknown as Record<string, unknown> } : {}),
    };
  }

  private async insertPlayers(
    tx: Transaction,
    auction: AuctionRow,
    rows: PlayerRow[],
    firstLot: number,
  ): Promise<void> {
    // Batches keep each statement well under PostgreSQL's parameter limit
    for (let start = 0; start < rows.length; start += 500) {
      await tx.insert(players).values(
        rows.slice(start, start + 500).map((row, index) => ({
          auctionId: auction.id,
          organizationId: auction.organizationId,
          externalRef: row.ref,
          lot: firstLot + start + index,
          ...this.playerColumns(row),
        })),
      );
    }
  }

  private async maxLot(tx: Transaction, auctionId: string): Promise<number> {
    const [row] = await tx
      .select({ lot: sql<number | null>`max(${players.lot})` })
      .from(players)
      .where(eq(players.auctionId, auctionId));
    return Number(row?.lot ?? 0);
  }

  private async loadDetail(
    tx: Transaction,
    orgId: string,
    auctionId: string,
  ): Promise<AuctionDetail> {
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, orgId)));
    if (!auction) throw notFound('Auction');

    const teams = await tx
      .select({ franchise: franchises, ownerName: users.displayName })
      .from(franchises)
      .leftJoin(users, eq(users.id, franchises.ownerUserId))
      .where(eq(franchises.auctionId, auction.id))
      .orderBy(...teamOrder);
    const balances = await purseBalances(
      tx,
      teams.map((team) => team.franchise.id),
    );
    const squads = await tx
      .select({
        franchiseId: players.franchiseId,
        size: sql<number>`count(*) FILTER (WHERE ${players.role} <> 'coach')::int`,
        overseas: sql<number>`count(*) FILTER (WHERE ${players.overseas} AND ${players.role} <> 'coach')::int`,
        coaches: sql<number>`count(*) FILTER (WHERE ${players.role} = 'coach')::int`,
      })
      .from(players)
      .where(and(eq(players.auctionId, auction.id), eq(players.status, 'sold')))
      .groupBy(players.franchiseId);
    const squadBy = new Map(squads.map((squad) => [squad.franchiseId, squad]));

    const breakdown = await tx
      .select({
        role: players.role,
        status: players.status,
        total: count(),
        overseas: sql<number>`count(*) FILTER (WHERE ${players.overseas})::int`,
        capped: sql<number>`count(*) FILTER (WHERE ${players.capped})::int`,
      })
      .from(players)
      .where(eq(players.auctionId, auction.id))
      .groupBy(players.role, players.status);

    const byRole = Object.fromEntries(playerRoles.map((role) => [role, 0])) as Record<
      PlayerRole,
      number
    >;
    const byStatus = Object.fromEntries(playerStatuses.map((status) => [status, 0])) as Record<
      PlayerStatus,
      number
    >;
    let total = 0;
    let overseas = 0;
    let capped = 0;
    for (const row of breakdown) {
      byRole[row.role] += row.total;
      byStatus[row.status] += row.total;
      total += row.total;
      overseas += row.overseas;
      capped += row.capped;
    }

    const franchiseSummaries: FranchiseSummary[] = teams.map(({ franchise, ownerName }) => ({
      id: franchise.id,
      name: franchise.name,
      code: franchise.code,
      primaryColor: franchise.primaryColor,
      secondaryColor: franchise.secondaryColor,
      logoUrl: franchise.logoUrl,
      owner:
        franchise.ownerUserId && ownerName
          ? { userId: franchise.ownerUserId, displayName: ownerName }
          : null,
      bot: franchise.bot,
      purseRemaining: balances.get(franchise.id) ?? 0,
      squadSize: squadBy.get(franchise.id)?.size ?? 0,
      overseasCount: squadBy.get(franchise.id)?.overseas ?? 0,
      coachCount: squadBy.get(franchise.id)?.coaches ?? 0,
    }));

    const [tournament] = await tx
      .select({ id: tournaments.id, status: tournaments.status })
      .from(tournaments)
      .where(eq(tournaments.auctionId, auction.id));

    return {
      ...this.toSummary(auction, teams.length, total),
      tournament: tournament ?? null,
      rules: rulesOf(auction),
      version: auction.version,
      joinCode: auction.joinCode,
      franchises: franchiseSummaries,
      pool: { total, overseas, capped, byRole, byStatus },
    };
  }

  private toSummary(row: AuctionRow, franchiseCount: number, playerCount: number): AuctionSummary {
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      kind: row.kind,
      purse: row.purse,
      sport: row.sport,
      currency: row.currency,
      franchiseCount,
      playerCount,
      presetId: row.presetId,
      mode: row.mode,
      competitionLogoUrl: row.presetId ? (this.presets.get(row.presetId)?.logoUrl ?? null) : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toPlayer(row: typeof players.$inferSelect): PlayerSummary {
    return toPlayerSummary(row);
  }
}

export const toPlayerSummary = (row: typeof players.$inferSelect): PlayerSummary => ({
  id: row.id,
  lot: row.lot,
  name: row.name,
  role: row.role,
  country: row.country,
  overseas: row.overseas,
  capped: row.capped,
  basePrice: row.basePrice,
  setName: row.setName,
  imageUrl: row.imageUrl,
  rating: row.rating,
  style: row.style,
  stats: row.stats as PlayerStats | null,
  status: row.status,
});
