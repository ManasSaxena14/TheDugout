import type { LiveResult } from '@thedugout/shared';

export interface SaleRecord {
  // The highest price paid before this sale
  previous: number;
}

// Whether a sale beats every price paid before it in this auction. The first sale is not called
// a record: there was nothing to beat. The sale itself is left out of the comparison, so it does
// not matter whether the report has caught up with it yet.
export function saleRecord(
  result: LiveResult,
  topBuys: readonly { id: string; price: number | null }[] | undefined,
): SaleRecord | null {
  if (result.type !== 'sold' || result.price === null || !topBuys) return null;
  const earlier = topBuys
    .filter((player) => player.id !== result.playerId && player.price !== null)
    .map((player) => player.price!);
  if (earlier.length === 0) return null;
  const previous = Math.max(...earlier);
  return result.price > previous ? { previous } : null;
}
