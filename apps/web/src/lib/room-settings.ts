import { type LiveSettings, type Pace, pacePresets } from '@thedugout/shared';

export const paceLabels: Record<Pace, { name: string; hint: string }> = {
  quick: { name: 'Quick', hint: 'For a big list and a short evening' },
  standard: { name: 'Standard', hint: 'Time to think, no dragging' },
  relaxed: { name: 'Relaxed', hint: 'Room for a debate on every player' },
};

export const seconds = (value: number) => (value === 0 ? 'None' : `${value}s`);

// The pace a room's clocks match, if any
export function paceOf(settings: LiveSettings): Pace | null {
  const match = (Object.keys(pacePresets) as Pace[]).find((pace) => {
    const preset = pacePresets[pace];
    return (
      preset.openSeconds === settings.openSeconds &&
      preset.bidSeconds === settings.bidSeconds &&
      preset.breakSeconds === settings.breakSeconds
    );
  });
  return match ?? null;
}

// A line saying how the room runs now, shown under the auctioneer's controls
export function settingsSummary(settings: LiveSettings): string {
  const pace = paceOf(settings);
  return [
    pace ? `${paceLabels[pace].name} pace` : `${settings.bidSeconds}s a bid`,
    settings.hideUpcoming ? 'list hidden' : 'list shown',
    settings.unsoldReturn ? 'unsold come back' : 'no second round',
  ].join(' · ');
}
