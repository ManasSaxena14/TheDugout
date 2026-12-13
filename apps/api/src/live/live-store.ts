import { Injectable } from '@nestjs/common';
import type {
  AuctionFormat,
  IncrementBand,
  LiveLot,
  LivePhase,
  LiveResult,
  LiveSettings,
  LiveSnapshot,
  LiveTeam,
  PauseReason,
} from '@thedugout/shared';
import type { Redis } from 'ioredis';
import { Subject } from 'rxjs';
import { RedisService } from '../redis/redis.service.js';
import { BID, CLOSE, END, OPEN, PAUSE, SEAL, UNDO } from './lua-scripts.js';

const DEADLINES = 'live:deadlines';
const NEXT = 'live:next';
const ACTIVE = 'live:active';
const GROUP = 'persist';
const keys = (auctionId: string) => {
  const base = `live:{${auctionId}}`;
  return {
    live: base,
    teams: `${base}:teams`,
    events: `${base}:events`,
    dead: `${base}:dead`,
    retries: `${base}:retries`,
    sealed: `${base}:sealed`,
    proxy: `${base}:proxy`,
    runners: `${base}:runners`,
    owners: `${base}:owners`,
    bots: `${base}:bots`,
    base,
  };
};

export interface BotRoom {
  teams: string[];
  squadMin: number;
  floor: number;
}

// Who a bot's bid is placed by: nobody, so it is stored without a person
export const NO_PERSON = '00000000-0000-0000-0000-000000000000';

type LotDetails = Omit<LiveLot, 'price' | 'leaderId' | 'deadline' | 'remainingMs'>;

export interface BidOutcome {
  ok: boolean;
  code?: string;
  seq: number;
  price: number;
  leader?: string;
  deadline?: number;
  now?: number;
  playerId?: string;
}

export interface StreamEntry {
  id: string;
  fields: Record<string, string>;
}

type RawEntry = [string, string[] | null];
interface StreamCommands {
  xgroup(...args: string[]): Promise<unknown>;
  xreadgroup(...args: (string | number)[]): Promise<[string, RawEntry[]][] | null>;
  xautoclaim(...args: (string | number)[]): Promise<[string, RawEntry[], string[]?]>;
  xack(key: string, group: string, ...ids: string[]): Promise<number>;
  xdel(key: string, ...ids: string[]): Promise<number>;
  xpending(key: string, group: string): Promise<[number, ...unknown[]]>;
  xlen(key: string): Promise<number>;
}

const toEntries = (raw: RawEntry[] | undefined): StreamEntry[] =>
  (raw ?? [])
    .filter((entry): entry is [string, string[]] => Array.isArray(entry[1]))
    .map(([id, flat]) => {
      const fields: Record<string, string> = {};
      for (let i = 0; i + 1 < flat.length; i += 2) fields[flat[i]!] = flat[i + 1]!;
      return { id, fields };
    });

interface Scripts {
  liveBid(...args: (string | number)[]): Promise<string>;
  liveOpen(...args: (string | number)[]): Promise<string>;
  liveClose(...args: (string | number)[]): Promise<string | null>;
  livePause(...args: (string | number)[]): Promise<number | null>;
  liveEnd(...args: (string | number)[]): Promise<number | null>;
  liveUndo(...args: (string | number)[]): Promise<string | null>;
  liveSeal(...args: (string | number)[]): Promise<string>;
}

export interface SealOutcome extends BidOutcome {
  count?: number;
}

// An auto-bid ceiling, and who set it (recorded as the bidder on the bids it places)
export interface Proxy {
  team: string;
  max: number;
  userId: string;
}

export interface LoadInput {
  orgId: string;
  squadMin: number;
  // The lowest base price among players still to be sold; see BidRules in the shared package
  floor: number;
  squadMax: number;
  overseasMax: number;
  // Football: every team also has a place kept for its manager
  managers?: boolean;
  // The room's own time per bid; null keeps the server default
  bidMs?: number | null;
  // The pace and visibility in force, with the server's defaults filled in
  settings: LiveSettings;
  increments: IncrementBand[];
  teams: Record<string, LiveTeam>;
  lastLot: number;
  // Players not yet through the hammer; kept in step by the close and undo scripts
  remainingLots: number;
  format: AuctionFormat;
  // Rebuilt from the event log: where the sequence stands, and the lot that was open, if any.
  // An open lot comes back paused, and the auctioneer confirms before play resumes.
  seq?: number;
  lastResult?: LiveResult | null;
  lot?: {
    details: LotDetails;
    price: number;
    leaderId: string | null;
    remainingMs: number;
    sealed?: Record<string, { amount: number; seq: number }>;
  } | null;
}

// The live state of every running auction, held in Redis and changed only through the scripts
@Injectable()
export class LiveStore {
  private readonly redis: Redis & Scripts;
  private readonly stream: StreamCommands;
  // Fires after this node changes a room: 'event' when a clock starts or an event is added,
  // 'presence' when someone checks in. The hammer and the persistence worker sleep while nothing
  // is happening and wake on it; the persistence worker only cares about events.
  readonly changes = new Subject<'event' | 'presence'>();

  constructor(redisService: RedisService) {
    const client = redisService.client;
    client.defineCommand('liveUndo', { numberOfKeys: 3, lua: UNDO });
    client.defineCommand('liveBid', { numberOfKeys: 5, lua: BID });
    client.defineCommand('liveOpen', { numberOfKeys: 5, lua: OPEN });
    client.defineCommand('liveClose', { numberOfKeys: 6, lua: CLOSE });
    client.defineCommand('livePause', { numberOfKeys: 3, lua: PAUSE });
    client.defineCommand('liveEnd', { numberOfKeys: 3, lua: END });
    client.defineCommand('liveSeal', { numberOfKeys: 5, lua: SEAL });
    this.redis = client as Redis & Scripts;
    this.stream = client as unknown as StreamCommands;
  }

  private changed(kind: 'event' | 'presence' = 'event'): void {
    this.changes.next(kind);
  }

  // Only one request rebuilds a room; the rest wait for it, so a rebuild can never overwrite a lot
  // another request has just opened
  async withLoadLock(auctionId: string, fn: () => Promise<void>): Promise<void> {
    const key = `${keys(auctionId).base}:loading`;
    const token = Math.random().toString(36).slice(2);
    for (let waited = 0; waited < 5000; waited += 50) {
      if (await this.exists(auctionId)) return;
      if ((await this.redis.set(key, token, 'PX', 10_000, 'NX')) === 'OK') {
        try {
          if (!(await this.exists(auctionId))) await fn();
        } finally {
          if ((await this.redis.get(key)) === token) await this.redis.del(key);
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Timed out waiting for the auction to load');
  }

  async exists(auctionId: string): Promise<boolean> {
    return (await this.redis.exists(keys(auctionId).live)) === 1;
  }

  async orgOf(auctionId: string): Promise<string | null> {
    return this.redis.hget(keys(auctionId).live, 'orgId');
  }

  async load(auctionId: string, input: LoadInput): Promise<void> {
    const k = keys(auctionId);
    const teamFields: Record<string, number> = {};
    for (const [id, team] of Object.entries(input.teams)) {
      teamFields[`p:${id}`] = team.purse;
      teamFields[`s:${id}`] = team.squad;
      teamFields[`o:${id}`] = team.overseas;
      teamFields[`c:${id}`] = team.coaches;
    }
    const transaction = this.redis
      .multi()
      .del(k.live, k.teams, k.sealed, k.proxy, k.runners, k.owners, k.bots)
      .hset(k.live, {
        format: input.format,
        phase: input.lot ? 'paused' : 'idle',
        seq: input.seq ?? 0,
        orgId: input.orgId,
        squadMin: input.squadMin,
        floor: input.floor,
        squadMax: input.squadMax,
        overseasMax: input.overseasMax,
        managers: input.managers ? '1' : '0',
        bidMs: input.bidMs ?? '',
        settings: JSON.stringify(input.settings),
        increments: JSON.stringify(input.increments),
        lastLot: input.lastLot,
        remainingLots: input.remainingLots,
        lot: input.lot ? JSON.stringify(input.lot.details) : '',
        playerId: input.lot?.details.playerId ?? '',
        base: input.lot?.details.basePrice ?? '',
        price: input.lot?.price ?? '',
        leader: input.lot?.leaderId ?? '',
        overseas: input.lot?.details.overseas ? '1' : '0',
        coach: input.lot?.details.role === 'coach' ? '1' : '0',
        deadline: '',
        remaining: input.lot?.remainingMs ?? '',
        recovered: input.lot ? '1' : '',
        lastResult: input.lastResult ? JSON.stringify(input.lastResult) : '',
        sealedCount: Object.keys(input.lot?.sealed ?? {}).length,
      });
    if (Object.keys(teamFields).length > 0) transaction.hset(k.teams, teamFields);
    const sealed = Object.entries(input.lot?.sealed ?? {});
    if (sealed.length > 0) {
      transaction.hset(
        k.sealed,
        Object.fromEntries(sealed.map(([team, bid]) => [team, `${bid.amount}:${bid.seq}`])),
      );
    }
    transaction.zrem(DEADLINES, auctionId).zrem(NEXT, auctionId).sadd(ACTIVE, auctionId);
    await transaction.exec();
    await this.ensureGroup(auctionId);
    this.changed();
  }

  // A room that was already running when the event log arrived has no consumer group yet: adopt it
  async ensureActive(auctionId: string): Promise<void> {
    if ((await this.redis.sismember(ACTIVE, auctionId)) === 1) return;
    await this.ensureGroup(auctionId);
    await this.redis.sadd(ACTIVE, auctionId);
    this.changed();
  }

  async ensureGroup(auctionId: string): Promise<void> {
    try {
      await this.stream.xgroup('CREATE', keys(auctionId).events, GROUP, '0', 'MKSTREAM');
    } catch (error) {
      if (!String((error as Error).message).includes('BUSYGROUP')) throw error;
    }
  }

  // The count of players still to come, or null for a room loaded before it was kept here
  async remainingLots(auctionId: string): Promise<number | null> {
    const value = await this.redis.hget(keys(auctionId).live, 'remainingLots');
    return value === null ? null : Number(value);
  }

  async setRemainingLots(auctionId: string, count: number): Promise<void> {
    await this.redis.hsetnx(keys(auctionId).live, 'remainingLots', count);
  }

  // Unsold players brought back for another round
  async addRemainingLots(auctionId: string, count: number): Promise<void> {
    await this.redis.hincrby(keys(auctionId).live, 'remainingLots', count);
  }

  async snapshot(auctionId: string, fallbackRemaining = 0): Promise<LiveSnapshot | null> {
    const k = keys(auctionId);
    const [[, live], [, teams], [, time], [, nextAt]] = (await this.redis
      .multi()
      .hgetall(k.live)
      .hgetall(k.teams)
      .time()
      .zscore(NEXT, auctionId)
      .exec()) as [
      [null, Record<string, string>],
      [null, Record<string, string>],
      [null, string[]],
      [null, string | null],
    ];
    if (!live.phase) return null;

    const teamMap: Record<string, LiveTeam> = {};
    for (const [field, value] of Object.entries(teams)) {
      const [kind, id] = [field.slice(0, 1), field.slice(2)];
      const team = (teamMap[id] ??= { purse: 0, squad: 0, overseas: 0, coaches: 0 });
      if (kind === 'p') team.purse = Number(value);
      if (kind === 's') team.squad = Number(value);
      if (kind === 'o') team.overseas = Number(value);
      if (kind === 'c') team.coaches = Number(value);
    }

    const details = live.lot ? (JSON.parse(live.lot) as LotDetails) : null;
    const lot: LiveLot | null = details
      ? {
          ...details,
          price: Number(live.price),
          leaderId: live.leader || null,
          deadline: live.deadline ? Number(live.deadline) : null,
          remainingMs: live.remaining ? Number(live.remaining) : null,
          ...(live.format === 'sealed' ? { sealedCount: Number(live.sealedCount ?? 0) } : {}),
        }
      : null;

    return {
      auctionId,
      phase: live.phase as LivePhase,
      seq: Number(live.seq),
      now: Number(time[0]) * 1000 + Math.floor(Number(time[1]) / 1000),
      lot,
      teams: teamMap,
      lastResult: live.lastResult ? (JSON.parse(live.lastResult) as LiveResult) : null,
      remainingLots: live.remainingLots ? Number(live.remainingLots) : fallbackRemaining,
      format: live.format === 'sealed' ? 'sealed' : 'open',
      nextLotAt: nextAt === null ? null : Number(nextAt),
      pausedBy:
        live.phase === 'paused' &&
        (live.pausedBy === 'host' || live.pausedBy === 'host-away' || live.pausedBy === 'team-away')
          ? live.pausedBy
          : live.phase === 'idle' && live.awayHold === '1'
            ? 'host-away'
            : null,
      held: live.held === '1' || live.awayHold === '1',
      recovered: live.recovered === '1' && live.phase === 'paused',
      settings: JSON.parse(live.settings ?? 'null') as LiveSettings,
      floor: Number(live.floor ?? 0),
    };
  }

  async settings(auctionId: string): Promise<LiveSettings | null> {
    const raw = await this.redis.hget(keys(auctionId).live, 'settings');
    return raw ? (JSON.parse(raw) as LiveSettings) : null;
  }

  // Takes effect at once: the next bid gets the new clock, the next player the new opening clock
  async setSettings(auctionId: string, settings: LiveSettings): Promise<void> {
    await this.redis.hset(keys(auctionId).live, {
      settings: JSON.stringify(settings),
      bidMs: settings.bidSeconds * 1000,
    });
  }

  async undo(auctionId: string): Promise<LiveResult | null> {
    const k = keys(auctionId);
    const reply = await this.redis.liveUndo(k.live, k.teams, k.events);
    this.changed();
    return reply ? (JSON.parse(reply) as LiveResult) : null;
  }

  // --- the event stream, read by the persistence worker ------------------------------------------

  // The teams the server bids for, with what it needs to bid sensibly: the smallest squad each
  // must finish with and the cheapest player left, which is what a remaining slot costs at least
  async setBots(auctionId: string, bots: BotRoom): Promise<void> {
    const k = keys(auctionId);
    if (bots.teams.length === 0) {
      await this.redis.del(k.bots);
      return;
    }
    await this.redis.hset(k.bots, {
      teams: JSON.stringify(bots.teams),
      squadMin: bots.squadMin,
      floor: bots.floor,
    });
  }

  // The cheapest player left only goes up as the pool empties, so it is kept current after sales
  async setFloor(auctionId: string, floor: number): Promise<void> {
    await this.redis.hset(keys(auctionId).live, 'floor', floor);
  }

  async limits(auctionId: string): Promise<{ squadMax: number; overseasMax: number }> {
    const [squadMax, overseasMax] = await this.redis.hmget(
      keys(auctionId).live,
      'squadMax',
      'overseasMax',
    );
    return { squadMax: Number(squadMax ?? 0), overseasMax: Number(overseasMax ?? 0) };
  }

  async bots(auctionId: string): Promise<BotRoom | null> {
    const raw = await this.redis.hgetall(keys(auctionId).bots);
    if (!raw.teams) return null;
    return {
      teams: JSON.parse(raw.teams) as string[],
      squadMin: Number(raw.squadMin ?? 0),
      floor: Number(raw.floor ?? 0),
    };
  }

  activeAuctions(): Promise<string[]> {
    return this.redis.smembers(ACTIVE);
  }

  async deactivate(auctionId: string): Promise<void> {
    await this.redis.srem(ACTIVE, auctionId);
  }

  async phaseOf(auctionId: string): Promise<string | null> {
    return this.redis.hget(keys(auctionId).live, 'phase');
  }

  // Only one node drains an auction at a time, so its events are applied in order
  async acquireDrain(auctionId: string, token: string, ttlMs: number): Promise<boolean> {
    return (
      (await this.redis.set(`${keys(auctionId).base}:drain`, token, 'PX', ttlMs, 'NX')) === 'OK'
    );
  }

  async releaseDrain(auctionId: string, token: string): Promise<void> {
    const key = `${keys(auctionId).base}:drain`;
    if ((await this.redis.get(key)) === token) await this.redis.del(key);
  }

  async claimStale(
    auctionId: string,
    consumer: string,
    minIdleMs: number,
    count: number,
  ): Promise<StreamEntry[]> {
    const [, entries] = await this.stream.xautoclaim(
      keys(auctionId).events,
      GROUP,
      consumer,
      minIdleMs,
      '0',
      'COUNT',
      count,
    );
    return toEntries(entries);
  }

  async readNew(auctionId: string, consumer: string, count: number): Promise<StreamEntry[]> {
    const reply = await this.stream.xreadgroup(
      'GROUP',
      GROUP,
      consumer,
      'COUNT',
      count,
      'STREAMS',
      keys(auctionId).events,
      '>',
    );
    return toEntries(reply?.[0]?.[1]);
  }

  // Persisted: acknowledge and drop from the stream, which only holds what is not yet in PostgreSQL
  async finish(auctionId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const k = keys(auctionId);
    await this.stream.xack(k.events, GROUP, ...ids);
    await this.stream.xdel(k.events, ...ids);
    await this.redis.hdel(k.retries, ...ids);
  }

  async recordFailure(auctionId: string, id: string): Promise<number> {
    return this.redis.hincrby(keys(auctionId).retries, id, 1);
  }

  // After too many failures an entry moves to the dead-letter stream so it cannot block the rest
  async deadLetter(auctionId: string, entry: StreamEntry, reason: string): Promise<void> {
    const k = keys(auctionId);
    await this.redis.xadd(
      k.dead,
      '*',
      'id',
      entry.id,
      'reason',
      reason.slice(0, 300),
      ...flat(entry.fields),
    );
    await this.finish(auctionId, [entry.id]);
  }

  async deadLetterCount(auctionId: string): Promise<number> {
    return this.stream.xlen(keys(auctionId).dead);
  }

  async pendingCount(auctionId: string): Promise<number> {
    const [pending] = await this.stream.xpending(keys(auctionId).events, GROUP);
    return Number(pending);
  }

  async streamLength(auctionId: string): Promise<number> {
    return this.stream.xlen(keys(auctionId).events);
  }

  // Redis time, which every deadline is measured in
  async now(): Promise<number> {
    const [seconds, micros] = await this.redis.time();
    return Number(seconds) * 1000 + Math.floor(Number(micros) / 1000);
  }

  async lastLot(auctionId: string): Promise<number> {
    return Number((await this.redis.hget(keys(auctionId).live, 'lastLot')) ?? 0);
  }

  async bid(
    auctionId: string,
    franchiseId: string,
    amount: number,
    requestId: string,
    placedBy: string,
    extendMs: number,
    playerId = '',
  ): Promise<BidOutcome> {
    const k = keys(auctionId);
    const reply = await this.redis.liveBid(
      k.live,
      k.teams,
      `${k.base}:req:${requestId}`,
      k.events,
      DEADLINES,
      franchiseId,
      amount,
      auctionId,
      extendMs,
      placedBy,
      playerId,
    );
    this.changed();
    return JSON.parse(reply) as BidOutcome;
  }

  async seal(
    auctionId: string,
    franchiseId: string,
    amount: number,
    requestId: string,
    placedBy: string,
  ): Promise<SealOutcome> {
    const k = keys(auctionId);
    const reply = await this.redis.liveSeal(
      k.live,
      k.teams,
      `${k.base}:req:${requestId}`,
      k.events,
      k.sealed,
      franchiseId,
      amount,
      placedBy,
    );
    this.changed();
    return JSON.parse(reply) as SealOutcome;
  }

  async formatOf(auctionId: string): Promise<AuctionFormat> {
    return (await this.redis.hget(keys(auctionId).live, 'format')) === 'sealed' ? 'sealed' : 'open';
  }

  // The state an auto-bid needs to decide its next move, read in one round trip
  async lotState(auctionId: string): Promise<{
    phase: string;
    playerId: string;
    price: number;
    leader: string;
    increments: IncrementBand[];
  } | null> {
    const [phase, playerId, price, leader, increments] = await this.redis.hmget(
      keys(auctionId).live,
      'phase',
      'playerId',
      'price',
      'leader',
      'increments',
    );
    if (!phase || !playerId) return null;
    return {
      phase,
      playerId,
      price: Number(price),
      leader: leader ?? '',
      increments: JSON.parse(increments ?? '[]') as IncrementBand[],
    };
  }

  // Ceilings are kept only while their lot is open: opening and closing a lot clears them
  async setProxy(auctionId: string, playerId: string, proxy: Proxy | { team: string; max: null }) {
    const k = keys(auctionId);
    if (proxy.max === null) {
      await this.redis.hdel(k.proxy, proxy.team);
      return true;
    }
    // Only for the lot that is open now, so a late request cannot arm the next lot
    const current = await this.redis.hget(k.live, 'playerId');
    if (current !== playerId) return false;
    await this.redis.hset(k.proxy, proxy.team, `${proxy.max}:${proxy.userId}`);
    return true;
  }

  async proxies(auctionId: string): Promise<Proxy[]> {
    const raw = await this.redis.hgetall(keys(auctionId).proxy);
    return Object.entries(raw).map(([team, value]) => {
      const [max, userId] = value.split(':');
      return { team, max: Number(max), userId: userId ?? '' };
    });
  }

  async proxyOf(auctionId: string, team: string): Promise<number | null> {
    const value = await this.redis.hget(keys(auctionId).proxy, team);
    return value ? Number(value.split(':')[0]) : null;
  }

  async open(auctionId: string, lot: LotDetails, openMs: number): Promise<number | null> {
    const k = keys(auctionId);
    const reply = JSON.parse(
      await this.redis.liveOpen(
        k.live,
        k.events,
        DEADLINES,
        k.sealed,
        k.proxy,
        auctionId,
        JSON.stringify(lot),
        lot.playerId,
        lot.basePrice,
        lot.overseas ? 1 : 0,
        openMs,
        lot.role === 'coach' ? 1 : 0,
      ),
    ) as { ok: boolean; seq?: number };
    if (!reply.ok) return null;
    await this.redis.hset(k.live, 'lastLot', lot.lot);
    this.changed();
    return reply.seq ?? null;
  }

  async close(
    auctionId: string,
    options: { force: boolean; unsold?: boolean },
  ): Promise<LiveResult | null> {
    const k = keys(auctionId);
    const reply = await this.redis.liveClose(
      k.live,
      k.teams,
      k.events,
      DEADLINES,
      k.sealed,
      k.proxy,
      auctionId,
      options.force ? 1 : 0,
      options.unsold ? 'unsold' : '',
    );
    this.changed();
    return reply ? (JSON.parse(reply) as LiveResult) : null;
  }

  async pause(
    auctionId: string,
    action: 'pause' | 'resume',
    reason: PauseReason = 'host',
  ): Promise<boolean> {
    const k = keys(auctionId);
    const changed =
      (await this.redis.livePause(k.live, k.events, DEADLINES, auctionId, action, reason)) !== null;
    if (changed) this.changed();
    return changed;
  }

  async pausedBy(auctionId: string): Promise<PauseReason | null> {
    const [phase, reason] = await this.redis.hmget(keys(auctionId).live, 'phase', 'pausedBy');
    return phase === 'paused' &&
      (reason === 'host' || reason === 'host-away' || reason === 'team-away')
      ? reason
      : null;
  }

  // --- the flow between lots -----------------------------------------------------------------

  async scheduleNext(auctionId: string, at: number): Promise<void> {
    await this.redis.zadd(NEXT, at, auctionId);
    this.changed();
  }

  // Returns true when a next player was waiting to come up
  async cancelNext(auctionId: string): Promise<boolean> {
    return (await this.redis.zrem(NEXT, auctionId)) === 1;
  }

  async nextDue(now: number): Promise<string[]> {
    return this.redis.zrangebyscore(NEXT, 0, now, 'LIMIT', 0, 50);
  }

  // Several nodes see the same due room; removing it from the schedule decides which one opens it
  async claimNext(auctionId: string): Promise<boolean> {
    return (await this.redis.zrem(NEXT, auctionId)) === 1;
  }

  async setHeld(auctionId: string, held: boolean): Promise<void> {
    await this.redis.hset(keys(auctionId).live, 'held', held ? '1' : '');
  }

  async isHeld(auctionId: string): Promise<boolean> {
    return (await this.redis.hget(keys(auctionId).live, 'held')) === '1';
  }

  // --- the auctioneer's presence -------------------------------------------------------------

  async markRunner(auctionId: string, userId: string, at: number): Promise<void> {
    await this.redis.hset(keys(auctionId).runners, userId, at);
    this.changed('presence');
  }

  // When the room last heard from anyone running it; null if no auctioneer has checked in since
  // the room was loaded, as after a restart, so nothing pauses for someone who was never here
  async runnerLastSeen(auctionId: string): Promise<number | null> {
    const seen = Object.values(await this.redis.hgetall(keys(auctionId).runners)).map(Number);
    return seen.length > 0 ? Math.max(...seen) : null;
  }

  // --- the bidders' presence -----------------------------------------------------------------

  // A team's owner has the room open, as of this moment on the room's clock
  async markOwner(auctionId: string, franchiseId: string, at: number): Promise<void> {
    await this.redis.hset(keys(auctionId).owners, franchiseId, at);
    this.changed('presence');
  }

  // When each team's owner last checked in. A team nobody has checked in for since the room was
  // loaded is absent, so nothing waits for someone who was never here.
  async ownersLastSeen(auctionId: string): Promise<Record<string, number>> {
    const all = await this.redis.hgetall(keys(auctionId).owners);
    return Object.fromEntries(Object.entries(all).map(([team, at]) => [team, Number(at)]));
  }

  // An owner who stayed away too long no longer holds the room up; they count again the moment
  // they check in
  async forgetOwner(auctionId: string, franchiseId: string): Promise<void> {
    await this.redis.hdel(keys(auctionId).owners, franchiseId);
  }

  async phaseAndFlow(auctionId: string): Promise<{
    phase: string | null;
    held: boolean;
    awayHold: boolean;
  }> {
    const [phase, held, awayHold] = await this.redis.hmget(
      keys(auctionId).live,
      'phase',
      'held',
      'awayHold',
    );
    return { phase: phase ?? null, held: held === '1', awayHold: awayHold === '1' };
  }

  // Whether the room has already brought its unsold players back for their second chance
  async unsoldReturned(auctionId: string): Promise<boolean> {
    return (await this.unsoldReturnedAt(auctionId)) !== null;
  }

  // The sequence number the room had reached when the unsold players came back. An unsold call
  // from before then that the event writer has not caught up with must not mark them unsold again.
  async unsoldReturnedAt(auctionId: string): Promise<number | null> {
    const value = await this.redis.hget(keys(auctionId).live, 'unsoldRound');
    return value ? Number(value) : null;
  }

  async markUnsoldReturned(auctionId: string): Promise<void> {
    const k = keys(auctionId).live;
    await this.redis.hset(k, 'unsoldRound', String(Number((await this.redis.hget(k, 'seq')) ?? 0)));
  }

  async clearUnsoldReturned(auctionId: string): Promise<void> {
    await this.redis.hdel(keys(auctionId).live, 'unsoldRound');
  }

  async setAwayHold(auctionId: string, on: boolean): Promise<void> {
    await this.redis.hset(keys(auctionId).live, 'awayHold', on ? '1' : '');
  }

  async end(auctionId: string): Promise<boolean> {
    const k = keys(auctionId);
    const ended = (await this.redis.liveEnd(k.live, k.events, DEADLINES, auctionId)) !== null;
    if (ended) this.changed();
    return ended;
  }

  // In one round trip: the rooms whose lot is due to close and whose next player is due to come
  // up, and whether any clock is running at all, which decides how often the hammer looks again
  async timers(now: number): Promise<{ due: string[]; next: string[]; running: boolean }> {
    const replies = await this.redis
      .pipeline()
      .zrangebyscore(DEADLINES, 0, now, 'LIMIT', 0, 50)
      .zrangebyscore(NEXT, 0, now, 'LIMIT', 0, 50)
      .zcard(DEADLINES)
      .zcard(NEXT)
      .exec();
    const value = (index: number) => {
      const [error, result] = replies?.[index] ?? [new Error('No reply')];
      if (error) throw error;
      return result;
    };
    return {
      due: value(0) as string[],
      next: value(1) as string[],
      running: (value(2) as number) + (value(3) as number) > 0,
    };
  }

  // Auctions whose open lot is due to close, by this node's clock; the close script re-checks
  // against Redis time, so an early guess here is harmless
  async due(now: number): Promise<string[]> {
    return this.redis.zrangebyscore(DEADLINES, 0, now, 'LIMIT', 0, 50);
  }
}

const flat = (fields: Record<string, string>) => Object.entries(fields).flat();
