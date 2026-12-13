import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { BotService } from './bots.js';
import { LiveStore } from './live-store.js';
import { LiveService } from './live.service.js';

// While a lot's clock or the pause before the next player is running
const TICK_MS = 100;
// The auctioneer's presence is checked less often than the hammer; it is measured in seconds
const WATCH_EVERY = 5;
// Bots answer within a couple of hundred milliseconds of their thinking time being up
const BOTS_EVERY = 2;
// No clock running, but someone is in a room: presence still pauses and resumes it
const WATCH_MS = 1000;
// Nobody in any room. Redis and the database are billed by the traffic they carry, so an empty
// server only looks now and then; anything this node does to a room wakes it straight away.
const IDLE_MS = 15_000;
// Someone counts as in the room while they checked in this recently; after this long the room
// carries on without them anyway
const PRESENT_MS = 120_000;

// Brings the hammer down when a lot's clock runs out, brings the next player up when the pause
// between lots is over, lets bot teams bid, and watches that someone running each room is still
// there. Every API node runs this: closing is atomic and opening is claimed, so when two nodes
// reach the same room only one acts.
@Injectable()
export class HammerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(HammerService.name);
  private timer: NodeJS.Timeout | null = null;
  private changes: Subscription | null = null;
  private running = false;
  private stopped = false;
  private delay = 0;
  private ticks = 0;

  constructor(
    private readonly store: LiveStore,
    private readonly live: LiveService,
    private readonly bots: BotService,
  ) {}

  onApplicationBootstrap(): void {
    this.changes = this.store.changes.subscribe(() => this.wake());
    this.schedule(0);
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    this.changes?.unsubscribe();
    if (this.timer) clearTimeout(this.timer);
  }

  // Something happened in a room: look again soon, unless the next look is already that soon
  private wake(): void {
    if (this.delay > TICK_MS) this.schedule(TICK_MS);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.delay = ms;
    this.timer = setTimeout(() => void this.loop(), ms);
    this.timer.unref();
  }

  private async loop(): Promise<void> {
    this.timer = null;
    this.delay = Number.POSITIVE_INFINITY;
    const next = await this.tick();
    // A wake that came in during the tick has already set a sooner look
    if (this.timer === null) this.schedule(next);
  }

  // Does one round and returns how long to wait before the next one
  async tick(): Promise<number> {
    if (this.running) return TICK_MS;
    this.running = true;
    try {
      const now = Date.now();
      const { due, next, running } = await this.store.timers(now);
      await Promise.all(due.map((auctionId) => this.live.closeDue(auctionId)));
      await Promise.all(next.map((auctionId) => this.live.autoNext(auctionId)));

      if (running) {
        const tick = ++this.ticks;
        if (tick % BOTS_EVERY === 0 || tick % WATCH_EVERY === 0) {
          const rooms = await this.store.activeAuctions();
          if (tick % BOTS_EVERY === 0) {
            await Promise.all(rooms.map((auctionId) => this.bots.tick(auctionId)));
          }
          if (tick % WATCH_EVERY === 0) await this.watch(rooms);
        }
        return TICK_MS;
      }

      const rooms = await this.store.activeAuctions();
      if (rooms.length === 0) return IDLE_MS;
      const serverNow = await this.watch(rooms);
      return (await this.anyonePresent(rooms, serverNow)) ? WATCH_MS : IDLE_MS;
    } catch (error) {
      this.logger.warn(`Hammer tick failed: ${(error as Error).message}`);
      return WATCH_MS;
    } finally {
      this.running = false;
    }
  }

  private async watch(rooms: string[]): Promise<number> {
    const serverNow = await this.store.now();
    await Promise.all(rooms.map((auctionId) => this.live.watchHost(auctionId, serverNow)));
    return serverNow;
  }

  private async anyonePresent(rooms: string[], now: number): Promise<boolean> {
    for (const auctionId of rooms) {
      const runner = await this.store.runnerLastSeen(auctionId);
      if (runner !== null && now - runner <= PRESENT_MS) return true;
      const owners = Object.values(await this.store.ownersLastSeen(auctionId));
      if (owners.some((seen) => now - seen <= PRESENT_MS)) return true;
    }
    return false;
  }
}
