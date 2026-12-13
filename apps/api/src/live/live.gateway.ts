import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-streams-adapter';
import { HttpAdapterHost } from '@nestjs/core';
import {
  type AutoBidAck,
  autoBidRequestSchema,
  type BeatAck,
  type BidAck,
  bidRejectionMessages,
  bidRequestSchema,
  can,
  type JoinAck,
  joinRequestSchema,
  LIVE_SOCKET_PATH,
  teamsInPlay,
} from '@thedugout/shared';
import { and, eq } from 'drizzle-orm';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { NeonTokenVerifier } from '../auth/neon-token.verifier.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { DatabaseService } from '../database/database.service.js';
import { Lifecycle } from '../lifecycle/lifecycle.service.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { RedisService } from '../redis/redis.service.js';
import { auctions, franchises, memberships } from '../database/schema.js';
import { UserSyncService } from '../users/user-sync.service.js';
import { LiveHub, matchesRoomOf, roomOf } from './live-hub.js';
import { LiveStore } from './live-store.js';
import { LiveService } from './live.service.js';

interface Access {
  orgId: string;
  teams: Set<string>;
  // The teams this person owns, whose absence holds the room up
  owned: Set<string>;
  canRun: boolean;
}

interface SocketData {
  userId: string;
  access: Map<string, Access>;
  recentBids: number[];
}

type LiveSocket = Socket<
  Record<string, never>,
  Record<string, never>,
  Record<string, never>,
  SocketData
>;

const BIDS_PER_SECOND = 8;

const replyWith = (ack: unknown) =>
  typeof ack === 'function' ? (ack as (body: unknown) => void) : () => undefined;

// The live channel. Commands from the auctioneer arrive over HTTP; bids arrive here, because a
// bid is latency-sensitive and the socket is already open. The handshake carries the same Neon
// Auth token as HTTP requests, and joining a room re-checks membership in the database.
//
// Several API nodes can run side by side. Room broadcasts go through a Redis stream that every
// node reads, so a bid accepted on one node reaches viewers connected to any other. Only the
// WebSocket transport is offered, which keeps each connection on one node for its whole life and
// so needs no sticky sessions at the load balancer.
@Injectable()
export class LiveGateway implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(LiveGateway.name);
  private io: Server | null = null;
  private bus: ReturnType<RedisService['connection']> | null = null;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly hub: LiveHub,
    private readonly verifier: NeonTokenVerifier,
    private readonly users: UserSyncService,
    private readonly database: DatabaseService,
    private readonly live: LiveService,
    private readonly store: LiveStore,
    private readonly redis: RedisService,
    private readonly lifecycle: Lifecycle,
    private readonly metrics: MetricsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    const httpServer = this.adapterHost.httpAdapter.getHttpServer() as HttpServer;
    this.bus = this.redis.connection('live-bus');
    const io = new Server(httpServer, {
      adapter: createAdapter(this.bus, {
        // The stream name gets the key prefix from the client; channel names do not, so they
        // carry it explicitly and separate deployments sharing one Redis stay apart
        streamName: 'live:bus',
        channelPrefix: `${this.env.REDIS_KEY_PREFIX}live:bus`,
        maxLen: 5000,
        // A read returns the moment a message arrives, so a long wait adds no delay; it only
        // saves the empty reads an idle server would otherwise send to Redis every second
        blockTimeInMs: 30_000,
      }),
      path: LIVE_SOCKET_PATH,
      serveClient: false,
      transports: ['websocket'],
      pingInterval: 10_000,
      pingTimeout: 8_000,
      maxHttpBufferSize: 16 * 1024,
      // Browsers always send Origin on a WebSocket handshake; refuse other sites outright, and
      // refuse everyone once this node is draining so the client retries against another
      allowRequest: (request, callback) => {
        const origin = request.headers.origin;
        callback(null, !this.lifecycle.isDraining && (!origin || origin === this.env.APP_ORIGIN));
      },
    });

    io.use((socket: LiveSocket, next) => {
      const token = (socket.handshake.auth as { token?: unknown }).token;
      void (async () => {
        const identity = typeof token === 'string' ? await this.verifier.verify(token) : null;
        if (!identity) return next(new Error('unauthenticated'));
        await this.users.sync(identity);
        socket.data.userId = identity.userId;
        socket.data.access = new Map();
        socket.data.recentBids = [];
        next();
      })().catch(() => next(new Error('unavailable')));
    });

    io.on('connection', (socket: LiveSocket) => {
      socket.on('join', (payload: unknown, ack: unknown) => {
        void this.join(socket, payload).then(replyWith(ack));
      });
      // Following a tournament's scores: a member of the league may listen, nothing else happens
      socket.on('watch', (payload: unknown, ack: unknown) => {
        void this.watch(socket, payload).then(replyWith(ack));
      });
      socket.on('leave', (payload: unknown) => {
        const auctionId = (payload as { auctionId?: unknown } | null)?.auctionId;
        if (typeof auctionId !== 'string') return;
        socket.data.access.delete(auctionId);
        void socket.leave(roomOf(auctionId));
      });
      socket.on('bid', (payload: unknown, ack: unknown) => {
        void this.bid(socket, payload).then(replyWith(ack));
      });
      // Every couple of seconds each screen checks in. The reply carries the server clock, which
      // keeps countdowns in step, and a missing reply tells the screen its link has gone quiet.
      // An auctioneer's check-in also tells the room they are still there.
      socket.on('beat', (payload: unknown, ack: unknown) => {
        void this.beat(socket, payload).then(replyWith(ack));
      });
      socket.on('autobid', (payload: unknown, ack: unknown) => {
        void this.autoBid(socket, payload).then(replyWith(ack));
      });
      // Lets clients estimate their offset from the clock deadlines are measured in
      socket.on('time', (ack: unknown) => {
        void this.store.now().then(replyWith(ack), () => replyWith(ack)(Date.now()));
      });
    });

    this.io = io;
    this.hub.attach(io);
    this.metrics.gaugeOnScrape(
      'dg_live_connections',
      'Open live connections on this node',
      () => io.of('/').sockets.size,
    );
    // Clients reconnect on their own after a server-side disconnect, with jitter so a node's
    // whole audience does not land on the next one in the same instant
    this.lifecycle.onDrain(() => {
      this.metrics.draining.set(1);
      const count = io.of('/').sockets.size;
      io.local.emit('live:moving');
      io.local.disconnectSockets(true);
      if (count > 0) this.logger.log(`Handed off ${count} live connections`);
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.io?.close();
    // Not quit(): it would wait for the blocked read to time out. The sockets are closed, so
    // nothing is left to send.
    this.bus?.disconnect();
  }

  private async watch(socket: LiveSocket, payload: unknown): Promise<{ ok: boolean }> {
    const parsed = joinRequestSchema.safeParse(payload);
    if (!parsed.success) return { ok: false };
    const { orgId, auctionId } = parsed.data;
    try {
      const allowed = await this.database.withTenant(
        { userId: socket.data.userId, orgId },
        async (tx) => {
          const [found] = await tx
            .select({ id: auctions.id })
            .from(auctions)
            .innerJoin(
              memberships,
              and(
                eq(memberships.organizationId, auctions.organizationId),
                eq(memberships.userId, socket.data.userId),
              ),
            )
            .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, orgId)));
          return Boolean(found);
        },
      );
      if (allowed) await socket.join(matchesRoomOf(auctionId));
      return { ok: allowed };
    } catch {
      return { ok: false };
    }
  }

  private async join(socket: LiveSocket, payload: unknown): Promise<JoinAck> {
    const parsed = joinRequestSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, message: 'Invalid request' };
    const { orgId, auctionId } = parsed.data;
    const userId = socket.data.userId;

    try {
      const found = await this.database.withTenant({ userId, orgId }, async (tx) => {
        const [membership] = await tx
          .select({ role: memberships.role })
          .from(memberships)
          .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId)));
        if (!membership) return null;
        const [auction] = await tx
          .select({ id: auctions.id })
          .from(auctions)
          .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, orgId)));
        if (!auction) return null;
        // Only the teams taking part, so nobody can bid for one left out of the room
        const teams = teamsInPlay(
          await tx
            .select({ id: franchises.id, ownerUserId: franchises.ownerUserId, bot: franchises.bot })
            .from(franchises)
            .where(eq(franchises.auctionId, auctionId)),
        ).map((team) => ({ id: team.id, owner: team.ownerUserId, bot: team.bot }));
        return { role: membership.role, teams };
      });
      if (!found) return { ok: false, message: 'Auction not found' };

      const canRun = can(found.role, 'auctions:run');
      // Those running the room can take floor bids for any team but a bot's; team owners bid for
      // their own. Owning a team is not enough on its own: someone moved to viewer keeps the team
      // on record but no longer bids. A team the person runs comes first, so the room bids for it
      // unless they pick another.
      const mine = (team: { owner: string | null }) =>
        team.owner === userId && (canRun || can(found.role, 'auctions:bid'));
      const biddable = found.teams
        .filter((team) => mine(team) || (canRun && !team.bot))
        .sort((a, b) => Number(mine(b)) - Number(mine(a)))
        .map((team) => team.id);
      const owned = found.teams.filter(mine).map((team) => team.id);
      socket.data.access.set(auctionId, {
        orgId,
        teams: new Set(biddable),
        owned: new Set(owned),
        canRun,
      });
      if (canRun) await this.live.auctioneerHere(auctionId, userId).catch(() => undefined);
      const now = await this.store.now();
      await Promise.all(owned.map((team) => this.store.markOwner(auctionId, team, now)));
      await socket.join(roomOf(auctionId));

      const snapshot = await this.live.snapshot(orgId, auctionId);
      const autoBids: Record<string, number> = {};
      for (const team of biddable) {
        const max = await this.live.autoBidOf(auctionId, team);
        if (max !== null) autoBids[team] = max;
      }
      return {
        ok: true,
        canRun,
        biddableTeamIds: biddable,
        autoBids,
        ...(snapshot ? { snapshot } : {}),
      };
    } catch (error) {
      this.logger.error(`Join failed: ${(error as Error).message}`);
      return { ok: false, message: 'Could not join the auction' };
    }
  }

  private async beat(socket: LiveSocket, payload: unknown): Promise<BeatAck> {
    const auctionId = (payload as { auctionId?: unknown } | null)?.auctionId;
    const access = typeof auctionId === 'string' ? socket.data.access.get(auctionId) : undefined;
    try {
      if (access && typeof auctionId === 'string') {
        const now = await this.store.now();
        if (access.canRun) await this.live.auctioneerHere(auctionId, socket.data.userId);
        await Promise.all(
          [...access.owned].map((team) => this.store.markOwner(auctionId, team, now)),
        );
        return { ok: true, now };
      }
      return { ok: false, now: await this.store.now() };
    } catch {
      return { ok: false, now: Date.now() };
    }
  }

  private async autoBid(socket: LiveSocket, payload: unknown): Promise<AutoBidAck> {
    const parsed = autoBidRequestSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, message: 'Invalid request' };
    const access = socket.data.access.get(parsed.data.auctionId);
    if (!access?.teams.has(parsed.data.franchiseId)) {
      return { ok: false, message: bidRejectionMessages.not_allowed };
    }
    try {
      return await this.live.setAutoBid(socket.data.userId, parsed.data);
    } catch (error) {
      this.logger.error(`Auto-bid failed: ${(error as Error).message}`);
      return { ok: false, message: 'Could not set auto-bid. Try again.' };
    }
  }

  private async bid(socket: LiveSocket, payload: unknown): Promise<BidAck> {
    const parsed = bidRequestSchema.safeParse(payload);
    if (!parsed.success) {
      return { ok: false, code: 'stale_amount', message: 'Invalid bid' };
    }
    const access = socket.data.access.get(parsed.data.auctionId);
    if (!access?.teams.has(parsed.data.franchiseId)) {
      return { ok: false, code: 'not_allowed', message: bidRejectionMessages.not_allowed };
    }

    const now = Date.now();
    const recent = socket.data.recentBids.filter((at) => now - at < 1000);
    if (recent.length >= BIDS_PER_SECOND) {
      return { ok: false, code: 'rate_limited', message: bidRejectionMessages.rate_limited };
    }
    socket.data.recentBids = [...recent, now];

    try {
      return await this.live.bid(socket.data.userId, parsed.data);
    } catch (error) {
      this.logger.error(`Bid failed: ${(error as Error).message}`);
      return { ok: false, code: 'not_open', message: 'The bid could not be placed. Try again.' };
    }
  }
}
