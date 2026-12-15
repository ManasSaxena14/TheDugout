import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type AuctionFormat,
  type AutoBidAck,
  type BidAck,
  nextBid,
  type LiveEventRecord,
  type LiveResult,
  type LiveSettings,
  type LiveSettingsInput,
  type LiveSnapshot,
  type LiveTeam,
  type PlayerStats,
  type ReconcileReport,
  type Sport,
  suggestedSheet,
  teamsInPlay,
} from '@thedugout/shared';
import { and, asc, count, eq, gt, inArray, isNull, ne, sql } from 'drizzle-orm';
import { AuctionCache } from '../auctions/auction-cache.js';
import { arrangeLots, shouldArrange } from '../auctions/arrange-lots.js';
import type { Actor } from '../auctions/auctions.service.js';
import { purseBalances } from '../auctions/ledger.js';
import { AuditService } from '../audit/audit.service.js';
import { AppError, notFound } from '../common/app-error.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { DatabaseService, type Transaction } from '../database/database.service.js';
import { auctions, franchises, players, teamSheets } from '../database/schema.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { CommentaryService } from '../insights/commentary.service.js';
import { EventLogService } from './event-log.service.js';
import { type BidFormat, type BidInput, OpenFormat, SealedFormat } from './formats.js';
import { applyResult, revertResult } from './live-effects.js';
import { PersistenceWorker } from './persistence.worker.js';
import { LiveHub } from './live-hub.js';
import { LiveStore } from './live-store.js';
import { recordUsage } from '../usage/usage.js';

// The user recorded as opening a lot that came up on its own
const SYSTEM_ACTOR = '00000000-0000-0000-0000-000000000000';
// How long every auctioneer's screen may stay quiet before the room waits for them. Screens check
// in every 2 seconds, so this is three missed check-ins.
const HOST_SILENCE_MS = 6000;
// The longest a room waits for its auctioneer before carrying on without them
const HOST_AWAY_LIMIT_MS = 120_000;
// A room nobody is in at all, after this long without its auctioneer or any team owner, waits
// for someone to come back instead of running on with bots, which costs traffic for no audience
const ABANDONED_MS = 10 * 60_000;
// The short beat before play carries on after the auctioneer resumes or comes back
const RESUME_NEXT_MS = 1500;

// Runs live auctions. Redis holds the moving parts and decides every bid; PostgreSQL records the
// outcome of each lot (sale, ledger settlement) and every accepted bid.
@Injectable()
export class LiveService {
  private readonly logger = new Logger(LiveService.name);
  private readonly formats: Record<AuctionFormat, BidFormat>;
  // An auction's format cannot change once it is live, so it is read from Redis only once
  private readonly formatCache = new Map<string, AuctionFormat>();
  private readonly autoBidding = new Set<string>();
  private readonly autoBidAgain = new Set<string>();

  constructor(
    private readonly database: DatabaseService,
    private readonly store: LiveStore,
    private readonly hub: LiveHub,
    private readonly cache: AuctionCache,
    private readonly audit: AuditService,
    private readonly eventLog: EventLogService,
    private readonly worker: PersistenceWorker,
    private readonly metrics: MetricsService,
    private readonly commentary: CommentaryService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.formats = {
      open: new OpenFormat(store, hub, env.LIVE_EXTEND_MS),
      sealed: new SealedFormat(store, hub),
    };
  }

  async snapshot(orgId: string, auctionId: string): Promise<LiveSnapshot | null> {
    await this.ensureLoaded(orgId, auctionId);
    return this.store.snapshot(auctionId, await this.remainingLots(orgId, auctionId));
  }

  async start(actor: Actor, auctionId: string, bots: string[] = []): Promise<LiveSnapshot> {
    await this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, async (tx) => {
      const auction = await this.lockAuction(tx, actor.orgId, auctionId);
      if (auction.status !== 'ready') {
        throw new AppError('conflict', 'Mark the auction ready before starting it');
      }
      if (await shouldArrange(tx, auctionId, auction.presetId !== null)) {
        await arrangeLots(tx, auctionId, auction.sport);
      }
      // Bots only ever take teams nobody owns; the choice is made afresh at each start
      await tx.update(franchises).set({ bot: false }).where(eq(franchises.auctionId, auctionId));
      if (bots.length > 0) {
        await tx
          .update(franchises)
          .set({ bot: true })
          .where(
            and(
              eq(franchises.auctionId, auctionId),
              inArray(franchises.id, bots),
              isNull(franchises.ownerUserId),
            ),
          );
      }
      await tx
        .update(auctions)
        .set({ status: 'live', version: auction.version + 1, updatedAt: new Date() })
        .where(eq(auctions.id, auctionId));
      await this.audit.record(tx, {
        action: 'auction.started',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'auction',
        targetId: auctionId,
      });
      await this.loadFromDatabase(tx, actor.orgId, auctionId);
    });
    await this.cache.invalidate(actor.orgId, auctionId);
    // The first player comes up on their own too, the same way as every other
    await this.queueNext(actor.orgId, auctionId, (await this.pace(auctionId)).breakMs);
    return this.broadcastSnapshot(actor.orgId, auctionId);
  }

  // Puts the next available player under the hammer: in lot order, wrapping round once the end of
  // the list is reached, or at random when the room hides who is coming. Once the list runs out, a
  // room that brings unsold players back starts another round with them.
  async nextLot(actor: Actor, auctionId: string): Promise<LiveSnapshot> {
    await this.requireRunning(actor.orgId, auctionId);
    // Bringing a player up by hand replaces the one due to come up on their own
    await this.store.cancelNext(auctionId);
    await this.store.setHeld(auctionId, false);
    await this.store.setAwayHold(auctionId, false);
    const after = await this.store.lastLot(auctionId);
    const roundUsed = await this.store.unsoldReturned(auctionId);
    // Once every squad has all its players, only a manager can still be bought, so nobody else
    // is put up to run out the clock unsold
    const { squadMax } = await this.store.limits(auctionId);
    const standing = Object.values((await this.store.snapshot(auctionId))?.teams ?? {});
    const managersOnly =
      squadMax > 0 && standing.length > 0 && standing.every((team) => team.squad >= squadMax);
    let marked = false;
    const { player, returned } = await this.database
      .withTenant({ orgId: actor.orgId }, async (tx) => {
        const [room] = await tx
          .select({ hideUpcoming: auctions.hideUpcoming, unsoldReturn: auctions.unsoldReturn })
          .from(auctions)
          .where(eq(auctions.id, auctionId));
        const available = and(
          eq(players.auctionId, auctionId),
          eq(players.status, 'available'),
          managersOnly ? eq(players.role, 'coach') : undefined,
        );
        const pick = async () => {
          if (room?.hideUpcoming) {
            return (
              await tx
                .select()
                .from(players)
                .where(available)
                .orderBy(sql`random()`)
                .limit(1)
            )[0];
          }
          const from = (lot: number) =>
            tx
              .select()
              .from(players)
              .where(and(available, gt(players.lot, lot)))
              .orderBy(asc(players.lot))
              .limit(1);
          return (await from(after))[0] ?? (await from(0))[0];
        };
        const first = await pick();
        if (first || !room?.unsoldReturn || roundUsed) return { player: first, returned: 0 };
        // Marked before the players come back, so the event writer never sees them returned
        // without knowing which of its unsold calls are now out of date
        await this.store.markUnsoldReturned(auctionId);
        marked = true;
        const back = await tx
          .update(players)
          .set({ status: 'available', updatedAt: new Date() })
          .where(and(eq(players.auctionId, auctionId), eq(players.status, 'unsold')))
          .returning({ id: players.id });
        return { player: back.length > 0 ? await pick() : undefined, returned: back.length };
      })
      .catch(async (error: unknown) => {
        // Nobody came back, so the round is still to come
        if (marked) await this.store.clearUnsoldReturned(auctionId);
        throw error;
      });
    if (!player) throw new AppError('conflict', 'Every player has been through the hammer');
    if (returned > 0) {
      await this.store.addRemainingLots(auctionId, returned);
      await this.cache.invalidate(actor.orgId, auctionId);
    }

    const seq = await this.store.open(
      auctionId,
      lotDetails(player),
      (await this.pace(auctionId)).openMs,
    );
    if (seq === null) throw new AppError('conflict', 'Close the current lot first');
    return this.broadcastSnapshot(actor.orgId, auctionId);
  }

  // The auctioneer brings the hammer down early: sold to the leader, or unsold if asked
  async closeNow(actor: Actor, auctionId: string, unsold: boolean): Promise<LiveSnapshot> {
    await this.requireRunning(actor.orgId, auctionId);
    const result = await this.store.close(auctionId, { force: true, unsold });
    if (!result) throw new AppError('conflict', 'No player is under the hammer');
    await this.settle(actor.orgId, auctionId, result);
    return this.snapshotOrThrow(actor.orgId, auctionId);
  }

  async pause(actor: Actor, auctionId: string, action: 'pause' | 'resume'): Promise<LiveSnapshot> {
    await this.requireRunning(actor.orgId, auctionId);
    // Between lots, Pause holds the flow so the next player waits, and Resume lets it carry on
    if ((await this.store.phaseOf(auctionId)) === 'idle') {
      if (action === 'pause') {
        await this.store.cancelNext(auctionId);
        await this.store.setHeld(auctionId, true);
      } else {
        await this.store.setHeld(auctionId, false);
        await this.store.setAwayHold(auctionId, false);
        await this.queueNext(actor.orgId, auctionId, RESUME_NEXT_MS);
      }
      return this.broadcastSnapshot(actor.orgId, auctionId);
    }
    if (!(await this.store.pause(auctionId, action))) {
      throw new AppError(
        'conflict',
        action === 'pause' ? 'Nothing is being bid on' : 'The auction is not paused',
      );
    }
    return this.broadcastSnapshot(actor.orgId, auctionId);
  }

  // The auctioneer can call the auction off at any point. A player still under the hammer goes
  // back unsold, as nobody has bought them.
  async end(actor: Actor, auctionId: string): Promise<LiveSnapshot> {
    await this.requireRunning(actor.orgId, auctionId);
    await this.finish(actor.orgId, auctionId, actor.userId);
    return this.broadcastSnapshot(actor.orgId, auctionId);
  }

  private async finish(orgId: string, auctionId: string, userId: string | null): Promise<boolean> {
    // Held first, so closing the open lot does not bring the next player up
    await this.store.setHeld(auctionId, true);
    await this.store.cancelNext(auctionId);
    if ((await this.store.phaseOf(auctionId)) !== 'idle') {
      const result = await this.store.close(auctionId, { force: true, unsold: true });
      if (result) await this.settle(orgId, auctionId, result);
    }
    if (!(await this.store.end(auctionId))) return false;
    await this.database.withTenant({ userId: userId ?? SYSTEM_ACTOR, orgId }, async (tx) => {
      const auction = await this.lockAuction(tx, orgId, auctionId);
      await tx
        .update(auctions)
        .set({ status: 'completed', version: auction.version + 1, updatedAt: new Date() })
        .where(eq(auctions.id, auctionId));
      await this.audit.record(tx, {
        action: 'auction.completed',
        actorUserId: userId,
        organizationId: orgId,
        targetType: 'auction',
        targetId: auctionId,
        metadata: userId ? {} : { reason: 'nothing left to sell' },
      });
      await this.botsPickSides(tx, auction.organizationId, auctionId, auction.sport);
      await recordUsage(tx, 'auction_run', auctionId, orgId);
    });
    await this.cache.invalidate(orgId, auctionId);
    return true;
  }

  // Bot teams have nobody to pick their side, so they lock in the natural one as the room closes
  private async botsPickSides(tx: Transaction, orgId: string, auctionId: string, sport: Sport) {
    const bots = await tx
      .select({ id: franchises.id })
      .from(franchises)
      .where(and(eq(franchises.auctionId, auctionId), eq(franchises.bot, true)));
    for (const bot of bots) {
      const squad = await tx
        .select({ id: players.id, role: players.role, rating: players.rating })
        .from(players)
        .where(and(eq(players.franchiseId, bot.id), eq(players.status, 'sold')));
      if (squad.length === 0) continue;
      const sheet = {
        ...suggestedSheet(sport, bot.id, squad),
        confirmedAt: new Date().toISOString(),
      };
      await tx
        .insert(teamSheets)
        .values({ franchiseId: bot.id, auctionId, organizationId: orgId, sheet })
        .onConflictDoUpdate({
          target: teamSheets.franchiseId,
          set: { sheet, updatedAt: new Date() },
        });
    }
  }

  async bid(userId: string, input: BidInput): Promise<BidAck> {
    const started = performance.now();
    const format = await this.formatOf(input.auctionId);
    const ack = await this.formats[format].place(userId, input);
    const outcome = ack.ok ? 'accepted' : ack.code;
    this.metrics.bids.inc({ format, outcome });
    this.metrics.bidDuration.observe({ format, outcome }, (performance.now() - started) / 1000);
    // A human bid may have pushed past someone's ceiling: let the auto-bidders answer
    if (ack.ok && !ack.sealed) void this.runAutoBids(input.auctionId);
    return ack;
  }

  // Sets or clears a team's auto-bid ceiling for the lot that is open now
  async setAutoBid(
    userId: string,
    input: { auctionId: string; franchiseId: string; max: number | null },
  ): Promise<AutoBidAck> {
    if ((await this.formatOf(input.auctionId)) === 'sealed') {
      return { ok: false, message: 'Auto-bid is not available for sealed bids' };
    }
    const lot = await this.store.lotState(input.auctionId);
    if (input.max === null) {
      await this.store.setProxy(input.auctionId, '', { team: input.franchiseId, max: null });
      return { ok: true, max: null };
    }
    if (!lot || lot.phase !== 'bidding')
      return { ok: false, message: 'No player is under the hammer' };
    const armed = await this.store.setProxy(input.auctionId, lot.playerId, {
      team: input.franchiseId,
      max: input.max,
      userId,
    });
    if (!armed) return { ok: false, message: 'That lot has closed' };
    void this.runAutoBids(input.auctionId);
    return { ok: true, max: input.max };
  }

  async autoBidOf(auctionId: string, franchiseId: string): Promise<number | null> {
    return this.store.proxyOf(auctionId, franchiseId);
  }

  // Proxy bidding. While some team other than the leader has a ceiling at or above the next
  // step, the one with the highest ceiling bids that step. Every bid goes through the same atomic
  // script as a human bid, so a ceiling never beats the rules, and competing ceilings settle at one
  // step above the lower of them, as in a live room. Runs on whichever node saw the change; a
  // second runner on another node only loses races, which the script rejects as stale.
  async runAutoBids(auctionId: string): Promise<void> {
    if (this.autoBidding.has(auctionId)) {
      this.autoBidAgain.add(auctionId);
      return;
    }
    this.autoBidding.add(auctionId);
    try {
      do {
        this.autoBidAgain.delete(auctionId);
        for (let step = 0; step < 500; step++) {
          const lot = await this.store.lotState(auctionId);
          if (!lot || lot.phase !== 'bidding') return;
          const amount = lot.leader ? nextBid(lot.price, lot.increments) : lot.price;
          const [best] = (await this.store.proxies(auctionId))
            .filter((proxy) => proxy.team !== lot.leader && proxy.max >= amount)
            .sort((a, b) => b.max - a.max || a.team.localeCompare(b.team));
          if (!best) break;
          const ack = await this.formats.open.place(best.userId, {
            auctionId,
            franchiseId: best.team,
            amount,
            requestId: `auto-${lot.playerId.slice(0, 8)}-${best.team.slice(0, 8)}-${amount}`,
          });
          if (ack.ok) this.metrics.autoBids.inc();
          // A ceiling the rules no longer allow (purse, squad, overseas) is dropped
          if (!ack.ok && ack.code !== 'stale_amount' && ack.code !== 'already_leading') {
            await this.store.setProxy(auctionId, '', { team: best.team, max: null });
          }
          if (!ack.ok && (ack.code === 'closed' || ack.code === 'not_open')) return;
        }
      } while (this.autoBidAgain.has(auctionId));
    } catch (error) {
      this.logger.warn(`Auto-bid stopped: ${(error as Error).message}`);
    } finally {
      this.autoBidding.delete(auctionId);
    }
  }

  private async formatOf(auctionId: string): Promise<AuctionFormat> {
    let format = this.formatCache.get(auctionId);
    if (!format) {
      format = await this.store.formatOf(auctionId);
      this.formatCache.set(auctionId, format);
    }
    return format;
  }

  // Called by the hammer for every auction whose clock has run out
  async closeDue(auctionId: string): Promise<void> {
    const result = await this.store.close(auctionId, { force: false });
    if (!result) return;
    const orgId = await this.store.orgOf(auctionId);
    if (orgId) await this.settle(orgId, auctionId, result);
  }

  // Opens the next player for a room whose pause between lots has run out. Only the node that
  // takes the room off the schedule does it.
  async autoNext(auctionId: string): Promise<void> {
    if (!(await this.store.claimNext(auctionId))) return;
    const orgId = await this.store.orgOf(auctionId);
    if (!orgId) return;
    try {
      await this.nextLot({ orgId, userId: SYSTEM_ACTOR } as Actor, auctionId);
    } catch (error) {
      // The pool ran out or the auctioneer got there first: the room simply waits
      if (!(error instanceof AppError)) {
        this.logger.warn(`Could not open the next lot: ${(error as Error).message}`);
      }
      await this.broadcastSnapshot(orgId, auctionId).catch(() => undefined);
    }
  }

  // Records that someone running the room still has it open. Their screen checks in every couple
  // of seconds; see watchHost for what happens when it stops.
  async auctioneerHere(auctionId: string, userId: string): Promise<number> {
    const now = await this.store.now();
    await this.store.markRunner(auctionId, userId, now);
    return now;
  }

  // Nobody should buy a player while the person running the room cannot see it. When every
  // auctioneer's screen has gone quiet, live bidding pauses and the next player waits; both carry
  // on the moment one is back. A room is never held for good: after HOST_AWAY_LIMIT_MS it goes on
  // without them, unless nobody at all has been in it for ABANDONED_MS, when it waits again.
  // Rooms nobody has run since they were loaded, as after a restart, are left alone.
  async watchHost(auctionId: string, now: number): Promise<void> {
    const orgId = await this.store.orgOf(auctionId);
    const { phase, awayHold } = await this.store.phaseAndFlow(auctionId);
    if (!orgId || phase === null || phase === 'ended') return;
    const pausedBy = await this.store.pausedBy(auctionId);

    const seen = await this.store.runnerLastSeen(auctionId);
    const hostQuiet = seen === null ? 0 : now - seen;
    const hostAway = hostQuiet > HOST_SILENCE_MS && hostQuiet <= HOST_AWAY_LIMIT_MS;
    const bidderAway = await this.bidderAway(auctionId, now);

    if (hostQuiet > ABANDONED_MS && !(await this.anyOwnerHere(auctionId, now))) {
      if (phase === 'bidding' && (await this.store.pause(auctionId, 'pause', 'host-away'))) {
        await this.broadcastSnapshot(orgId, auctionId);
      } else if (phase === 'idle' && !awayHold && (await this.store.cancelNext(auctionId))) {
        await this.store.setAwayHold(auctionId, true);
        await this.broadcastSnapshot(orgId, auctionId);
      }
      return;
    }
    if (hostAway) {
      if (phase === 'bidding' && (await this.store.pause(auctionId, 'pause', 'host-away'))) {
        await this.broadcastSnapshot(orgId, auctionId);
      } else if (phase === 'idle' && !awayHold && (await this.store.cancelNext(auctionId))) {
        await this.store.setAwayHold(auctionId, true);
        await this.broadcastSnapshot(orgId, auctionId);
      }
      return;
    }
    // A bidder whose connection has gone quiet: they could not bid even if they wanted to, so the
    // lot waits for them too, with its time kept
    if (bidderAway) {
      if (phase === 'bidding' && (await this.store.pause(auctionId, 'pause', 'team-away'))) {
        await this.broadcastSnapshot(orgId, auctionId);
      }
      return;
    }
    // Everyone is back, or has been gone so long that the room carries on without them
    if (
      (pausedBy === 'host-away' || pausedBy === 'team-away') &&
      (await this.store.pause(auctionId, 'resume'))
    ) {
      await this.broadcastSnapshot(orgId, auctionId);
    }
    if (awayHold) {
      await this.store.setAwayHold(auctionId, false);
      await this.queueNext(orgId, auctionId, RESUME_NEXT_MS);
      await this.broadcastSnapshot(orgId, auctionId);
    }
  }

  // Whether any team owner's screen has checked in within the away limit; owners gone longer are
  // forgotten by bidderAway
  private async anyOwnerHere(auctionId: string, now: number): Promise<boolean> {
    const owners = Object.values(await this.store.ownersLastSeen(auctionId));
    return owners.some((at) => now - at <= HOST_AWAY_LIMIT_MS);
  }

  // Whether a team that can still buy has an owner whose screen has gone quiet. Someone who stays
  // away longer than the limit stops holding the room up, and counts again when they return.
  private async bidderAway(auctionId: string, now: number): Promise<boolean> {
    const owners = await this.store.ownersLastSeen(auctionId);
    const entries = Object.entries(owners);
    if (entries.length === 0) return false;
    const [{ squadMax }, snapshot] = await Promise.all([
      this.store.limits(auctionId),
      this.store.snapshot(auctionId),
    ]);
    let away = false;
    for (const [team, at] of entries) {
      const quiet = now - at;
      if (quiet > HOST_AWAY_LIMIT_MS) {
        await this.store.forgetOwner(auctionId, team);
        continue;
      }
      const full = squadMax > 0 && (snapshot?.teams[team]?.squad ?? 0) >= squadMax;
      if (quiet > HOST_SILENCE_MS && !full) away = true;
    }
    return away;
  }

  // Puts the next player on the schedule, unless the flow is held or the room is not between lots.
  // When nothing is left to sell (every squad is full, or the pool and its unsold round are both
  // done) the auction closes itself.
  private async queueNext(orgId: string, auctionId: string, delayMs: number): Promise<void> {
    const { phase, held, awayHold } = await this.store.phaseAndFlow(auctionId);
    if (phase !== 'idle' || held || awayHold) return;
    if (await this.nothingLeftToSell(orgId, auctionId)) {
      if (await this.finish(orgId, auctionId, null)) await this.broadcastSnapshot(orgId, auctionId);
      return;
    }
    if (!this.env.LIVE_AUTO_NEXT) return;
    await this.store.scheduleNext(auctionId, (await this.store.now()) + delayMs);
  }

  private async nothingLeftToSell(orgId: string, auctionId: string): Promise<boolean> {
    const { squadMax } = await this.store.limits(auctionId);
    const teams = Object.values((await this.store.snapshot(auctionId))?.teams ?? {});
    if (squadMax > 0 && teams.length > 0 && teams.every((team) => team.squad >= squadMax)) {
      // A football side also needs its manager, while there are coaches left to buy
      if (teams.every((team) => team.coaches >= 1)) return true;
      if (!(await this.coachesLeft(orgId, auctionId))) return true;
    }
    if ((await this.remainingLots(orgId, auctionId)) > 0) return false;
    return !(await this.unsoldCanReturn(orgId, auctionId));
  }

  private coachesLeft(orgId: string, auctionId: string): Promise<boolean> {
    return this.database.withTenant({ orgId }, async (tx) => {
      const [row] = await tx
        .select({ id: players.id })
        .from(players)
        .where(
          and(
            eq(players.auctionId, auctionId),
            eq(players.role, 'coach'),
            ne(players.status, 'sold'),
          ),
        )
        .limit(1);
      return Boolean(row);
    });
  }

  // Unsold players get one more round once the list runs out, as in a real auction's accelerated
  // round, and no more: a second pass would loop for ever on players nobody wants
  private async unsoldCanReturn(orgId: string, auctionId: string): Promise<boolean> {
    if (await this.store.unsoldReturned(auctionId)) return false;
    return this.database.withTenant({ orgId }, async (tx) => {
      const [room] = await tx
        .select({ unsoldReturn: auctions.unsoldReturn })
        .from(auctions)
        .where(eq(auctions.id, auctionId));
      if (!room?.unsoldReturn) return false;
      const [row] = await tx
        .select({ total: count() })
        .from(players)
        .where(and(eq(players.auctionId, auctionId), eq(players.status, 'unsold')));
      return (row?.total ?? 0) > 0;
    });
  }

  // --- internals -------------------------------------------------------------------------------

  // Records the lot's outcome. Guarded on the player still being available, so settling the
  // same result twice changes nothing and never charges a purse twice.
  private async settle(orgId: string, auctionId: string, result: LiveResult): Promise<void> {
    this.metrics.lots.inc({ result: result.type });
    try {
      const floor = await this.database.withTenant({ orgId }, async (tx) => {
        await applyResult(tx, orgId, auctionId, result);
        return result.type === 'sold' ? floorIn(tx, auctionId) : null;
      });
      if (floor !== null) await this.store.setFloor(auctionId, floor);
      await this.cache.invalidate(orgId, auctionId);
    } catch (error) {
      this.logger.error(`Could not record lot result ${result.seq}: ${(error as Error).message}`);
    }
    // The next player waits for the sold or unsold moment to finish on every screen, then the break
    await this.queueNext(
      orgId,
      auctionId,
      this.env.LIVE_SALE_MS + (await this.pace(auctionId)).breakMs,
    );
    const snapshot = await this.store.snapshot(
      auctionId,
      await this.remainingLots(orgId, auctionId),
    );
    this.hub.emit(auctionId, 'live:result', { result, snapshot });
    // Written after the room has the result, so the sale is never held up by it
    void this.commentary.forSale(orgId, auctionId, result).then((line) => {
      if (line) this.hub.emit(auctionId, 'live:commentary', line);
    });
  }

  private async broadcastSnapshot(orgId: string, auctionId: string): Promise<LiveSnapshot> {
    const snapshot = await this.snapshotOrThrow(orgId, auctionId);
    this.hub.emit(auctionId, 'live:state', snapshot);
    return snapshot;
  }

  private async snapshotOrThrow(orgId: string, auctionId: string): Promise<LiveSnapshot> {
    const snapshot = await this.snapshot(orgId, auctionId);
    if (!snapshot) throw new AppError('conflict', 'This auction is not running');
    return snapshot;
  }

  // The room's clocks, falling back to the server's own for a room loaded before they were kept
  private async pace(auctionId: string): Promise<{ openMs: number; breakMs: number }> {
    const settings = await this.store.settings(auctionId);
    return {
      openMs: settings ? settings.openSeconds * 1000 : this.env.LIVE_OPEN_MS,
      breakMs: settings ? settings.breakSeconds * 1000 : this.env.LIVE_NEXT_MS,
    };
  }

  // The auctioneer changes the pace or what the room shows while it runs. The new clocks apply
  // from the next bid and the next player; a lot already open keeps the time it has.
  async updateSettings(
    actor: Actor,
    auctionId: string,
    input: LiveSettingsInput,
  ): Promise<LiveSnapshot> {
    await this.requireRunning(actor.orgId, auctionId);
    const current = await this.store.settings(auctionId);
    if (!current) throw new AppError('conflict', 'This auction is not running');
    const settings: LiveSettings = { ...current, ...input };
    await this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, async (tx) => {
      const auction = await this.lockAuction(tx, actor.orgId, auctionId);
      await tx
        .update(auctions)
        .set({
          ...input,
          version: auction.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(auctions.id, auctionId));
      await this.audit.record(tx, {
        action: 'auction.settings_changed',
        actorUserId: actor.userId,
        organizationId: actor.orgId,
        targetType: 'auction',
        targetId: auctionId,
        metadata: { ...input },
      });
    });
    await this.store.setSettings(auctionId, settings);
    await this.cache.invalidate(actor.orgId, auctionId);
    return this.broadcastSnapshot(actor.orgId, auctionId);
  }

  private async requireRunning(orgId: string, auctionId: string): Promise<void> {
    await this.ensureLoaded(orgId, auctionId);
    if (!(await this.store.exists(auctionId))) {
      throw new AppError('conflict', 'This auction is not running');
    }
  }

  // After a restart or a Redis flush, a running auction is rebuilt from PostgreSQL: purses from the
  // ledger, squads from sold players, and the sequence, the last result and any open lot from the
  // event log. An open lot returns paused and the auctioneer confirms before play resumes.
  private async ensureLoaded(orgId: string, auctionId: string): Promise<void> {
    if (await this.store.exists(auctionId)) {
      await this.store.ensureActive(auctionId);
      return;
    }
    await this.store.withLoadLock(auctionId, async () => {
      // Events that reached the stream but not yet the log are written first, so the rebuilt
      // sequence continues from the very last event
      await this.worker.drain(auctionId, orgId);
      const recovered = await this.database.withTenant({ orgId }, async (tx) => {
        const [auction] = await tx
          .select({ status: auctions.status })
          .from(auctions)
          .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, orgId)));
        if (auction?.status !== 'live' && auction?.status !== 'paused') return null;
        return this.loadFromDatabase(tx, orgId, auctionId);
      });
      // Everyone connected is told to fetch the room again, because the sequence has been rebuilt
      if (recovered) this.hub.emit(auctionId, 'live:resync', { auctionId });
    });
  }

  private async teamsFromDatabase(
    tx: Transaction,
    auctionId: string,
  ): Promise<Record<string, LiveTeam>> {
    const teams = teamsInPlay(
      await tx
        .select({ id: franchises.id, ownerUserId: franchises.ownerUserId, bot: franchises.bot })
        .from(franchises)
        .where(eq(franchises.auctionId, auctionId)),
    );
    const balances = await purseBalances(
      tx,
      teams.map((team) => team.id),
    );
    const squads = await tx
      .select({
        franchiseId: players.franchiseId,
        squad: sql<number>`count(*) FILTER (WHERE ${players.role} <> 'coach')::int`,
        overseas: sql<number>`count(*) FILTER (WHERE ${players.overseas} AND ${players.role} <> 'coach')::int`,
        coaches: sql<number>`count(*) FILTER (WHERE ${players.role} = 'coach')::int`,
      })
      .from(players)
      .where(and(eq(players.auctionId, auctionId), eq(players.status, 'sold')))
      .groupBy(players.franchiseId);
    const map: Record<string, LiveTeam> = {};
    for (const team of teams) {
      const squad = squads.find((row) => row.franchiseId === team.id);
      map[team.id] = {
        purse: balances.get(team.id) ?? 0,
        squad: squad?.squad ?? 0,
        overseas: squad?.overseas ?? 0,
        coaches: squad?.coaches ?? 0,
      };
    }
    return map;
  }

  // Returns true when the room came back from a log that already had events in it
  private async loadFromDatabase(tx: Transaction, orgId: string, auctionId: string) {
    const [auction] = await tx.select().from(auctions).where(eq(auctions.id, auctionId));
    if (!auction) throw notFound('Auction');
    const [last] = await tx
      .select({ lot: sql<number | null>`max(${players.lot})` })
      .from(players)
      .where(and(eq(players.auctionId, auctionId), ne(players.status, 'available')));
    const replayed = await this.eventLog.replayState(tx, auctionId);

    const playerById = async (id: string) =>
      (await tx.select().from(players).where(eq(players.id, id)))[0];
    const openPlayer = replayed.lot ? await playerById(replayed.lot.playerId) : undefined;
    const resultPlayer = replayed.lastResult
      ? await playerById(replayed.lastResult.playerId)
      : undefined;

    const teams = await this.teamsFromDatabase(tx, auctionId);
    const botTeams = (
      await tx
        .select({ id: franchises.id })
        .from(franchises)
        .where(and(eq(franchises.auctionId, auctionId), eq(franchises.bot, true)))
    )
      .map((row) => row.id)
      .filter((id) => id in teams);
    const floor = await floorIn(tx, auctionId);

    await this.store.load(auctionId, {
      orgId,
      squadMin: auction.squadMin,
      floor,
      squadMax: auction.squadMax,
      overseasMax: auction.overseasMax,
      managers: auction.sport === 'football',
      bidMs: auction.bidSeconds ? auction.bidSeconds * 1000 : null,
      settings: {
        bidSeconds: auction.bidSeconds ?? this.env.LIVE_EXTEND_MS / 1000,
        openSeconds: auction.openSeconds ?? this.env.LIVE_OPEN_MS / 1000,
        breakSeconds: auction.breakSeconds ?? this.env.LIVE_NEXT_MS / 1000,
        hideUpcoming: auction.hideUpcoming,
        unsoldReturn: auction.unsoldReturn,
      },
      increments: auction.increments,
      teams,
      lastLot: Number(last?.lot ?? 0),
      remainingLots: await this.countRemainingIn(tx, auctionId),
      format: auction.format,
      seq: replayed.seq,
      lastResult: replayed.lastResult
        ? {
            ...replayed.lastResult,
            name: resultPlayer?.name ?? '',
            imageUrl: resultPlayer?.imageUrl ?? null,
          }
        : null,
      lot:
        replayed.lot && openPlayer
          ? {
              details: lotDetails(openPlayer),
              price: replayed.lot.price,
              leaderId: replayed.lot.leaderId,
              remainingMs: this.env.LIVE_EXTEND_MS,
              sealed: replayed.lot.sealed,
            }
          : null,
    });
    await this.store.setBots(auctionId, {
      teams: botTeams,
      squadMin: auction.squadMin,
      floor,
    });
    return replayed.seq > 0;
  }

  // Takes back the latest sale or unsold call while nothing has happened since
  async undo(actor: Actor, auctionId: string): Promise<LiveSnapshot> {
    await this.requireRunning(actor.orgId, auctionId);
    const result = await this.store.undo(auctionId);
    if (!result) {
      throw new AppError(
        'conflict',
        'Only the latest sale or unsold call can be undone, before anything else happens',
      );
    }
    // The auctioneer is putting something right: the next player waits until they carry on
    await this.store.cancelNext(auctionId);
    await this.store.setHeld(auctionId, true);
    const floor = await this.database.withTenant(
      { userId: actor.userId, orgId: actor.orgId },
      async (tx) => {
        await revertResult(tx, actor.orgId, auctionId, result);
        await this.audit.record(tx, {
          action: 'auction.result_undone',
          actorUserId: actor.userId,
          organizationId: actor.orgId,
          targetType: 'player',
          targetId: result.playerId,
          metadata: { auctionId, was: result.type, price: result.price },
        });
        // A player back in the pool may be the cheapest one left again
        return floorIn(tx, auctionId);
      },
    );
    await this.store.setFloor(auctionId, floor);
    await this.cache.invalidate(actor.orgId, auctionId);
    return this.broadcastSnapshot(actor.orgId, auctionId);
  }

  // Checks the running room against the permanent record: after the worker has caught up, the event
  // log replayed from scratch, the ledger and Redis must all describe the same auction
  async reconcile(orgId: string, auctionId: string): Promise<ReconcileReport> {
    await this.requireRunning(orgId, auctionId);
    await this.worker.drain(auctionId);
    const live = await this.snapshotOrThrow(orgId, auctionId);
    const { replayed, database } = await this.database.withTenant({ orgId }, async (tx) => ({
      replayed: await this.eventLog.replayState(tx, auctionId),
      database: await this.teamsFromDatabase(tx, auctionId),
    }));
    const pending = await this.store.pendingCount(auctionId);
    const differences: string[] = [];

    if (pending === 0) {
      if (live.seq !== replayed.seq)
        differences.push(`sequence: room ${live.seq}, log ${replayed.seq}`);
      if (live.phase !== replayed.phase) {
        differences.push(`phase: room ${live.phase}, log ${replayed.phase}`);
      }
      if (
        live.lot?.price !== replayed.lot?.price ||
        live.lot?.leaderId !== replayed.lot?.leaderId
      ) {
        differences.push('open lot: price or leader differs between room and log');
      }
    }
    for (const [id, team] of Object.entries(live.teams)) {
      for (const field of ['purse', 'squad', 'overseas', 'coaches'] as const) {
        const fromLog = replayed.teams[id]?.[field];
        const fromBooks = database[id]?.[field];
        if (pending === 0 && fromLog !== team[field]) {
          differences.push(`${field} of ${id}: room ${team[field]}, log ${fromLog ?? 'none'}`);
        }
        if (pending === 0 && fromBooks !== team[field]) {
          differences.push(`${field} of ${id}: room ${team[field]}, books ${fromBooks ?? 'none'}`);
        }
      }
    }
    return {
      ok: differences.length === 0,
      redisSeq: live.seq,
      loggedSeq: replayed.seq,
      deadLetters: await this.store.deadLetterCount(auctionId),
      differences,
    };
  }

  async events(
    orgId: string,
    auctionId: string,
    after: number,
    limit: number,
  ): Promise<LiveEventRecord[]> {
    return this.eventLog.history(orgId, auctionId, after, limit);
  }

  // Read from Redis on the hot path; counted in PostgreSQL only for a room loaded before Redis
  // kept the count, which is then stored so the next read is cheap
  private async remainingLots(orgId: string, auctionId: string): Promise<number> {
    const kept = await this.store.remainingLots(auctionId);
    if (kept !== null) return kept;
    const counted = await this.countRemaining(orgId, auctionId);
    await this.store.setRemainingLots(auctionId, counted);
    return counted;
  }

  private async countRemainingIn(tx: Transaction, auctionId: string): Promise<number> {
    const [row] = await tx
      .select({ total: count() })
      .from(players)
      .where(and(eq(players.auctionId, auctionId), eq(players.status, 'available')));
    return row?.total ?? 0;
  }

  private async countRemaining(orgId: string, auctionId: string): Promise<number> {
    const [row] = await this.database.withTenant({ orgId }, (tx) =>
      tx
        .select({ total: count() })
        .from(players)
        .where(and(eq(players.auctionId, auctionId), eq(players.status, 'available'))),
    );
    return row?.total ?? 0;
  }

  private async lockAuction(tx: Transaction, orgId: string, auctionId: string) {
    const [auction] = await tx
      .select()
      .from(auctions)
      .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, orgId)))
      .for('update');
    if (!auction) throw notFound('Auction');
    return auction;
  }
}

function lotDetails(player: typeof players.$inferSelect) {
  return {
    playerId: player.id,
    lot: player.lot,
    name: player.name,
    role: player.role,
    country: player.country,
    overseas: player.overseas,
    capped: player.capped,
    setName: player.setName,
    imageUrl: player.imageUrl,
    rating: player.rating,
    style: player.style,
    stats: player.stats as PlayerStats | null,
    basePrice: player.basePrice,
  };
}

// The lowest base price among players still to be sold: what each place still needed for the
// minimum squad costs at least. Managers sit outside the squad, so they do not count.
async function floorIn(tx: Transaction, auctionId: string): Promise<number> {
  const [row] = await tx
    .select({ price: sql<number | null>`min(${players.basePrice})` })
    .from(players)
    .where(
      and(eq(players.auctionId, auctionId), ne(players.status, 'sold'), ne(players.role, 'coach')),
    );
  return Number(row?.price ?? 0);
}
