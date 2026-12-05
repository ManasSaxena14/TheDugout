import type { AuctionPreset, PresetMode } from '@leagueforge/shared';

export interface RoomChoices {
  franchiseCode: string | null;
  mode: PresetMode['mode'];
  bidSeconds: number;
  unsoldReturn: boolean;
  hideUpcoming: boolean;
  // null for no limit
  overseasMax: number | null;
}

export function defaultChoices(preset: AuctionPreset): RoomChoices {
  const mega = preset.modes.find((mode) => mode.mode === 'mega');
  return {
    franchiseCode: preset.teams[0]?.code ?? null,
    mode: 'mega',
    bidSeconds: 10,
    unsoldReturn: true,
    hideUpcoming: false,
    overseasMax: mega?.overseasMax ?? null,
  };
}
