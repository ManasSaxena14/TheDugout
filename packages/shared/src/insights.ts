import { z } from 'zod';
import {
  auctionFormats,
  auctionModes,
  currencies,
  type PlayerRole,
  playerRoles,
  type Sport,
  sports,
} from './auctions.js';

// Where a piece of writing came from: the language model, or the plain sentences the server
// writes when the model is switched off, slow or wrong. The numbers behind both are the same.
export type InsightSource = 'groq' | 'plain';

export const teamGrades = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'D'] as const;
export type TeamGrade = (typeof teamGrades)[number];

export interface ReviewPick {
  playerId: string;
  name: string;
  role: PlayerRole;
  price: number;
  rating: number | null;
  imageUrl: string | null;
}

// What a report card can say about a player in a squad:
// value: the most rating for the money, the best buy of their auction
// marquee: the most they paid for anyone
// star: the best player they got
// contested: the player they fought hardest for, by bids
// signing: one of their best other players, named so a card shows four
export const reviewPickKinds = ['value', 'marquee', 'star', 'contested', 'signing'] as const;
export type ReviewPickKind = (typeof reviewPickKinds)[number];

export const reviewPickLabels: Record<ReviewPickKind, string> = {
  value: 'Best buy',
  marquee: 'Biggest buy',
  star: 'Best player',
  contested: 'Hardest fought',
  signing: 'Key signing',
};

// One of up to four different players on a report card. A player who tops more than one list
// carries every label, so no label is ever given to someone who did not earn it.
export interface TeamPick extends ReviewPick {
  kinds: ReviewPickKind[];
  // Bids placed on the player in the room
  bids: number;
}

// One team's report card. The score, grade, picks and side are worked out by the server; only
// the verdict, strengths and gaps are put into words.
export interface TeamReview {
  franchiseId: string;
  grade: TeamGrade;
  // 0 to 100
  score: number;
  parts: { strength: number; value: number; balance: number; depth: number };
  verdict: string;
  strengths: string[];
  gaps: string[];
  // Up to four, in the order of reviewPickKinds
  picks: TeamPick[];
  side: ReviewPick[];
}

export interface AuctionReview {
  auctionId: string;
  source: InsightSource;
  story: { headline: string; body: string[] };
  // Best first
  teams: TeamReview[];
  createdAt: string;
}

// A broadcast line about a sale, sent to the room a moment after the hammer
export interface SaleCommentary {
  seq: number;
  playerId: string;
  line: string;
}

// A private note for a team's owner about the player under the hammer
export interface OwnerHint {
  playerId: string | null;
  text: string;
  source: InsightSource;
  // The facts the note is built on, shown beside it
  facts: {
    purse: number;
    spotsLeft: number;
    perSpot: number;
    // Where the server suggests stopping on this player
    limit: number | null;
    fills: string | null;
  };
}

export const tidyPlayersRequestSchema = z.object({
  csv: z.string().min(1, 'The file is empty').max(1_000_000, 'Keep the file under 1 MB'),
});

export interface TidyChange {
  kind: 'column' | 'role' | 'price';
  from: string;
  to: string;
  // How many cells the change touches
  count: number;
}

export interface TidyResult {
  csv: string;
  changes: TidyChange[];
  // What could not be matched to anything, left as it was for the organiser to fix
  unmatched: string[];
  source: InsightSource;
}

// Setting up a room by describing it in a sentence
export const roomAssistRequestSchema = z.object({
  text: z.string().trim().min(3, 'Describe the room in a few words').max(600, 'Keep it short'),
  presetId: z
    .string()
    .regex(/^[a-z0-9-]{1,60}$/)
    .optional(),
});

// What the description asked for. Only the fields it mentioned are filled in; the form keeps the
// rest as they were.
export const roomPlanSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  sport: z.enum(sports).optional(),
  teamCount: z.number().int().min(2).max(20).optional(),
  teamNames: z.array(z.string().trim().min(2).max(60)).max(20).optional(),
  currency: z.enum(currencies).optional(),
  purse: z.number().int().positive().optional(),
  squadMin: z.number().int().min(1).max(40).optional(),
  squadMax: z.number().int().min(1).max(40).optional(),
  overseasMax: z.number().int().min(0).max(40).nullable().optional(),
  bidSeconds: z.number().int().min(3).max(60).optional(),
  format: z.enum(auctionFormats).optional(),
  unsoldReturn: z.boolean().optional(),
  hideUpcoming: z.boolean().optional(),
  // Ready-made leagues only
  mode: z.enum(auctionModes).optional(),
  franchiseCode: z
    .string()
    .regex(/^[A-Z0-9]{2,5}$/)
    .nullable()
    .optional(),
});
export type RoomPlan = z.infer<typeof roomPlanSchema>;

export interface RoomAssist {
  plan: RoomPlan;
  // A sentence per field, so the organiser sees what was understood
  understood: string[];
  source: InsightSource;
}

export const isSport = (value: unknown): value is Sport =>
  (sports as readonly unknown[]).includes(value);
export const isPlayerRole = (value: unknown): value is PlayerRole =>
  (playerRoles as readonly unknown[]).includes(value);
