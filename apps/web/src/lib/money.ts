import { type Currency, formatMoney, moneyUnits } from '@leagueforge/shared';
import { createContext, use, useMemo } from 'react';

// The currency of the auction on screen. Pages that load an auction provide it; everything
// inside formats amounts with it, so a football auction reads €12.5M and a cricket one ₹2 Cr.
export const MoneyContext = createContext<Currency>('INR');

export function useMoney() {
  const currency = use(MoneyContext);
  return useMemo(
    () => ({
      currency,
      format: (amount: number) => formatMoney(amount, currency),
      units: moneyUnits(currency),
    }),
    [currency],
  );
}
