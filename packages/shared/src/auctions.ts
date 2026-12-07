import { tournamentPlanSchema, type TournamentStatus } from './tournaments.js';
import { z } from 'zod';

// Money is held in whole rupees. 1 lakh = 100,000; 1 crore = 10,000,000.
export const LAKH = 100_000;
export const CRORE = 10_000_000;

export const auctionStatuses = ['draft', 'ready', 'live', 'paused', 'completed'] as const;
export type AuctionStatus = (typeof auctionStatuses)[number];

// An auction builds squads and may go on to a tournament. A tournament on its own skips the
// auction: the host enters the teams and the fixtures are drawn at once.
export const auctionKinds = ['auction', 'tournament'] as const;
export type AuctionKind = (typeof auctionKinds)[number];

// Open: teams raise the price in turn and the clock extends after each bid. Sealed: each team
// submits one hidden bid, which it may revise until the clock runs out; the highest wins at its
// own price, and the earlier of two equal bids.
export const auctionFormats = ['open', 'sealed'] as const;
export type AuctionFormat = (typeof auctionFormats)[number];

// How big an auction is: every player in the league, a team of eleven from a random 135 (about
// 54 of them stars), or a team of five from sixty
export const auctionModes = ['mega', 'mini', 'small'] as const;
export type AuctionMode = (typeof auctionModes)[number];

// Seconds the clock gives after each bid; the auction can be set to any of these
export const bidClockOptions = [3, 5, 10, 15, 20, 30] as const;
// Seconds a new player waits for the first bid
export const openClockOptions = [5, 10, 15, 20, 30] as const;
// Seconds between the hammer and the next player
export const breakOptions = [0, 3, 5, 10] as const;

// The room's pace and visibility, which the auctioneer can change while the auction runs. Every
// field is optional: only what is sent changes.
export const liveSettingsSchema = z
  .object({
    bidSeconds: z.number().int().min(3).max(60),
    openSeconds: z.number().int().min(5).max(60),
    breakSeconds: z.number().int().min(0).max(30),
    hideUpcoming: z.boolean(),
    unsoldReturn: z.boolean(),
  })
  .partial()
  .refine((settings) => Object.keys(settings).length > 0, 'Change at least one setting');
export type LiveSettingsInput = z.infer<typeof liveSettingsSchema>;
export type LiveSettings = Required<LiveSettingsInput>;

// One tap to set the pace: the clock for the first bid, for each bid after it, and the break
export const pacePresets = {
  quick: { openSeconds: 10, bidSeconds: 5, breakSeconds: 0 },
  standard: { openSeconds: 15, bidSeconds: 10, breakSeconds: 3 },
  relaxed: { openSeconds: 30, bidSeconds: 20, breakSeconds: 10 },
} as const satisfies Record<
  string,
  Pick<LiveSettings, 'openSeconds' | 'bidSeconds' | 'breakSeconds'>
>;
export type Pace = keyof typeof pacePresets;

export const bowlingStyles = ['pace', 'spin'] as const;
export type BowlingStyle = (typeof bowlingStyles)[number];

export interface BattingStats {
  inns: number;
  runs: number;
  balls: number;
  avg: number;
  sr: number;
  hs: number;
  hsNotOut: boolean;
  fifties: number;
  hundreds: number;
  fours: number;
  sixes: number;
}

export interface BowlingStats {
  overs: string;
  balls: number;
  wkts: number;
  econ: number;
  avg: number | null;
  sr: number | null;
  best: string;
  w4: number;
  dotPct: number;
}

// What kind of player this is, for the room: handedness and bowling type are as recorded in public
// profiles; the two styles are worked out from the career figures
export interface PlayerProfile {
  hand?: 'left' | 'right';
  bowlingType?: string;
  battingStyle?: 'aggressive' | 'balanced' | 'anchor';
  bowlingApproach?: 'wicket-taker' | 'economical' | 'balanced';
}

// A kabaddi career in the league: points won raiding and tackling, and the milestone matches
export interface KabaddiStats {
  totalPoints: number;
  raidPoints: number;
  tacklePoints: number;
  super10s: number;
  high5s: number;
  superTackles: number;
  // Where on the mat a defender plays, when known: left corner, right cover and so on
  position?: string;
}

// A manager's record: the clubs and national teams they coached, and when
export interface CoachingRecord {
  teams: string[];
  from: string;
  to: string;
  europeanCups: number;
}

// A football career: league appearances and goals across clubs, and senior international caps
export interface FootballStats {
  leagueApps: number;
  leagueGoals: number;
  caps: number;
  intGoals: number;
  // The clubs played for most, longest first
  clubs: string[];
  honours: { ballonDor: number; majorAwards: number };
  foot?: 'left' | 'right' | 'both';
  coaching?: CoachingRecord;
}

// A wrestler's calling cards: the name the crowd chants and the move that ends the match
export interface WrestlingStats {
  nickname?: string;
  finisher: string;
}

// An NBA career: regular-season totals and averages where the record gives them, and honours
export interface BasketballStats {
  points?: number;
  ppg?: number;
  rebounds?: number;
  rpg?: number;
  assists?: number;
  apg?: number;
  championships: number;
  mvps: number;
  finalsMvps: number;
  allStars: number;
}

// Career figures. Cricket careers are counted from the ball-by-ball record (super overs
// excluded); football careers come from public records of league and international matches.
export interface PlayerStats {
  // The competition the figures cover, such as IPL; omitted for whole careers
  competition?: string;
  matches: number;
  seasons: [string, string];
  catches: number;
  stumpings: number;
  bat?: BattingStats;
  bowl?: BowlingStats;
  profile?: PlayerProfile;
  football?: FootballStats;
  kabaddi?: KabaddiStats;
  basketball?: BasketballStats;
  wrestling?: WrestlingStats;
}

// The sports an auction can be run for. Each has its own positions; the auction engine, purses,
// rules and formats are the same for all of them.
export const sports = ['cricket', 'football', 'kabaddi', 'basketball', 'wrestling'] as const;
export type Sport = (typeof sports)[number];

export const sportLabels: Record<Sport, string> = {
  cricket: 'Cricket',
  football: 'Football',
  kabaddi: 'Kabaddi',
  basketball: 'Basketball',
  wrestling: 'Wrestling',
};

export const rolesBySport = {
  cricket: ['batter', 'wicket_keeper', 'all_rounder', 'bowler'],
  football: ['goalkeeper', 'defender', 'midfielder', 'forward', 'coach'],
  kabaddi: ['raider', 'kabaddi_defender', 'kabaddi_all_rounder'],
  basketball: ['point_guard', 'shooting_guard', 'small_forward', 'power_forward', 'center'],
  wrestling: ['powerhouse', 'high_flyer', 'technician', 'brawler'],
} as const satisfies Record<Sport, readonly string[]>;

export const playerRoles = [
  ...rolesBySport.cricket,
  ...rolesBySport.football,
  ...rolesBySport.kabaddi,
  ...rolesBySport.basketball,
  ...rolesBySport.wrestling,
] as const;
export type PlayerRole = (typeof playerRoles)[number];

export const playerRoleLabels: Record<PlayerRole, string> = {
  batter: 'Batter',
  wicket_keeper: 'Wicket-keeper',
  all_rounder: 'All-rounder',
  bowler: 'Bowler',
  goalkeeper: 'Goalkeeper',
  defender: 'Defender',
  midfielder: 'Midfielder',
  forward: 'Forward',
  coach: 'Manager',
  raider: 'Raider',
  kabaddi_defender: 'Defender',
  kabaddi_all_rounder: 'All-rounder',
  point_guard: 'Point guard',
  shooting_guard: 'Shooting guard',
  small_forward: 'Small forward',
  power_forward: 'Power forward',
  center: 'Center',
  powerhouse: 'Powerhouse',
  high_flyer: 'High-flyer',
  technician: 'Technician',
  brawler: 'Brawler',
};

export const sportOfRole = (role: PlayerRole): Sport =>
  sports.find((sport) => (rolesBySport[sport] as readonly string[]).includes(role)) ?? 'cricket';

// Money is kept in whole units of the auction's currency
export const currencies = ['INR', 'EUR', 'GBP', 'USD', 'AUD'] as const;
export type Currency = (typeof currencies)[number];

export const playerStatuses = ['available', 'sold', 'unsold'] as const;
export type PlayerStatus = (typeof playerStatuses)[number];

const rupees = (max: number, label: string) =>
  z
    .number({ error: `Enter ${label}` })
    .int('Use whole rupees')
    .positive(`${label[0]?.toUpperCase()}${label.slice(1)} must be above zero`)
    .max(max, `${label[0]?.toUpperCase()}${label.slice(1)} is too large`);

// A bid below `upTo` rises by `step`; the last band has no ceiling
export const incrementBandSchema = z.object({
  upTo: z.number().int().positive().nullable(),
  step: rupees(10 * CRORE, 'the step'),
});
export type IncrementBand = z.infer<typeof incrementBandSchema>;

export const auctionRulesSchema = z
  .object({
    purse: rupees(1_000 * CRORE, 'the purse'),
    squadMin: z.number().int().min(1, 'At least 1').max(40, 'At most 40'),
    squadMax: z.number().int().min(1, 'At least 1').max(40, 'At most 40'),
    overseasMax: z.number().int().min(0, 'Cannot be negative').max(40, 'At most 40'),
    homeCountry: z.string().trim().min(2).max(56),
    increments: z.array(incrementBandSchema).min(1, 'Add at least one band').max(8),
    format: z.enum(auctionFormats).default('open'),
    currency: z.enum(currencies).default('INR'),
    // Seconds on the clock after each bid; null keeps the server's default
    bidSeconds: z.number().int().min(3).max(60).nullable().default(null),
    // Seconds a new player waits for the first bid; null keeps the server's default
    openSeconds: z.number().int().min(5).max(60).nullable().default(null),
    // Seconds between the hammer and the next player; null keeps the server's default
    breakSeconds: z.number().int().min(0).max(30).nullable().default(null),
    // After the last player, unsold players come back in rounds until a round sells nobody
    unsoldReturn: z.boolean().default(true),
    // Players not yet called are hidden from everyone but the organisers, and come up in a random
    // order, so every lot is a surprise
    hideUpcoming: z.boolean().default(false),
  })
  .superRefine((rules, ctx) => {
    if (rules.squadMax < rules.squadMin) {
      ctx.addIssue({ code: 'custom', path: ['squadMax'], message: 'Must be at least the minimum' });
    }
    if (rules.overseasMax > rules.squadMax) {
      ctx.addIssue({
        code: 'custom',
        path: ['overseasMax'],
        message: 'Cannot exceed the squad size',
      });
    }
    rules.increments.forEach((band, index) => {
      const last = index === rules.increments.length - 1;
      if (last !== (band.upTo === null)) {
        ctx.addIssue({
          code: 'custom',
          path: ['increments', index, 'upTo'],
          message: last ? 'The last band has no ceiling' : 'Set where this band ends',
        });
      }
      const previous = rules.increments[index - 1]?.upTo;
      if (band.upTo !== null && previous != null && band.upTo <= previous) {
        ctx.addIssue({
          code: 'custom',
          path: ['increments', index, 'upTo'],
          message: 'Bands must rise',
        });
      }
    });
  });
export type AuctionRules = z.infer<typeof auctionRulesSchema>;

export const defaultAuctionRules: AuctionRules = {
  purse: 100 * CRORE,
  squadMin: 15,
  squadMax: 22,
  overseasMax: 6,
  homeCountry: 'India',
  increments: [
    { upTo: 1 * CRORE, step: 5 * LAKH },
    { upTo: 2 * CRORE, step: 10 * LAKH },
    { upTo: 5 * CRORE, step: 20 * LAKH },
    { upTo: null, step: 25 * LAKH },
  ],
  format: 'open',
  currency: 'INR',
  bidSeconds: null,
  openSeconds: null,
  breakSeconds: null,
  unsoldReturn: true,
  hideUpcoming: false,
};

// The smallest valid bid after `current`
export function nextBid(current: number, increments: readonly IncrementBand[]): number {
  const band = increments.find((b) => b.upTo === null || current < b.upTo) ?? increments.at(-1);
  if (!band) throw new Error('No increment bands');
  return current + band.step;
}

export const auctionNameSchema = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(80, 'Use at most 80 characters');

export const createAuctionRequestSchema = z
  .object({
    name: auctionNameSchema,
    sport: z.enum(sports).optional(),
    presetId: z
      .string()
      .regex(/^[a-z0-9-]{1,60}$/)
      .optional(),
    // Only with a preset: which of its modes to play, the team the creator will run, and the rules
    // chosen in the control room
    mode: z.enum(auctionModes).optional(),
    franchiseCode: z
      .string()
      .regex(/^[A-Z0-9]{2,5}$/)
      .optional(),
    settings: z
      .object({
        bidSeconds: z.number().int().min(3).max(60).optional(),
        unsoldReturn: z.boolean().optional(),
        hideUpcoming: z.boolean().optional(),
        // null removes the limit on overseas players
        overseasMax: z.number().int().min(0).max(40).nullable().optional(),
      })
      .optional(),
    // Only without a preset: the rules and the teams of a room set up from scratch
    rules: auctionRulesSchema.optional(),
    teams: z.lazy(() => z.array(franchiseInputSchema).max(20)).optional(),
    // Auction and tournament: the teams the auction builds then play this tournament
    tournament: tournamentPlanSchema.optional(),
    kind: z.enum(auctionKinds).default('auction'),
  })
  .superRefine((input, ctx) => {
    if (input.kind !== 'tournament') return;
    if (!input.tournament) {
      ctx.addIssue({
        code: 'custom',
        path: ['tournament'],
        message: 'Choose how the tournament is played',
      });
    }
    if (!input.presetId && (input.teams?.length ?? 0) < 2) {
      ctx.addIssue({ code: 'custom', path: ['teams'], message: 'Add at least two teams' });
    }
  });

export const updateAuctionRequestSchema = z.object({
  expectedVersion: z.number().int().positive(),
  name: auctionNameSchema.optional(),
  rules: auctionRulesSchema.optional(),
});

export const joinCodeSchema = z.string().regex(/^[a-f0-9]{12}$/, 'This link is not complete');

// Joining a room from its link: the name others will see, and optionally a team to run
export const joinRoomRequestSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'Use at least 2 characters')
    .max(40, 'Use at most 40 characters'),
  franchiseId: z.uuid().nullable().default(null),
});

// What a room's link shows before joining: the auction, and which teams are still open
export interface RoomPreview {
  orgId: string;
  auctionId: string;
  name: string;
  organizationName: string;
  sport: Sport;
  status: AuctionStatus;
  competitionLogoUrl: string | null;
  // Teams can only be picked before the bidding starts
  open: boolean;
  teams: {
    id: string;
    name: string;
    code: string;
    primaryColor: string;
    secondaryColor: string;
    logoUrl: string | null;
    owner: string | null;
  }[];
}

export const auctionStatusRequestSchema = z.object({
  status: z.enum(['draft', 'ready']),
  expectedVersion: z.number().int().positive(),
});

const hexColour = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour like #1a2b3c')
  .transform((value) => value.toLowerCase());

// Logos are either files shipped with the web app or https URLs
const logoUrl = z
  .string()
  .trim()
  .max(300)
  .regex(/^(\/presets\/[a-z0-9-]+\/[A-Za-z0-9._-]+|https:\/\/\S+)$/, 'Use an https image URL');

// Photos are either files shipped with the web app or https URLs, like logos
export const playerImageSchema = z
  .string()
  .trim()
  .max(600)
  .regex(
    /^(\/presets\/[a-z0-9-]+\/(players\/)?[A-Za-z0-9._-]+|https:\/\/\S+)$/,
    'Use an https image URL',
  );

export const franchiseInputSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters').max(60, 'Use at most 60 characters'),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,5}$/, 'Use 2 to 5 letters or digits'),
  primaryColor: hexColour,
  secondaryColor: hexColour,
  logoUrl: logoUrl.nullable().optional(),
});
export const updateFranchiseRequestSchema = franchiseInputSchema.partial().extend({
  ownerUserId: z.uuid().nullable().optional(),
});

export const playerInputSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters').max(60, 'Use at most 60 characters'),
  role: z.enum(playerRoles, { error: 'Choose a role' }),
  country: z.string().trim().min(2, 'Enter a country').max(56),
  capped: z.boolean(),
  basePrice: rupees(100 * CRORE, 'the base price'),
  setName: z.string().trim().max(40).nullable().optional(),
  overseas: z.boolean().optional(),
  imageUrl: playerImageSchema.nullable().optional(),
  rating: z.number().int().min(1).max(100).nullable().optional(),
  style: z.enum(bowlingStyles).nullable().optional(),
});
export const updatePlayerRequestSchema = playerInputSchema.partial();

export const importPlayersRequestSchema = z.object({
  csv: z.string().min(1, 'The file is empty').max(1_000_000, 'Keep the file under 1 MB'),
});

export const playerListQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  role: z.enum(playerRoles).optional(),
  status: z.enum(playerStatuses).optional(),
  q: z.string().trim().max(60).optional(),
});

export interface AuctionSummary {
  id: string;
  name: string;
  status: AuctionStatus;
  kind: AuctionKind;
  purse: number;
  sport: Sport;
  currency: Currency;
  franchiseCount: number;
  playerCount: number;
  presetId: string | null;
  mode: AuctionMode | null;
  // The competition's own logo when the auction was started from a preset that has one
  competitionLogoUrl: string | null;
  createdAt: string;
}

export interface FranchiseSummary {
  id: string;
  name: string;
  code: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl: string | null;
  owner: { userId: string; displayName: string } | null;
  // The server bids for this team
  bot: boolean;
  purseRemaining: number;
  // Players bought; a football manager is counted on its own
  squadSize: number;
  overseasCount: number;
  coachCount: number;
}

export interface PoolStats {
  total: number;
  overseas: number;
  capped: number;
  byRole: Record<PlayerRole, number>;
  byStatus: Record<PlayerStatus, number>;
}

export interface AuctionDetail extends AuctionSummary {
  rules: AuctionRules;
  version: number;
  // Shared as /join/<code>: anyone with it can join the league and pick an open team
  joinCode: string;
  franchises: FranchiseSummary[];
  pool: PoolStats;
  // Set when the auction is followed by a tournament
  tournament: { id: string; status: TournamentStatus } | null;
}

export interface PlayerSummary {
  id: string;
  lot: number;
  name: string;
  role: PlayerRole;
  country: string;
  overseas: boolean;
  capped: boolean;
  basePrice: number;
  setName: string | null;
  imageUrl: string | null;
  // Out of 100 within the player's own profile; null when there is no record to rate
  rating: number | null;
  style: BowlingStyle | null;
  stats: PlayerStats | null;
  status: PlayerStatus;
}

export interface PlayerPage {
  players: PlayerSummary[];
  nextCursor: string | null;
}

export interface ImportResult {
  created: number;
  updated: number;
  unchanged: number;
  errors: { row: number; message: string }[];
}

export interface PresetCrest {
  code: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl: string | null;
}

// One way to play a preset: the purse, squad size and how many players go into the pool
export interface PresetMode {
  mode: AuctionMode;
  label: string;
  purse: number;
  squadMin: number;
  squadMax: number;
  overseasMax: number;
  // null for the whole player list
  poolSize: number | null;
  // What the pool holds: players, and in football the managers bought on top of the squad
  players: number;
  coaches: number;
}

// Set on presets that are promoted on the home page
export interface PresetFeature {
  sport: string;
  tagline: string;
  accent: string;
  // Lower numbers come first on the home page
  order?: number;
}

export interface AuctionPreset {
  id: string;
  name: string;
  sport: Sport;
  currency: Currency;
  // How far each bid raises the price, by price band
  increments: IncrementBand[];
  description: string;
  franchiseCount: number;
  playerCount: number;
  featured?: PresetFeature;
  // The competition's own logo, such as the league's emblem
  logoUrl: string | null;
  // The first few teams, for showing a row of crests on a card
  crests: PresetCrest[];
  // The best-rated players with photos, for the faces on a league's card
  stars: PresetStar[];
  // Every team, for picking one to run
  teams: PresetCrest[];
  modes: PresetMode[];
  // Players from anywhere else count as overseas
  homeCountry: string;
}

export interface PresetStar {
  name: string;
  role: PlayerRole;
  imageUrl: string;
  rating: number;
}

// A league that is announced but not available yet
export interface UpcomingAuction {
  id: string;
  name: string;
  sport: string;
  tagline: string;
  accent: string;
}

// The best-rated players from each featured league, for the home page
export interface ShowcasePlayer {
  // The league they come from, for its teams, currency and colour
  presetId: string;
  name: string;
  role: PlayerRole;
  country: string;
  imageUrl: string;
  rating: number;
  basePrice: number;
}

export interface PresetCatalogue {
  presets: AuctionPreset[];
  upcoming: UpcomingAuction[];
  showcase: ShowcasePlayer[];
}

const symbols: Record<Currency, string> = { INR: '₹', EUR: '€', GBP: '£', USD: '$', AUD: 'A$' };

// ₹2 Cr and ₹75 L in rupees; €12.5M, €750K and €1.2bn elsewhere
export function formatMoney(amount: number, currency: Currency = 'INR'): string {
  if (currency === 'INR') return formatRupees(amount);
  const sign = amount < 0 ? '-' : '';
  const value = Math.abs(amount);
  const symbol = symbols[currency];
  if (value >= 1e9) return `${sign}${symbol}${trim(value / 1e9)}bn`;
  if (value >= 1e6) return `${sign}${symbol}${trim(value / 1e6)}M`;
  if (value >= 1e3) return `${sign}${symbol}${trim(value / 1e3)}K`;
  return `${sign}${symbol}${value.toLocaleString('en-GB')}`;
}

// The units amounts are typed in: crores and lakhs for rupees, millions for the rest
export function moneyUnits(currency: Currency): {
  large: { value: number; label: string };
  small: { value: number; label: string };
} {
  return currency === 'INR'
    ? { large: { value: CRORE, label: 'Cr' }, small: { value: LAKH, label: 'L' } }
    : { large: { value: 1e6, label: 'M' }, small: { value: 1e6, label: 'M' } };
}

// ₹2 Cr, ₹75 L, ₹1.25 Cr
export function formatRupees(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const value = Math.abs(amount);
  if (value >= CRORE) return `${sign}₹${trim(value / CRORE)} Cr`;
  if (value >= LAKH) return `${sign}₹${trim(value / LAKH)} L`;
  return `${sign}₹${value.toLocaleString('en-IN')}`;
}

const trim = (value: number) => Number(value.toFixed(2)).toString();

// The outcome of an auction, for the organiser's dashboard and the exported reports
export interface ReportPlayer {
  id: string;
  lot: number;
  name: string;
  role: PlayerRole;
  country: string;
  overseas: boolean;
  basePrice: number;
  price: number | null;
  rating: number | null;
  imageUrl: string | null;
}

export interface ReportTeam {
  id: string;
  name: string;
  code: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl: string | null;
  spent: number;
  purseRemaining: number;
  overseas: number;
  byRole: Record<PlayerRole, number>;
  squad: ReportPlayer[];
}

export interface AuctionReport {
  auction: {
    id: string;
    name: string;
    status: AuctionStatus;
    purse: number;
    format: AuctionFormat;
    sport: Sport;
    currency: Currency;
  };
  totals: {
    players: number;
    sold: number;
    unsold: number;
    available: number;
    spent: number;
    bids: number;
  };
  teams: ReportTeam[];
  topBuys: (ReportPlayer & { franchiseId: string })[];
  unsold: ReportPlayer[];
}
