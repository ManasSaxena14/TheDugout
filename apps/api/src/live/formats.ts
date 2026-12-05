import {
  type AuctionFormat,
  type BidAck,
  bidRejectionMessages,
  type BidRejection,
} from '@leagueforge/shared';
import type { LiveHub } from './live-hub.js';
import type { LiveStore } from './live-store.js';

export interface BidInput {
  auctionId: string;
  franchiseId: string;
  amount: number;
  requestId: string;
  playerId?: string | undefined;
}

// How a bid is judged and announced depends on the auction's format. Each format is one strategy
// behind the same call, so the socket gateway, rate limits and access checks stay the same.
export interface BidFormat {
  readonly id: AuctionFormat;
  place(userId: string, input: BidInput): Promise<BidAck>;
}

const rejected = (code: string): BidAck => ({
  ok: false,
  code: code as BidRejection,
  message: bidRejectionMessages[code as BidRejection],
});

// Open ascending bids: each must be exactly the next step, and every bid is shown to the room
export class OpenFormat implements BidFormat {
  readonly id = 'open';

  constructor(
    private readonly store: LiveStore,
    private readonly hub: LiveHub,
    private readonly extendMs: number,
  ) {}

  async place(userId: string, input: BidInput): Promise<BidAck> {
    const outcome = await this.store.bid(
      input.auctionId,
      input.franchiseId,
      input.amount,
      input.requestId,
      userId,
      this.extendMs,
      input.playerId ?? '',
    );
    if (!outcome.ok) return rejected(outcome.code!);
    // Everyone sees the bid first; the worker copies it from the stream into PostgreSQL
    this.hub.emit(input.auctionId, 'live:bid', {
      seq: outcome.seq,
      playerId: outcome.playerId!,
      price: outcome.price,
      leaderId: outcome.leader!,
      deadline: outcome.deadline!,
      now: outcome.now!,
    });
    return { ok: true, seq: outcome.seq, price: outcome.price };
  }
}

// Sealed bids: the room learns only that a team has bid, never how much, until the hammer falls
export class SealedFormat implements BidFormat {
  readonly id = 'sealed';

  constructor(
    private readonly store: LiveStore,
    private readonly hub: LiveHub,
  ) {}

  async place(userId: string, input: BidInput): Promise<BidAck> {
    const outcome = await this.store.seal(
      input.auctionId,
      input.franchiseId,
      input.amount,
      input.requestId,
      userId,
    );
    if (!outcome.ok) return rejected(outcome.code!);
    this.hub.emit(input.auctionId, 'live:sealed', {
      seq: outcome.seq,
      playerId: outcome.playerId!,
      count: outcome.count!,
    });
    return { ok: true, seq: outcome.seq, price: outcome.price, sealed: true };
  }
}
