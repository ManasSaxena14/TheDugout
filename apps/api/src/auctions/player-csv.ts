import {
  CRORE,
  LAKH,
  playerImageSchema,
  playerInputSchema,
  type PlayerRole,
  type PlayerStats,
  type Sport,
} from '@leagueforge/shared';
import type { z } from 'zod';

export const MAX_IMPORT_ROWS = 2_000;

// RFC 4180: quoted fields may hold commas, line breaks and doubled quotes
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

// In a kabaddi auction a defender or an all-rounder is the kabaddi kind
const sportAliases: Partial<Record<Sport, Partial<Record<PlayerRole, PlayerRole>>>> = {
  kabaddi: {
    defender: 'kabaddi_defender',
    all_rounder: 'kabaddi_all_rounder',
    wicket_keeper: 'kabaddi_defender',
  },
  // A plain forward on a basketball list plays on the wing
  basketball: {
    forward: 'small_forward',
  },
};

const roleAliases: Record<string, PlayerRole> = {
  powerhouse: 'powerhouse',
  power: 'powerhouse',
  high_flyer: 'high_flyer',
  highflyer: 'high_flyer',
  'high-flyer': 'high_flyer',
  flyer: 'high_flyer',
  technician: 'technician',
  technical: 'technician',
  brawler: 'brawler',
  point_guard: 'point_guard',
  pointguard: 'point_guard',
  pg: 'point_guard',
  shooting_guard: 'shooting_guard',
  shootingguard: 'shooting_guard',
  sg: 'shooting_guard',
  small_forward: 'small_forward',
  smallforward: 'small_forward',
  sf: 'small_forward',
  power_forward: 'power_forward',
  powerforward: 'power_forward',
  pf: 'power_forward',
  center: 'center',
  centre: 'center',
  c: 'center',
  kabaddi_defender: 'kabaddi_defender',
  kabaddi_all_rounder: 'kabaddi_all_rounder',
  raider: 'raider',
  rd: 'raider',
  coach: 'coach',
  headcoach: 'coach',
  manager: 'coach',
  hc: 'coach',
  goalkeeper: 'goalkeeper',
  goalie: 'goalkeeper',
  gk: 'goalkeeper',
  defender: 'defender',
  def: 'defender',
  df: 'defender',
  midfielder: 'midfielder',
  mid: 'midfielder',
  mf: 'midfielder',
  forward: 'forward',
  striker: 'forward',
  fw: 'forward',
  batter: 'batter',
  batsman: 'batter',
  bat: 'batter',
  'wicket-keeper': 'wicket_keeper',
  wicketkeeper: 'wicket_keeper',
  wicket_keeper: 'wicket_keeper',
  keeper: 'wicket_keeper',
  wk: 'wicket_keeper',
  'all-rounder': 'all_rounder',
  allrounder: 'all_rounder',
  all_rounder: 'all_rounder',
  ar: 'all_rounder',
  bowler: 'bowler',
  bowl: 'bowler',
};

const truthy = new Set(['yes', 'y', 'true', '1', 'capped', 'overseas']);
const falsy = new Set(['no', 'n', 'false', '0', 'uncapped']);

function parseFlag(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  const normalised = value.trim().toLowerCase();
  if (truthy.has(normalised)) return true;
  if (falsy.has(normalised)) return false;
  return undefined;
}

// Accepts 20000000, "2 Cr", "2cr", "75 L", "75 lakh"
export function parsePrice(value: string): number | undefined {
  const match = /^\s*₹?\s*([\d,]+(?:\.\d+)?)\s*(cr|crore|crores|l|lakh|lakhs|lac)?\s*$/i.exec(
    value,
  );
  if (!match?.[1]) return undefined;
  const amount = Number(match[1].replace(/,/g, ''));
  const unit = match[2]?.toLowerCase();
  const multiplier = unit?.startsWith('c') ? CRORE : unit ? LAKH : 1;
  const rupees = Math.round(amount * multiplier);
  return Number.isFinite(rupees) && rupees > 0 ? rupees : undefined;
}

const slug = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export interface PlayerRow {
  row: number;
  ref: string;
  input: z.output<typeof playerInputSchema> & { overseas: boolean; stats?: PlayerStats | null };
}

export interface ParsedPlayers {
  rows: PlayerRow[];
  errors: { row: number; message: string }[];
}

const columnAliases: Record<string, string> = {
  name: 'name',
  player: 'name',
  role: 'role',
  country: 'country',
  nationality: 'country',
  capped: 'capped',
  base_price: 'basePrice',
  baseprice: 'basePrice',
  base: 'basePrice',
  price: 'basePrice',
  set: 'setName',
  set_name: 'setName',
  overseas: 'overseas',
  ref: 'ref',
  id: 'ref',
  image: 'imageUrl',
  image_url: 'imageUrl',
  photo: 'imageUrl',
  headshot: 'imageUrl',
};

// The field a header names, or null for a column the import does not read
export const columnFor = (header: string): string | null =>
  columnAliases[slug(header).replace(/-/g, '_')] ?? null;

// The role a cell names in this sport, or undefined when the import would not know it
export function roleFor(value: string, sport: Sport): PlayerRole | undefined {
  const alias = roleAliases[value.toLowerCase().replace(/\s+/g, '')];
  return (alias && sportAliases[sport]?.[alias]) ?? alias;
}

// Turns a players file into validated rows. Problems are reported per row instead of failing the
// whole file, so an organiser can fix the few bad lines and import again.
export function parsePlayers(
  csv: string,
  homeCountry: string,
  // Where a bare file name in the Image column lives; without it only full URLs are accepted
  imageBase?: string,
  // Words like "defender" and "all-rounder" mean different positions in different sports
  sport: Sport = 'cricket',
): ParsedPlayers {
  const [header, ...lines] = parseCsv(csv.replace(/^\uFEFF/, ''));
  if (!header) return { rows: [], errors: [{ row: 1, message: 'The file has no header row' }] };

  const columns = header.map(columnFor);
  for (const required of ['name', 'role', 'country', 'basePrice']) {
    if (!columns.includes(required)) {
      return { rows: [], errors: [{ row: 1, message: `Missing a "${required}" column` }] };
    }
  }
  if (lines.length > MAX_IMPORT_ROWS) {
    return {
      rows: [],
      errors: [{ row: 1, message: `Import at most ${MAX_IMPORT_ROWS} players at a time` }],
    };
  }

  const rows: PlayerRow[] = [];
  const errors: ParsedPlayers['errors'] = [];
  const seen = new Map<string, number>();

  lines.forEach((cells, index) => {
    const rowNumber = index + 2;
    const record: Record<string, string> = {};
    columns.forEach((column, i) => {
      if (column) record[column] = (cells[i] ?? '').trim();
    });

    const role = roleFor(record.role ?? '', sport);
    const basePrice = parsePrice(record.basePrice ?? '');
    const capped = parseFlag(record.capped);
    const country = record.country ?? '';
    // A country that is not known is never counted as overseas, so it cannot wrongly use up a place
    const overseas =
      parseFlag(record.overseas) ??
      (country.toLowerCase() !== homeCountry.toLowerCase() && country.toLowerCase() !== 'unknown');
    const rawImage = record.imageUrl ?? '';
    const imageUrl =
      imageBase && rawImage && /^[A-Za-z0-9._-]+$/.test(rawImage)
        ? `${imageBase}${rawImage}`
        : rawImage;
    if (imageUrl && !playerImageSchema.safeParse(imageUrl).success) {
      errors.push({ row: rowNumber, message: `Unusable image "${rawImage}"; use an https URL` });
      return;
    }

    const result = playerInputSchema.safeParse({
      name: record.name,
      role,
      country,
      capped: capped ?? false,
      basePrice,
      setName: record.setName || null,
      overseas,
      imageUrl: imageUrl || null,
    });
    if (!result.success) {
      const issue = result.error.issues[0];
      const field = String(issue?.path[0] ?? 'row');
      const message =
        field === 'role'
          ? `Unknown role "${record.role ?? ''}"`
          : field === 'basePrice'
            ? `Unreadable base price "${record.basePrice ?? ''}"`
            : `${field}: ${issue?.message ?? 'invalid'}`;
      errors.push({ row: rowNumber, message });
      return;
    }

    const ref = slug(record.ref || `${result.data.name}-${result.data.country}`).slice(0, 80);
    const duplicate = seen.get(ref);
    if (duplicate) {
      errors.push({ row: rowNumber, message: `Same player as row ${duplicate}` });
      return;
    }
    seen.set(ref, rowNumber);
    rows.push({ row: rowNumber, ref, input: { ...result.data, overseas } });
  });

  estimateRatings(rows);
  return { rows, errors };
}

// A sheet that brings no ratings still gets one for every player, so the room, the hints and the
// report cards always have something to go on: within each role, the dearer the base price, the
// higher the rating, between 40 and 95. Ratings a file does bring are never touched.
export function estimateRatings(rows: ParsedPlayers['rows']): void {
  const byRole = new Map<string, ParsedPlayers['rows']>();
  for (const row of rows) {
    if (row.input.rating != null) continue;
    byRole.set(row.input.role, [...(byRole.get(row.input.role) ?? []), row]);
  }
  for (const group of byRole.values()) {
    for (const row of group) {
      const below = group.filter((other) => other.input.basePrice < row.input.basePrice).length;
      const level = group.filter((other) => other.input.basePrice <= row.input.basePrice).length;
      const share = group.length === 1 ? 0.5 : (below + level - 1) / 2 / (group.length - 1);
      row.input.rating = Math.round(40 + 55 * share);
    }
  }
}
