import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { liveEventTypes, type LiveEventType } from '@thedugout/shared';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { DatabaseService } from '../database/database.service.js';
import { auctionEvents, bids } from '../database/schema.js';
import { Lifecycle } from '../lifecycle/lifecycle.service.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { EventLogService } from './event-log.service.js';
import { applyResult, revertResult } from './live-effects.js';
import { LiveStore, NO_PERSON, type StreamEntry } from './live-store.js';

const BATCH = 100;
const RESERVED = new Set(['type', 'seq', 'at']);

// Copies every event from the Redis stream into PostgreSQL. A consumer group hands each entry to
// one node; an entry that is not acknowledged is picked up again after a pause, so a crash between
// reading and writing loses nothing. Writes are idempotent, so a second attempt is harmless, and an
// entry that keeps failing is moved to a dead-letter stream so it cannot hold up the ones behind it.
@Injectable()
export class PersistenceWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PersistenceWorker.name);
  private readonly consumer = `node-${randomUUID().slice(0, 8)}`;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly store: LiveStore,
    private readonly database: DatabaseService,
    private readonly log: EventLogService,
    private readonly metrics: MetricsService,
    lifecycle: Lifecycle,
    @Inject(ENV) private readonly env: Env,
  ) {
    lifecycle.onDrain(() => this.flush());
    // Events in Redis not yet written to PostgreSQL: how far the permanent record trails
    metrics.gaugeOnScrape('dg_event_backlog', 'Events waiting to be persisted', async () => {
      let total = 0;
      for (const auctionId of await this.store.activeAuctions()) {
        total += await this.store.streamLength(auctionId);
      }
      return total;
    });
  }

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tick(), this.env.LIVE_WORKER_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // On the way out, finish what is already in the stream. This runs while the node drains, when
  // Redis and PostgreSQL are both still connected, so a drain lock is always released; a flush
  // during shutdown could lose its connection halfway and leave the lock to expire, holding up
  // every other node until it did.
  private async flush(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // Let a tick already under way finish first
    for (let i = 0; i < 50 && this.running; i++) await new Promise((r) => setTimeout(r, 20));
    try {
      await this.tick();
    } catch {
      // The next node picks up whatever is left
    }
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const auctionId of await this.store.activeAuctions()) {
        await this.drain(auctionId);
        // Once an ended auction has nothing left to write, it needs no more attention
        if (
          (await this.store.phaseOf(auctionId)) === 'ended' &&
          (await this.store.streamLength(auctionId)) === 0
        ) {
          await this.store.deactivate(auctionId);
        }
      }
    } catch (error) {
      this.logger.warn(`Persistence tick failed: ${(error as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  // Writes everything that is waiting for one auction. Returns how many events it persisted.
  async drain(auctionId: string, orgHint?: string): Promise<number> {
    const token = randomUUID();
    if (!(await this.store.acquireDrain(auctionId, token, 10_000))) return 0;
    let persisted = 0;
    try {
      // When the room itself has been lost, the caller knows the organisation but Redis does not
      const orgId = orgHint ?? (await this.store.orgOf(auctionId));
      if (!orgId) return 0;
      if (orgHint) await this.store.ensureGroup(auctionId);
      for (;;) {
        const stale = await this.store.claimStale(
          auctionId,
          this.consumer,
          this.env.LIVE_RETRY_IDLE_MS,
          BATCH,
        );
        const batch =
          stale.length > 0 ? stale : await this.store.readNew(auctionId, this.consumer, BATCH);
        if (batch.length === 0) break;
        batch.sort((a, b) => compareIds(a.id, b.id));

        for (const entry of batch) {
          try {
            await this.persist(orgId, auctionId, entry);
            await this.store.finish(auctionId, [entry.id]);
            this.metrics.eventsPersisted.inc();
            persisted++;
          } catch (error) {
            const attempts = await this.store.recordFailure(auctionId, entry.id);
            const reason = (error as Error).message;
            if (attempts >= this.env.LIVE_MAX_DELIVERIES) {
              this.logger.error(
                `Event ${entry.id} set aside after ${attempts} attempts: ${reason}`,
              );
              await this.store.deadLetter(auctionId, entry, reason);
              this.metrics.deadLetters.inc();
              continue;
            }
            this.logger.warn(`Event ${entry.id} failed (attempt ${attempts}): ${reason}`);
            // Stop here to keep events in order; the rest are retried after the pause
            return persisted;
          }
        }
      }
      if (persisted > 0) {
        await this.log.snapshotIfDue(orgId, auctionId, this.env.LIVE_SNAPSHOT_EVERY);
      }
      return persisted;
    } finally {
      await this.store.releaseDrain(auctionId, token);
    }
  }

  private async persist(orgId: string, auctionId: string, entry: StreamEntry): Promise<void> {
    const fields = entry.fields;
    const seq = Number(fields.seq);
    const type = fields.type as LiveEventType;
    const at = Number(fields.at);
    if (!Number.isInteger(seq) || seq < 1) throw new Error('missing or invalid seq');
    if (!liveEventTypes.includes(type)) throw new Error(`unknown event type ${String(type)}`);
    if (!Number.isFinite(at)) throw new Error('missing or invalid time');

    const payload = Object.fromEntries(
      Object.entries(fields).filter(([key]) => !RESERVED.has(key)),
    );
    await this.database.withTenant({ orgId }, async (tx) => {
      await tx
        .insert(auctionEvents)
        .values({ organizationId: orgId, auctionId, seq, type, payload, occurredAt: new Date(at) })
        .onConflictDoNothing();

      if (type === 'bid') {
        await tx
          .insert(bids)
          .values({
            organizationId: orgId,
            auctionId,
            playerId: required(fields.player, 'player'),
            franchiseId: required(fields.team, 'team'),
            amount: Number(required(fields.amount, 'amount')),
            seq,
            placedBy: fields.by && fields.by !== NO_PERSON ? fields.by : null,
            placedAt: new Date(at),
          })
          .onConflictDoNothing();
      } else if (type === 'sold' || type === 'unsold') {
        // An unsold call from before the unsold round: the player has already been brought back
        const returnedAt = type === 'unsold' ? await this.store.unsoldReturnedAt(auctionId) : null;
        if (returnedAt !== null && seq <= returnedAt) return;
        await applyResult(tx, orgId, auctionId, {
          type,
          playerId: required(fields.player, 'player'),
          franchiseId: fields.team || null,
          price: type === 'sold' ? Number(required(fields.amount, 'amount')) : null,
        });
      } else if (type === 'undo') {
        const sold = Boolean(fields.team);
        await revertResult(tx, orgId, auctionId, {
          type: sold ? 'sold' : 'unsold',
          playerId: required(fields.player, 'player'),
          franchiseId: fields.team || null,
          price: sold ? Number(fields.amount) : null,
        });
      }
    });
  }
}

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`missing ${name}`);
  return value;
}

// Stream IDs are "millis-counter"
function compareIds(a: string, b: string): number {
  const [am = 0, an = 0] = a.split('-').map(Number);
  const [bm = 0, bn = 0] = b.split('-').map(Number);
  return am - bm || an - bn;
}
