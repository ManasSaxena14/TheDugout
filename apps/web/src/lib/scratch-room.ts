import {
  type AuctionRules,
  type Currency,
  defaultAuctionRules,
  type RoomPlan,
  type Sport,
} from '@leagueforge/shared';

// The rules and teams of a room set up from scratch, before it exists
export interface ScratchPlan {
  sport: Sport;
  teamNames: string[];
  currency: Currency;
  purse: number;
  squadMin: number;
  squadMax: number;
  // null for no limit
  overseasMax: number | null;
  bidSeconds: number;
  format: AuctionRules['format'];
  unsoldReturn: boolean;
  hideUpcoming: boolean;
}

export const MAX_TEAMS = 20;
const teamName = (i: number) => `Team ${i + 1}`;

export const defaultScratch: ScratchPlan = {
  sport: 'cricket',
  teamNames: Array.from({ length: 8 }, (_, i) => teamName(i)),
  currency: defaultAuctionRules.currency,
  purse: defaultAuctionRules.purse,
  squadMin: defaultAuctionRules.squadMin,
  squadMax: defaultAuctionRules.squadMax,
  overseasMax: defaultAuctionRules.overseasMax,
  bidSeconds: 10,
  format: 'open',
  unsoldReturn: true,
  hideUpcoming: false,
};

export const resize = (names: string[], count: number) =>
  Array.from({ length: count }, (_, i) => names[i] ?? teamName(i));

// Only what the description mentioned changes; the rest of the form stays as it was
export function applyPlan(current: ScratchPlan, plan: RoomPlan): ScratchPlan {
  const count = plan.teamNames?.length || plan.teamCount || current.teamNames.length;
  return {
    sport: plan.sport ?? current.sport,
    teamNames: resize(
      plan.teamNames?.length ? plan.teamNames : current.teamNames,
      Math.min(MAX_TEAMS, Math.max(2, count)),
    ),
    currency: plan.currency ?? current.currency,
    purse: plan.purse ?? current.purse,
    squadMin: plan.squadMin ?? Math.min(current.squadMin, plan.squadMax ?? current.squadMin),
    squadMax: plan.squadMax ?? current.squadMax,
    overseasMax: plan.overseasMax === undefined ? current.overseasMax : plan.overseasMax,
    bidSeconds: plan.bidSeconds ?? current.bidSeconds,
    format: plan.format ?? current.format,
    unsoldReturn: plan.unsoldReturn ?? current.unsoldReturn,
    hideUpcoming: plan.hideUpcoming ?? current.hideUpcoming,
  };
}

// Distinct colours for teams nobody has styled yet; they can be changed in the setup room
export const palette = [
  '#e0244d',
  '#2f6fde',
  '#1f9d63',
  '#e8930c',
  '#7b4fd6',
  '#0e94a8',
  '#d43f8d',
  '#5f9e1a',
  '#e2642a',
  '#4b55d8',
  '#b8862b',
  '#2b8a8a',
  '#a8326e',
  '#3c7a3c',
  '#c1462e',
  '#5b6b8c',
  '#8e44ad',
  '#16a085',
  '#d35400',
  '#2c3e9e',
];

function codeFor(name: string, used: Set<string>): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  let code =
    words.length > 1
      ? words
          .map((w) => w[0])
          .join('')
          .slice(0, 4)
      : (words[0] ?? 'TM').slice(0, 3);
  if (code.length < 2) code = `${code}X`;
  let unique = code;
  for (let n = 2; used.has(unique); n++) unique = `${code.slice(0, 4)}${n}`.slice(0, 5);
  used.add(unique);
  return unique;
}

// What the create request carries for a scratch room: its sport, full rules and teams
export function scratchBody(plan: ScratchPlan) {
  const used = new Set<string>();
  return {
    sport: plan.sport,
    rules: {
      ...defaultAuctionRules,
      currency: plan.currency,
      purse: plan.purse,
      squadMin: plan.squadMin,
      squadMax: plan.squadMax,
      overseasMax: plan.overseasMax ?? plan.squadMax,
      bidSeconds: plan.bidSeconds,
      format: plan.format,
      unsoldReturn: plan.unsoldReturn,
      hideUpcoming: plan.hideUpcoming,
    },
    teams: plan.teamNames.map((name, i) => ({
      name: name.trim() || teamName(i),
      code: codeFor(name.trim() || teamName(i), used),
      primaryColor: palette[i % palette.length]!,
      secondaryColor: '#ffffff',
    })),
  };
}
