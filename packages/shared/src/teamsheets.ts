import { z } from 'zod';
import type { PlayerRole, PlayerSummary, Sport } from './auctions.js';
import { sideSizes } from './squads.js';

// Football formations, written from the back line forward; kabaddi and basketball line-ups the same
// way. Each slot carries the position it is
// drawn as and the kind of player that fits it, which is what auto-fill uses.
type SlotGroup =
  | 'goalkeeper'
  | 'defender'
  | 'midfielder'
  | 'forward'
  | 'raider'
  | 'kabaddi_defender'
  | 'kabaddi_all_rounder'
  | 'point_guard'
  | 'shooting_guard'
  | 'small_forward'
  | 'power_forward'
  | 'center';
const basketball: Record<string, SlotGroup> = {
  PG: 'point_guard',
  SG: 'shooting_guard',
  SF: 'small_forward',
  PF: 'power_forward',
  C: 'center',
};
const slot = (label: string): { label: string; group: SlotGroup } => {
  const court = basketball[label];
  if (court) return { label, group: court };
  // Kabaddi: corners and covers defend, raiders attack, all-rounders do both
  if (['LC', 'RC', 'LCV', 'RCV', 'CV'].includes(label)) return { label, group: 'kabaddi_defender' };
  if (label === 'RD') return { label, group: 'raider' };
  if (label === 'AR') return { label, group: 'kabaddi_all_rounder' };
  if (label === 'GK') return { label, group: 'goalkeeper' };
  if (['CB', 'LB', 'RB', 'LWB', 'RWB'].includes(label)) return { label, group: 'defender' };
  if (['ST', 'LW', 'RW', 'SS'].includes(label)) return { label, group: 'forward' };
  return { label, group: 'midfielder' };
};

const lines = {
  '4-3-3': [
    ['LB', 'CB', 'CB', 'RB'],
    ['CM', 'CM', 'CM'],
    ['LW', 'ST', 'RW'],
  ],
  '4-4-2': [
    ['LB', 'CB', 'CB', 'RB'],
    ['LM', 'CM', 'CM', 'RM'],
    ['ST', 'ST'],
  ],
  '4-2-3-1': [['LB', 'CB', 'CB', 'RB'], ['DM', 'DM'], ['LW', 'AM', 'RW'], ['ST']],
  '4-1-4-1': [['LB', 'CB', 'CB', 'RB'], ['DM'], ['LM', 'CM', 'CM', 'RM'], ['ST']],
  '4-4-1-1': [['LB', 'CB', 'CB', 'RB'], ['LM', 'CM', 'CM', 'RM'], ['SS'], ['ST']],
  '4-3-1-2': [['LB', 'CB', 'CB', 'RB'], ['CM', 'CM', 'CM'], ['AM'], ['ST', 'ST']],
  '4-5-1': [['LB', 'CB', 'CB', 'RB'], ['LM', 'CM', 'CM', 'CM', 'RM'], ['ST']],
  '3-5-2': [
    ['CB', 'CB', 'CB'],
    ['LWB', 'CM', 'CM', 'CM', 'RWB'],
    ['ST', 'ST'],
  ],
  '3-4-3': [
    ['CB', 'CB', 'CB'],
    ['LM', 'CM', 'CM', 'RM'],
    ['LW', 'ST', 'RW'],
  ],
  '3-4-2-1': [['CB', 'CB', 'CB'], ['LWB', 'CM', 'CM', 'RWB'], ['AM', 'AM'], ['ST']],
  '5-3-2': [
    ['LWB', 'CB', 'CB', 'CB', 'RWB'],
    ['CM', 'CM', 'CM'],
    ['ST', 'ST'],
  ],
  '5-4-1': [['LWB', 'CB', 'CB', 'CB', 'RWB'], ['LM', 'CM', 'CM', 'RM'], ['ST']],
  // Kabaddi sides of seven, named defenders-all-rounders-raiders
  'K 4-1-2': [['LC', 'LCV', 'RCV', 'RC'], ['AR'], ['RD', 'RD']],
  'K 4-0-3': [
    ['LC', 'LCV', 'RCV', 'RC'],
    ['RD', 'RD', 'RD'],
  ],
  'K 3-2-2': [
    ['LC', 'CV', 'RC'],
    ['AR', 'AR'],
    ['RD', 'RD'],
  ],
  'K 3-1-3': [['LC', 'CV', 'RC'], ['AR'], ['RD', 'RD', 'RD']],
  'K 4-2-1': [['LC', 'LCV', 'RCV', 'RC'], ['AR', 'AR'], ['RD']],
  // Basketball starting fives, from the ball-handler at the top of the key to the bigs at the rim
  'B Classic': [['PG'], ['SG', 'SF'], ['PF', 'C']],
  'B Small ball': [['PG'], ['SG', 'SF'], ['SF', 'PF']],
  'B Twin towers': [['PG'], ['SG', 'SF'], ['C', 'C']],
  'B Three guards': [['PG'], ['SG', 'SG'], ['SF', 'C']],
} as const;

export const formationIds = Object.keys(lines) as (keyof typeof lines)[];
export type FormationId = keyof typeof lines;

export type LineupSport = 'football' | 'kabaddi' | 'basketball';

// Which sport a formation is for: kabaddi ones start with K and basketball ones with B
export const formationSport = (id: FormationId): LineupSport =>
  id.startsWith('K ') ? 'kabaddi' : id.startsWith('B ') ? 'basketball' : 'football';
export const formationsFor = (sport: LineupSport) =>
  formationIds.filter((id) => formationSport(id) === sport);

// How a formation is read out: "4-3-3", or "4 defenders, 1 all-rounder, 2 raiders"
export function formationLabel(id: FormationId): string {
  if (formationSport(id) === 'football') return id;
  if (formationSport(id) === 'basketball') return id.slice(2);
  const [d, a, r] = id.slice(2).split('-').map(Number);
  const part = (n: number, one: string, many: string) =>
    n ? [`${n} ${n === 1 ? one : many}`] : [];
  return [
    ...part(d!, 'defender', 'defenders'),
    ...part(a!, 'all-rounder', 'all-rounders'),
    ...part(r!, 'raider', 'raiders'),
  ].join(', ');
}

export interface FormationSlot {
  key: string;
  label: string;
  group: SlotGroup;
  // Position on a pitch drawn attacking upwards, in percent of its width and height
  x: number;
  y: number;
}

// The eleven slots of a formation, goalkeeper first
export function formationSlots(id: FormationId): FormationSlot[] {
  const rows = lines[id];
  // Kabaddi and basketball sides have no goalkeeper: they stand in rows from the back forward
  const sport = formationSport(id);
  const slots: FormationSlot[] =
    sport === 'football' ? [{ key: 'gk', ...slot('GK'), x: 50, y: 90 }] : [];
  const { from, span } = {
    football: { from: 72, span: 56 },
    kabaddi: { from: 82, span: 64 },
    basketball: { from: 78, span: 56 },
  }[sport];
  rows.forEach((row, r) => {
    const y = from - (r * span) / Math.max(1, rows.length - 1);
    row.forEach((label, i) => {
      slots.push({ key: `${r}-${i}`, ...slot(label), x: ((i + 1) * 100) / (row.length + 1), y });
    });
  });
  return slots;
}

export interface TeamSheet {
  franchiseId: string;
  // Cricket: the batting order, top first
  battingOrder: string[];
  // Football: the shape, who plays where, and the manager
  formation: FormationId | null;
  slots: Record<string, string | null>;
  headCoachId: string | null;
  // Every sport: who leads the side on the field, and who stands in
  captainId: string | null;
  viceCaptainId: string | null;
  // When the owner locked the side in after the auction; null while they are still picking
  confirmedAt: string | null;
  updatedAt: string | null;
}

export interface TeamSheetView {
  sheet: TeamSheet;
  squad: PlayerSummary[];
  canEdit: boolean;
}

const id = z.uuid();
export const teamSheetRequestSchema = z.object({
  battingOrder: z.array(id).max(40).default([]),
  formation: z
    .enum(formationIds as [FormationId, ...FormationId[]])
    .nullable()
    .default(null),
  slots: z
    .record(z.string().regex(/^(gk|\d-\d)$/), id.nullable())
    .refine((value) => Object.keys(value).length <= 11, 'A side has eleven places')
    .default({}),
  headCoachId: id.nullable().default(null),
  captainId: id.nullable().default(null),
  viceCaptainId: id.nullable().default(null),
  // Locks the side in: the line-up must be complete and have a captain
  confirm: z.boolean().default(false),
});

// Every team's sheet at once, for showing the sides next to each other
export interface LineupsView {
  teams: TeamSheetView[];
}

type Pickable = Pick<PlayerSummary, 'id' | 'role' | 'rating'>;
const byRating = (a: Pickable, b: Pickable) => (b.rating ?? 0) - (a.rating ?? 0);

// Batters and keepers at the top, then all-rounders, then bowlers, best first within each
const battingRank: Partial<Record<PlayerRole, number>> = {
  batter: 0,
  wicket_keeper: 1,
  all_rounder: 2,
  bowler: 3,
};
export function suggestedOrder(squad: Pickable[]): string[] {
  return [...squad]
    .sort((a, b) => (battingRank[a.role] ?? 9) - (battingRank[b.role] ?? 9) || byRating(a, b))
    .map((p) => p.id);
}

// Fills each slot with the best unused player of the kind it needs, then any player left
export function autoFill(formation: FormationId, squad: Pickable[]): Record<string, string | null> {
  const outfield = squad.filter((p) => p.role !== 'coach').sort(byRating);
  const used = new Set<string>();
  const slots: Record<string, string | null> = {};
  for (const slot of formationSlots(formation)) {
    const pick =
      outfield.find((p) => !used.has(p.id) && p.role === slot.group) ??
      outfield.find(
        (p) => !used.has(p.id) && slot.group !== 'goalkeeper' && p.role !== 'goalkeeper',
      ) ??
      // A squad short of outfield players still fields eleven, with a spare keeper out of goal
      outfield.find((p) => !used.has(p.id));
    slots[slot.key] = pick?.id ?? null;
    if (pick) used.add(pick.id);
  }
  return slots;
}

// The shape each sport lines up in when nobody has chosen one
export const defaultFormation: Record<LineupSport, FormationId> = {
  football: '4-3-3',
  kabaddi: 'K 4-1-2',
  basketball: 'B Classic',
};

// A whole sheet picked for a team that has not picked its own, such as a bot's: the natural order
// or shape, the best players in it, and the best-rated of them as captain
export function suggestedSheet(
  sport: Sport,
  franchiseId: string,
  squad: Pickable[],
): Omit<TeamSheet, 'updatedAt' | 'confirmedAt'> {
  // A squad smaller than a side, as in a sprint, simply plays everyone and needs no shape
  const outfield = squad.filter((p) => p.role !== 'coach').length;
  const lineup =
    sport === 'cricket' || sport === 'wrestling' || outfield < sideSizes[sport]
      ? null
      : defaultFormation[sport];
  const battingOrder = suggestedOrder(squad);
  const slots = lineup ? autoFill(lineup, squad) : {};
  const playing = lineup
    ? squad.filter((p) => Object.values(slots).includes(p.id))
    : squad.filter((p) => battingOrder.slice(0, sideSizes[sport]).includes(p.id));
  const [captain, vice] = [...playing].filter((p) => p.role !== 'coach').sort(byRating);
  return {
    franchiseId,
    battingOrder,
    formation: lineup,
    slots,
    headCoachId: squad.find((p) => p.role === 'coach')?.id ?? null,
    captainId: captain?.id ?? null,
    viceCaptainId: vice?.id ?? null,
  };
}
