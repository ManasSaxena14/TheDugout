import type {
  AuctionPreset,
  PresetCatalogue,
  PresetCrest,
  ShowcasePlayer,
} from '@leagueforge/shared';
import { useCallback, useMemo, useState } from 'react';

export interface ReelEntry {
  player: ShowcasePlayer;
  league: AuctionPreset;
}

export interface Sale {
  price: number;
  team: PresetCrest;
}

// The home page's demo auction: which players go under the hammer, in what order, which lot is
// up now and what each finished lot sold for. The live card plays it and the order-of-play
// board reads it, so the two never disagree.
export function useShowcase(catalogue: PresetCatalogue | undefined) {
  // A player whose league is missing, or has too few teams to bid against, is left out
  const reel = useMemo(() => {
    if (!catalogue) return [];
    const leagues = new Map(catalogue.presets.map((preset) => [preset.id, preset]));
    return catalogue.showcase.flatMap((player): ReelEntry[] => {
      const league = leagues.get(player.presetId);
      return league && league.crests.length > 1 ? [{ player, league }] : [];
    });
  }, [catalogue]);

  const [current, setCurrent] = useState(0);
  const [sales, setSales] = useState<Record<number, Sale>>({});

  const onLot = useCallback((index: number) => {
    setCurrent(index);
    // A new round of the loop starts with a clean board
    if (index === 0) setSales({});
  }, []);
  const onSold = useCallback(
    (index: number, sale: Sale) => setSales((previous) => ({ ...previous, [index]: sale })),
    [],
  );

  return { reel, current, sales, onLot, onSold };
}
