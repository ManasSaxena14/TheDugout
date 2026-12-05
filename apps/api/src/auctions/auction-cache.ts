import { Injectable, Logger } from '@nestjs/common';
import type { AuctionDetail } from '@leagueforge/shared';
import { RedisService } from '../redis/redis.service.js';

const TTL_SECONDS = 300;

// Cache-aside for the auction overview, which joins franchises, ledger balances and pool counts.
// Each auction has a generation counter that every write bumps. Readers fill the key for the
// generation they started with, so a slow reader can never store a stale overview under the
// current generation. Redis being down only costs the cache, never the request.
@Injectable()
export class AuctionCache {
  private readonly logger = new Logger(AuctionCache.name);

  constructor(private readonly redis: RedisService) {}

  async getOrLoad(
    orgId: string,
    auctionId: string,
    load: () => Promise<AuctionDetail>,
  ): Promise<AuctionDetail> {
    const base = `org:${orgId}:auction:${auctionId}`;
    let generation: string;
    try {
      generation = (await this.redis.client.get(`${base}:gen`)) ?? '0';
      const hit = await this.redis.client.get(`${base}:${generation}`);
      if (hit) return JSON.parse(hit) as AuctionDetail;
    } catch (error) {
      this.logger.warn(`Auction cache unavailable: ${(error as Error).message}`);
      return load();
    }

    const detail = await load();
    try {
      await this.redis.client.set(
        `${base}:${generation}`,
        JSON.stringify(detail),
        'EX',
        TTL_SECONDS,
      );
    } catch {
      // Serving the fresh value matters more than storing it
    }
    return detail;
  }

  // Called after a write commits
  async invalidate(orgId: string, auctionId: string): Promise<void> {
    const key = `org:${orgId}:auction:${auctionId}:gen`;
    try {
      await this.redis.client
        .multi()
        .incr(key)
        .expire(key, 24 * 3600)
        .exec();
    } catch (error) {
      this.logger.warn(`Could not invalidate auction cache: ${(error as Error).message}`);
    }
  }
}
