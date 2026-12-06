import {
  bigint,
  boolean,
  customType,
  date,
  inet,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Role } from '@thedugout/shared';
import { sql } from 'drizzle-orm';

const citext = customType<{ data: string }>({ dataType: () => 'citext' });
const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

// Local copy of Neon Auth users; the id is Neon's user id
export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: citext('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  emailVerified: boolean('email_verified').notNull().default(false),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const emailOutbox = pgTable('email_outbox', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  recipient: citext('recipient').notNull(),
  subject: text('subject').notNull(),
  bodyText: text('body_text'),
  bodyHtml: text('body_html'),
  status: text('status', { enum: ['pending', 'sending', 'sent', 'failed'] })
    .notNull()
    .default('pending'),
  attempts: integer('attempts').notNull().default(0),
  availableAt: timestamptz('available_at').notNull().defaultNow(),
  lockedUntil: timestamptz('locked_until'),
  lastError: text('last_error'),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  sentAt: timestamptz('sent_at'),
});

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: citext('slug').notNull().unique(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const memberships = pgTable(
  'memberships',
  {
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<Role>().notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.organizationId, table.userId] })],
);

export const invitations = pgTable('invitations', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  email: citext('email').notNull(),
  role: text('role', { enum: ['organiser', 'auctioneer', 'team_owner', 'viewer'] }).notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  expiresAt: timestamptz('expires_at').notNull(),
  acceptedAt: timestamptz('accepted_at'),
  acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
  revokedAt: timestamptz('revoked_at'),
});

export const auditEvents = pgTable('audit_events', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  organizationId: uuid('organization_id').references(() => organizations.id, {
    onDelete: 'cascade',
  }),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  ipAddress: inet('ip_address'),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export interface IncrementBandRow {
  upTo: number | null;
  step: number;
}

export const auctions = pgTable('auctions', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  status: text('status', { enum: ['draft', 'ready', 'live', 'paused', 'completed'] })
    .notNull()
    .default('draft'),
  purse: bigint('purse', { mode: 'number' }).notNull(),
  squadMin: integer('squad_min').notNull(),
  squadMax: integer('squad_max').notNull(),
  overseasMax: integer('overseas_max').notNull(),
  homeCountry: text('home_country').notNull(),
  increments: jsonb('increments').$type<IncrementBandRow[]>().notNull(),
  format: text('format', { enum: ['open', 'sealed'] })
    .notNull()
    .default('open'),
  sport: text('sport', { enum: ['cricket', 'football', 'kabaddi', 'basketball', 'wrestling'] })
    .notNull()
    .default('cricket'),
  currency: text('currency', { enum: ['INR', 'EUR', 'GBP', 'USD', 'AUD'] })
    .notNull()
    .default('INR'),
  presetId: text('preset_id'),
  bidSeconds: integer('bid_seconds'),
  openSeconds: integer('open_seconds'),
  breakSeconds: integer('break_seconds'),
  unsoldReturn: boolean('unsold_return').notNull().default(true),
  hideUpcoming: boolean('hide_upcoming').notNull().default(false),
  mode: text('mode', { enum: ['mega', 'mini', 'small'] }),
  kind: text('kind', { enum: ['auction', 'tournament'] })
    .notNull()
    .default('auction'),
  // Filled in by the database with a random code when the auction is created
  joinCode: text('join_code')
    .notNull()
    .default(sql`substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)`),
  version: integer('version').notNull().default(1),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const franchises = pgTable('franchises', {
  id: uuid('id').primaryKey().defaultRandom(),
  auctionId: uuid('auction_id').notNull(),
  organizationId: uuid('organization_id').notNull(),
  name: text('name').notNull(),
  code: text('code').notNull(),
  primaryColor: text('primary_color').notNull(),
  secondaryColor: text('secondary_color').notNull(),
  logoUrl: text('logo_url'),
  position: integer('position'),
  ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
  // Bid for by the server for a team nobody took, chosen when the auction starts
  bot: boolean('bot').notNull().default(false),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const players = pgTable('players', {
  id: uuid('id').primaryKey().defaultRandom(),
  auctionId: uuid('auction_id').notNull(),
  organizationId: uuid('organization_id').notNull(),
  externalRef: text('external_ref').notNull(),
  lot: integer('lot').notNull(),
  name: text('name').notNull(),
  role: text('role', {
    enum: [
      'batter',
      'wicket_keeper',
      'all_rounder',
      'bowler',
      'goalkeeper',
      'defender',
      'midfielder',
      'forward',
      'coach',
      'raider',
      'kabaddi_defender',
      'kabaddi_all_rounder',
      'point_guard',
      'shooting_guard',
      'small_forward',
      'power_forward',
      'center',
      'powerhouse',
      'high_flyer',
      'technician',
      'brawler',
    ],
  }).notNull(),
  country: text('country').notNull(),
  overseas: boolean('overseas').notNull(),
  capped: boolean('capped').notNull(),
  basePrice: bigint('base_price', { mode: 'number' }).notNull(),
  setName: text('set_name'),
  imageUrl: text('image_url'),
  rating: integer('rating'),
  style: text('style', { enum: ['pace', 'spin'] }),
  stats: jsonb('stats').$type<Record<string, unknown>>(),
  status: text('status', { enum: ['available', 'sold', 'unsold'] })
    .notNull()
    .default('available'),
  franchiseId: uuid('franchise_id'),
  soldPrice: bigint('sold_price', { mode: 'number' }),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const teamSheets = pgTable('team_sheets', {
  franchiseId: uuid('franchise_id').primaryKey(),
  auctionId: uuid('auction_id').notNull(),
  organizationId: uuid('organization_id').notNull(),
  sheet: jsonb('sheet').$type<Record<string, unknown>>().notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const purseLedger = pgTable('purse_ledger', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  txnId: uuid('txn_id').notNull(),
  organizationId: uuid('organization_id').notNull(),
  auctionId: uuid('auction_id').notNull(),
  franchiseId: uuid('franchise_id').notNull(),
  account: text('account', { enum: ['purse', 'held', 'treasury'] }).notNull(),
  kind: text('kind', {
    enum: ['allocation', 'adjustment', 'hold', 'release', 'settlement'],
  }).notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const bids = pgTable('bids', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  organizationId: uuid('organization_id').notNull(),
  auctionId: uuid('auction_id').notNull(),
  playerId: uuid('player_id').notNull(),
  franchiseId: uuid('franchise_id').notNull(),
  amount: bigint('amount', { mode: 'number' }).notNull(),
  seq: integer('seq').notNull(),
  placedBy: uuid('placed_by'),
  placedAt: timestamptz('placed_at').notNull(),
});

export const auctionEvents = pgTable('auction_events', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  organizationId: uuid('organization_id').notNull(),
  auctionId: uuid('auction_id').notNull(),
  seq: integer('seq').notNull(),
  type: text('type', {
    enum: ['open', 'bid', 'seal', 'sold', 'unsold', 'pause', 'resume', 'end', 'undo'],
  }).notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  occurredAt: timestamptz('occurred_at').notNull(),
});

export const auctionSnapshots = pgTable('auction_snapshots', {
  auctionId: uuid('auction_id').notNull(),
  organizationId: uuid('organization_id').notNull(),
  seq: integer('seq').notNull(),
  state: jsonb('state').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const auctionReviews = pgTable('auction_reviews', {
  auctionId: uuid('auction_id').primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  review: jsonb('review').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
});

export const tournaments = pgTable('tournaments', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  auctionId: uuid('auction_id').notNull(),
  format: text('format', { enum: ['league', 'knockout', 'league_knockout'] }).notNull(),
  plan: jsonb('plan').$type<Record<string, unknown>>().notNull(),
  status: text('status', { enum: ['planned', 'scheduled', 'live', 'completed'] })
    .notNull()
    .default('planned'),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const matches = pgTable('matches', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  tournamentId: uuid('tournament_id').notNull(),
  number: integer('number').notNull(),
  stage: text('stage', { enum: ['league', 'playoff'] }).notNull(),
  round: integer('round').notNull(),
  roundLabel: text('round_label').notNull(),
  homeFranchiseId: uuid('home_franchise_id'),
  awayFranchiseId: uuid('away_franchise_id'),
  homeSource: jsonb('home_source').$type<Record<string, number>>(),
  awaySource: jsonb('away_source').$type<Record<string, number>>(),
  scheduledAt: timestamptz('scheduled_at'),
  venue: text('venue'),
  status: text('status', { enum: ['scheduled', 'live', 'completed', 'abandoned'] })
    .notNull()
    .default('scheduled'),
  result: jsonb('result').$type<Record<string, unknown>>(),
  seq: integer('seq').notNull().default(0),
  createdAt: timestamptz('created_at').notNull().defaultNow(),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});

export const matchEvents = pgTable('match_events', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  organizationId: uuid('organization_id').notNull(),
  matchId: uuid('match_id').notNull(),
  seq: integer('seq').notNull(),
  clientId: uuid('client_id').notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  recordedBy: uuid('recorded_by'),
  recordedAt: timestamptz('recorded_at').notNull().defaultNow(),
});

export const usageEvents = pgTable(
  'usage_events',
  {
    kind: text('kind', { enum: ['auction_run', 'match_played'] }).notNull(),
    subjectId: uuid('subject_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    month: date('month').notNull(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.subjectId] })],
);
