import { auctionOrder, type Sport } from '@leagueforge/shared';
import { and, eq, isNotNull, ne, sql } from 'drizzle-orm';
import type { Transaction } from '../database/database.service.js';
import { players } from '../database/schema.js';

// Lots far above any real one, so renumbering never collides with the unique lot per auction
const PARK = 1_000_000;

// Puts an auction's pool into the running order of a real auction (marquee sets, then the kinds
// of player in rotation) and names each set. Only for a pool nobody has bid on yet.
export async function arrangeLots(tx: Transaction, auctionId: string, sport: Sport): Promise<void> {
  const pool = await tx
    .select({
      id: players.id,
      role: players.role,
      rating: players.rating,
      style: players.style,
      basePrice: players.basePrice,
    })
    .from(players)
    .where(eq(players.auctionId, auctionId));
  if (pool.length === 0) return;
  const placements = auctionOrder(pool, sport);

  await tx
    .update(players)
    .set({ lot: sql`${players.lot} + ${PARK}` })
    .where(eq(players.auctionId, auctionId));
  for (let start = 0; start < placements.length; start += 500) {
    const values = sql.join(
      placements
        .slice(start, start + 500)
        .map((place) => sql`(${place.id}::uuid, ${place.lot}::int, ${place.setName}::text)`),
      sql`, `,
    );
    await tx.execute(sql`
      UPDATE players AS p SET lot = v.lot, set_name = v.set_name, updated_at = now()
      FROM (VALUES ${values}) AS v(id, lot, set_name)
      WHERE p.id = v.id AND p.auction_id = ${auctionId}
    `);
  }
}

// The order is set again at the start only while every player is still to come, and never over
// sets an organiser named themselves in an auction of their own
export async function shouldArrange(
  tx: Transaction,
  auctionId: string,
  fromPreset: boolean,
): Promise<boolean> {
  const [touched] = await tx
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.auctionId, auctionId), ne(players.status, 'available')))
    .limit(1);
  if (touched) return false;
  if (fromPreset) return true;
  const [named] = await tx
    .select({ id: players.id })
    .from(players)
    .where(and(eq(players.auctionId, auctionId), isNotNull(players.setName)))
    .limit(1);
  return !named;
}
