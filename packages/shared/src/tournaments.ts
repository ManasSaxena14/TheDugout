import { z } from 'zod';
import type { Sport } from './auctions.js';

// A tournament is played by the teams an auction built. It is planned when the auction is
// created, drawn once the auction ends, and scored live by the host, one event at a time.

export const tournamentFormats = ['league', 'knockout', 'league_knockout'] as const;
export type TournamentFormat = (typeof tournamentFormats)[number];

export const tournamentFormatLabels: Record<TournamentFormat, string> = {
  league: 'League',
  knockout: 'Knockout',
  league_knockout: 'League, then knockout',
};

export const tournamentStatuses = ['planned', 'scheduled', 'live', 'completed'] as const;
export type TournamentStatus = (typeof tournamentStatuses)[number];

// How long a match lasts, in the terms of each sport
export const matchLengthSchema = z.object({
  // Cricket: overs per innings
  overs: z.number().int().min(1).max(50).optional(),
  // Kabaddi and football: minutes per half
  halfMinutes: z.number().int().min(5).max(45).optional(),
});
export type MatchLength = z.infer<typeof matchLengthSchema>;

export const tournamentPlanSchema = z.object({
  format: z.enum(tournamentFormats),
  // League stage: how many times every pair of teams meets
  legs: z.number().int().min(1).max(2).default(1),
  // League then knockout: how many of the top teams go through
  playoffTeams: z.union([z.literal(2), z.literal(4)]).default(4),
  length: matchLengthSchema.default({}),
});
export type TournamentPlan = z.infer<typeof tournamentPlanSchema>;
export type TournamentPlanInput = z.input<typeof tournamentPlanSchema>;

// Sensible defaults for each sport, so the plan needs no more than a format
export const defaultMatchLength: Record<Sport, MatchLength> = {
  cricket: { overs: 20 },
  kabaddi: { halfMinutes: 20 },
  football: { halfMinutes: 45 },
  basketball: {},
  wrestling: {},
};

// The sports scored live. The others still get fixtures and a result entered at the end.
export const scoredSports = ['cricket', 'kabaddi', 'football'] as const;
export const isScoredSport = (sport: Sport) => (scoredSports as readonly string[]).includes(sport);

export const matchStages = ['league', 'playoff'] as const;
export type MatchStage = (typeof matchStages)[number];

export const matchStatuses = ['scheduled', 'live', 'completed', 'abandoned'] as const;
export type MatchStatus = (typeof matchStatuses)[number];

// Where a playoff place comes from before it is known: the winner of an earlier match, or a
// finishing place in the league table
export type SlotSource = { winnerOf: number } | { leaguePlace: number };

export interface MatchSide {
  franchiseId: string | null;
  // What to show while the team is not yet known, e.g. "Winner of match 7"
  label: string;
  source: SlotSource | null;
}

// The sports whose results carry a score. Wrestling bouts only have a winner.
export const sportsWithScore = ['cricket', 'kabaddi', 'football', 'basketball'] as const;
export const hasScore = (sport: Sport) => (sportsWithScore as readonly string[]).includes(sport);

// One side's score: runs, goals or points. Cricket also keeps the wickets lost and the legal
// balls faced, which net run rate is worked out from.
export interface SideScore {
  total: number;
  wickets?: number;
  balls?: number;
}

export interface MatchScore {
  home: SideScore;
  away: SideScore;
  // Cricket: the side that batted first, which decides whether a win is by runs or wickets
  firstId?: string;
  // A knockout level at full time: the penalty shootout in football, the tie-breaker raids in
  // kabaddi
  shootout?: { home: number; away: number };
}

// The sports whose level knockouts are settled by a scored shootout
export const shootoutSports = ['football', 'kabaddi'] as const;
export const hasShootout = (sport: Sport) => (shootoutSports as readonly string[]).includes(sport);

export interface MatchResult {
  winnerId: string | null;
  // Set when the match was tied, drawn or abandoned
  outcome: 'win' | 'tie' | 'draw' | 'no_result';
  // A plain summary, e.g. "Mumbai won by 6 wickets"
  summary: string;
  // Results recorded before scores were kept, and abandoned matches, have none
  score?: MatchScore;
}

export const ALL_OUT = 10;

// Overs as cricket writes them, "19.4" being nineteen overs and four balls, to legal balls
export function ballsFromOvers(overs: string): number | null {
  const match = /^(\d{1,2})(?:\.([0-5]))?$/.exec(overs.trim());
  if (!match) return null;
  return Number(match[1]) * 6 + Number(match[2] ?? 0);
}

export const oversFromBalls = (balls: number) =>
  balls % 6 === 0 ? String(balls / 6) : `${Math.floor(balls / 6)}.${balls % 6}`;

// "184/6 (20)", or "176 (19.2)" when the side was all out
export const cricketScore = (side: SideScore) =>
  `${side.total}${side.wickets !== undefined && side.wickets < ALL_OUT ? `/${side.wickets}` : ''}${
    side.balls !== undefined ? ` (${oversFromBalls(side.balls)})` : ''
  }`;

export interface MatchSummary {
  id: string;
  number: number;
  stage: MatchStage;
  round: number;
  // Name of the round, e.g. "Round 3", "Semi-final 1", "Final"
  roundLabel: string;
  home: MatchSide;
  away: MatchSide;
  scheduledAt: string | null;
  venue: string | null;
  status: MatchStatus;
  result: MatchResult | null;
  // While the match is being scored live: the score so far
  live: MatchScore | null;
  // How many events the scorer has recorded; a client that holds this many is up to date
  seq: number;
}

// A player in a team's squad, as the scorer picks them
export interface SquadMember {
  id: string;
  name: string;
  role: string;
}

export interface TournamentTeam {
  franchiseId: string;
  name: string;
  code: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl: string | null;
}

export interface StandingRow {
  franchiseId: string;
  played: number;
  won: number;
  lost: number;
  // Ties, draws and no results
  shared: number;
  points: number;
  // Runs, goals or points for and against, from the matches that have a score
  scored: number;
  conceded: number;
  // Cricket only: runs per over scored less runs per over conceded; null until a scored match
  netRunRate: number | null;
  // Of the shared results, those with no result (abandoned)
  noResult: number;
  // Kabaddi: points picked up for losing narrowly
  bonus: number;
  // The last five league results, oldest first
  form: FormMark[];
}

// Won, lost, shared (a draw or a tie) and no result
export type FormMark = 'W' | 'L' | 'S' | 'N';

export interface TournamentDetail {
  id: string;
  auctionId: string;
  name: string;
  sport: Sport;
  status: TournamentStatus;
  plan: TournamentPlan;
  teams: TournamentTeam[];
  matches: MatchSummary[];
  // The league table so far, best first; empty for a straight knockout
  table: StandingRow[];
  // Only the auction's host records the score
  canScore: boolean;
  // Why the fixtures are not drawn yet, if they are not
  waitingFor: string | null;
}

export const scheduleMatchRequestSchema = z.object({
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
  venue: z.string().trim().max(80).nullable().optional(),
});

// Every change to a match is one event. The client gives each a fresh id, so a retry after a
// dropped connection is recorded once, and says how many events it has seen, so two screens
// scoring the same match cannot both write on top of the same moment.
export const matchEventRequestSchema = z.object({
  clientId: z.string().uuid(),
  expectedSeq: z.number().int().min(0),
  type: z
    .string()
    .regex(/^[a-z_]{2,30}$/)
    .max(30),
  payload: z.record(z.string(), z.unknown()).default({}),
});
export type MatchEventRequest = z.infer<typeof matchEventRequestSchema>;

// The lifecycle every sport shares; each sport adds its own events on top
export const commonMatchEvents = [
  'match_started',
  'match_ended',
  'match_abandoned',
  'undo',
] as const;

export interface MatchEvent {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
  recordedAt: string;
}

export interface MatchDetail {
  tournamentId: string;
  sport: Sport;
  length: MatchLength;
  match: MatchSummary;
  events: MatchEvent[];
  // Each team's squad, keyed by franchise id
  squads: Record<string, SquadMember[]>;
  canScore: boolean;
}

// A plan with the sport's usual match length filled in wherever the organiser left it open
export function planFor(sport: Sport, plan: TournamentPlan): TournamentPlan {
  const usual = defaultMatchLength[sport];
  // Only the measures this sport uses: overs chosen before the sport changed to football are dropped
  const length = Object.fromEntries(
    Object.keys(usual).map((key) => {
      const field = key as keyof MatchLength;
      return [field, plan.length[field] ?? usual[field]];
    }),
  ) as MatchLength;
  return { ...plan, length };
}
