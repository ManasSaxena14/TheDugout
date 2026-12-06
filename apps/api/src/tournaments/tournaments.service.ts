import { Injectable } from '@nestjs/common';
import {
  can,
  commonMatchEvents,
  type MatchDetail,
  type MatchEvent,
  type MatchEventRequest,
  type MatchResult,
  type MatchSide,
  type MatchSummary,
  planFor,
  type SlotSource,
  type Sport,
  type TournamentDetail,
  type TournamentPlan,
  type TournamentPlanInput,
  tournamentPlanSchema,
  type TournamentTeam,
} from '@thedugout/shared';
import { and, asc, count, eq, gt, inArray } from 'drizzle-orm';
import { AuctionCache } from '../auctions/auction-cache.js';
import type { Actor } from '../auctions/auctions.service.js';
import { AppError, notFound } from '../common/app-error.js';
import { DatabaseService, type Transaction } from '../database/database.service.js';
import {
  auctions,
  franchises,
  matchEvents,
  matches,
  players,
  tournaments,
} from '../database/schema.js';
import { LiveHub } from '../live/live-hub.js';
import { drawFixtures } from './fixtures.js';
import { checkNext, effectiveEvents, lifecycleOf, type RecordedEvent } from './match-lifecycle.js';
import { pointsFor, standings } from './standings.js';

type AuctionRow = typeof auctions.$inferSelect;
type TournamentRow = typeof tournaments.$inferSelect;
type MatchRow = typeof matches.$inferSelect;

// The events every sport understands. Each sport's scoring module adds its own to this list.
const sportEvents: Record<Sport, readonly string[]> = {
  cricket: [],
  kabaddi: [],
  football: [],
  basketball: [],
  wrestling: [],
};

const ordinal = (n: number) => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};

const sourceLabel = (source: SlotSource | null) =>
  !source
    ? 'To be decided'
    : 'winnerOf' in source
      ? `Winner of match ${source.winnerOf}`
      : `${ordinal(source.leaguePlace)} in the league`;

// Runs the tournament that follows an auction: the draw, the fixtures and the record of every
// match. Only the auction's host scores; everyone in the league can follow along.
@Injectable()
export class TournamentsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly cache: AuctionCache,
    private readonly hub: LiveHub,
  ) {}

  // Adds a tournament to an auction created without one
  async create(
    actor: Actor,
    auctionId: string,
    input: TournamentPlanInput,
  ): Promise<TournamentDetail> {
    const plan = tournamentPlanSchema.parse(input);
    await this.tenant(actor, async (tx) => {
      const auction = await this.auction(tx, actor, auctionId, true);
      this.requireHost(actor, auction);
      const [existing] = await tx
        .select({ id: tournaments.id })
        .from(tournaments)
        .where(eq(tournaments.auctionId, auctionId));
      if (existing) throw new AppError('conflict', 'This auction already has a tournament');
      await tx.insert(tournaments).values({
        organizationId: actor.orgId,
        auctionId,
        format: plan.format,
        plan: planFor(auction.sport, plan),
      });
    });
    await this.cache.invalidate(actor.orgId, auctionId);
    return this.get(actor, auctionId);
  }

  // The tournament with its fixtures. The draw happens here, the first time anyone looks after
  // the auction has ended: it is done once, under a lock, so two people opening the page at the
  // same moment still get one schedule.
  async get(actor: Actor, auctionId: string): Promise<TournamentDetail> {
    const drawn = await this.tenant(actor, async (tx) => {
      const auction = await this.auction(tx, actor, auctionId, false);
      const tournament = await this.tournament(tx, auctionId, false);
      if (tournament.status !== 'planned' || auction.status !== 'completed') return false;
      const locked = await this.tournament(tx, auctionId, true);
      if (locked.status !== 'planned') return false;
      const teams = await this.playingTeams(tx, auctionId);
      if (teams.length < 2) return false;
      // A fair draw: the order teams are seeded in is random
      const order = teams.map((team) => team.id).sort(() => Math.random() - 0.5);
      const draft = drawFixtures(order, this.planOf(locked));
      await tx.insert(matches).values(
        draft.map((match) => ({
          organizationId: actor.orgId,
          tournamentId: locked.id,
          number: match.number,
          stage: match.stage,
          round: match.round,
          roundLabel: match.roundLabel,
          homeFranchiseId: match.home.franchiseId,
          awayFranchiseId: match.away.franchiseId,
          homeSource: match.home.source,
          awaySource: match.away.source,
        })),
      );
      await tx
        .update(tournaments)
        .set({ status: 'scheduled', updatedAt: new Date() })
        .where(eq(tournaments.id, locked.id));
      return true;
    });
    if (drawn) await this.cache.invalidate(actor.orgId, auctionId);
    return this.tenant(actor, (tx) => this.detail(tx, actor, auctionId));
  }

  async schedule(
    actor: Actor,
    auctionId: string,
    matchId: string,
    input: { scheduledAt?: string | null | undefined; venue?: string | null | undefined },
  ): Promise<TournamentDetail> {
    await this.tenant(actor, async (tx) => {
      const auction = await this.auction(tx, actor, auctionId, false);
      this.requireHost(actor, auction);
      const tournament = await this.tournament(tx, auctionId, false);
      const match = await this.match(tx, tournament.id, matchId, false);
      await tx
        .update(matches)
        .set({
          ...(input.scheduledAt !== undefined
            ? { scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null }
            : {}),
          ...(input.venue !== undefined ? { venue: input.venue || null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(matches.id, match.id));
    });
    return this.get(actor, auctionId);
  }

  async getMatch(
    actor: Actor,
    auctionId: string,
    matchId: string,
    after = 0,
  ): Promise<MatchDetail> {
    return this.tenant(actor, async (tx) => {
      const auction = await this.auction(tx, actor, auctionId, false);
      const tournament = await this.tournament(tx, auctionId, false);
      const match = await this.match(tx, tournament.id, matchId, false);
      const events = await tx
        .select()
        .from(matchEvents)
        .where(and(eq(matchEvents.matchId, match.id), gt(matchEvents.seq, after)))
        .orderBy(asc(matchEvents.seq));
      const names = await this.teamNames(tx, auctionId);
      return {
        tournamentId: tournament.id,
        sport: auction.sport,
        length: this.planOf(tournament).length,
        match: this.summary(match, names),
        events: events.map(toEvent),
        canScore: this.isHost(actor, auction),
      };
    });
  }

  // Records one event. The match row is locked, the client's id makes a repeat harmless, and the
  // sequence number it expects must be the next one, so nothing is written on top of a moment
  // the scorer has not seen.
  async record(
    actor: Actor,
    auctionId: string,
    matchId: string,
    input: MatchEventRequest,
  ): Promise<MatchDetail> {
    const written = await this.tenant(actor, async (tx) => {
      const auction = await this.auction(tx, actor, auctionId, false);
      this.requireHost(actor, auction);
      const tournament = await this.tournament(tx, auctionId, false);
      const match = await this.match(tx, tournament.id, matchId, true);

      const [repeat] = await tx
        .select({ seq: matchEvents.seq })
        .from(matchEvents)
        .where(and(eq(matchEvents.matchId, match.id), eq(matchEvents.clientId, input.clientId)));
      if (repeat) return false;
      if (input.expectedSeq !== match.seq) {
        throw new AppError(
          'conflict',
          'The score moved on since you last saw it. Refresh to catch up.',
          {
            seq: String(match.seq),
          },
        );
      }
      const allowed = [...commonMatchEvents, ...sportEvents[auction.sport]];
      if (!allowed.includes(input.type)) {
        throw new AppError('validation_failed', `${input.type} is not an event this match knows`);
      }
      if (!match.homeFranchiseId || !match.awayFranchiseId) {
        throw new AppError(
          'validation_failed',
          'Both teams must be known before the match is scored',
        );
      }

      const history = (
        await tx
          .select()
          .from(matchEvents)
          .where(eq(matchEvents.matchId, match.id))
          .orderBy(asc(matchEvents.seq))
      ).map(toEvent);
      const allowedNow = checkNext(history, input.type);
      if (!allowedNow.ok) throw new AppError('validation_failed', allowedNow.message);
      if (input.type === 'match_ended') {
        this.checkResult(input.payload, match);
      }
      // Abandoning a knockout match would leave the next round without a team, for good
      if (input.type === 'match_abandoned' && match.stage === 'playoff') {
        throw new AppError(
          'validation_failed',
          'A knockout match needs a winner. Record the result instead.',
        );
      }
      if (input.type === 'undo') await this.checkUndo(tx, tournament.id, match, history);

      const seq = match.seq + 1;
      await tx.insert(matchEvents).values({
        organizationId: actor.orgId,
        matchId: match.id,
        seq,
        clientId: input.clientId,
        type: input.type,
        payload: input.payload,
        recordedBy: actor.userId,
      });
      const { status, result } = lifecycleOf([
        ...history,
        { seq, type: input.type, payload: input.payload },
      ]);
      await tx
        .update(matches)
        .set({
          seq,
          status,
          result: result as unknown as Record<string, unknown> | null,
          updatedAt: new Date(),
        })
        .where(eq(matches.id, match.id));
      await this.settle(tx, tournament, auction.sport);
      return true;
    });
    const detail = await this.getMatch(actor, auctionId, matchId);
    if (written) {
      this.hub.emitMatch(auctionId, { matchId, seq: detail.match.seq });
    }
    return detail;
  }

  // --- internals -------------------------------------------------------------------------------

  // A knockout must have a winner; a league match may be shared
  private checkResult(payload: Record<string, unknown>, match: MatchRow): void {
    const result = payload as Partial<MatchResult>;
    const sides = [match.homeFranchiseId, match.awayFranchiseId];
    const outcomes = ['win', 'tie', 'draw', 'no_result'];
    if (!result.outcome || !outcomes.includes(result.outcome)) {
      throw new AppError('validation_failed', 'Say how the match ended');
    }
    if (result.outcome === 'win' && (!result.winnerId || !sides.includes(result.winnerId))) {
      throw new AppError('validation_failed', 'The winner must be one of the two teams');
    }
    if (result.outcome !== 'win' && result.winnerId) {
      throw new AppError('validation_failed', 'Only a win has a winner');
    }
    if (match.stage === 'playoff' && result.outcome !== 'win') {
      throw new AppError('validation_failed', 'A knockout match needs a winner');
    }
    if (
      typeof result.summary !== 'string' ||
      result.summary.trim().length === 0 ||
      result.summary.length > 160
    ) {
      throw new AppError('validation_failed', 'Add a short summary of the result');
    }
  }

  // Taking back a result is refused once a later match has started with the team it sent
  // through, since that match keeps its teams whatever happens before it
  private async checkUndo(
    tx: Transaction,
    tournamentId: string,
    match: MatchRow,
    history: RecordedEvent[],
  ): Promise<void> {
    const last = effectiveEvents(history).at(-1);
    if (last?.type !== 'match_ended' && last?.type !== 'match_abandoned') return;
    const rows = await tx.select().from(matches).where(eq(matches.tournamentId, tournamentId));
    const fedBy = (source: Record<string, number> | null) =>
      source !== null &&
      (source.winnerOf === match.number ||
        (match.stage === 'league' && source.leaguePlace !== undefined));
    const started = rows
      .filter((row) => row.seq > 0 && (fedBy(row.homeSource) || fedBy(row.awaySource)))
      .sort((a, b) => a.number - b.number)[0];
    if (started) {
      throw new AppError(
        'conflict',
        `Match ${started.number} has already started with this result. Undo that match first.`,
      );
    }
  }

  // After every change: fill playoff places that are now known, and keep the tournament's own
  // status in step. A playoff match that has started keeps its teams, whatever happens earlier.
  private async settle(tx: Transaction, tournament: TournamentRow, sport: Sport): Promise<void> {
    const rows = await tx
      .select()
      .from(matches)
      .where(eq(matches.tournamentId, tournament.id))
      .orderBy(asc(matches.number));
    const byNumber = new Map(rows.map((row) => [row.number, row]));
    const league = rows.filter((row) => row.stage === 'league');
    const leagueDone =
      league.length > 0 &&
      league.every((row) => row.status === 'completed' || row.status === 'abandoned');
    const table = leagueDone
      ? standings(
          [...new Set(league.flatMap((row) => [row.homeFranchiseId, row.awayFranchiseId]))].filter(
            (id): id is string => id !== null,
          ),
          league.map(asResult),
          pointsFor(sport),
        )
      : [];

    const resolve = (source: Record<string, number> | null): string | null => {
      if (!source) return null;
      if ('winnerOf' in source) {
        const earlier = byNumber.get(source.winnerOf);
        const result = earlier?.result as MatchResult | null | undefined;
        return earlier?.status === 'completed' ? (result?.winnerId ?? null) : null;
      }
      return table[(source.leaguePlace ?? 0) - 1]?.franchiseId ?? null;
    };
    for (const row of rows) {
      if (row.stage !== 'playoff' || row.seq > 0) continue;
      const home = row.homeSource ? resolve(row.homeSource) : row.homeFranchiseId;
      const away = row.awaySource ? resolve(row.awaySource) : row.awayFranchiseId;
      if (home !== row.homeFranchiseId || away !== row.awayFranchiseId) {
        await tx
          .update(matches)
          .set({ homeFranchiseId: home, awayFranchiseId: away, updatedAt: new Date() })
          .where(eq(matches.id, row.id));
      }
    }

    const fresh = await tx
      .select({ status: matches.status })
      .from(matches)
      .where(eq(matches.tournamentId, tournament.id));
    const over = fresh.every((row) => row.status === 'completed' || row.status === 'abandoned');
    const started = fresh.some((row) => row.status !== 'scheduled');
    const status = over ? 'completed' : started ? 'live' : 'scheduled';
    if (status !== tournament.status) {
      await tx
        .update(tournaments)
        .set({ status, updatedAt: new Date() })
        .where(eq(tournaments.id, tournament.id));
    }
  }

  private async detail(
    tx: Transaction,
    actor: Actor,
    auctionId: string,
  ): Promise<TournamentDetail> {
    const auction = await this.auction(tx, actor, auctionId, false);
    const tournament = await this.tournament(tx, auctionId, false);
    const rows = await tx
      .select()
      .from(matches)
      .where(eq(matches.tournamentId, tournament.id))
      .orderBy(asc(matches.number));
    const playing = tournament.status === 'planned' ? await this.playingTeams(tx, auctionId) : [];
    const inFixtures = new Set(rows.flatMap((row) => [row.homeFranchiseId, row.awayFranchiseId]));
    const all = await tx
      .select()
      .from(franchises)
      .where(eq(franchises.auctionId, auctionId))
      .orderBy(asc(franchises.name));
    const teams: TournamentTeam[] = all
      .filter((team) =>
        tournament.status === 'planned'
          ? playing.some((p) => p.id === team.id)
          : inFixtures.has(team.id),
      )
      .map((team) => ({
        franchiseId: team.id,
        name: team.name,
        code: team.code,
        primaryColor: team.primaryColor,
        secondaryColor: team.secondaryColor,
        logoUrl: team.logoUrl,
      }));
    const names = new Map(all.map((team) => [team.id, team.name]));
    const league = rows.filter((row) => row.stage === 'league');
    const table =
      league.length === 0
        ? []
        : standings(
            [
              ...new Set(league.flatMap((row) => [row.homeFranchiseId, row.awayFranchiseId])),
            ].filter((id): id is string => id !== null),
            league.map(asResult),
            pointsFor(auction.sport),
          );
    return {
      id: tournament.id,
      auctionId,
      name: auction.name,
      sport: auction.sport,
      status: tournament.status,
      plan: this.planOf(tournament),
      teams,
      matches: rows.map((row) => this.summary(row, names)),
      table,
      canScore: this.isHost(actor, auction),
      waitingFor:
        tournament.status !== 'planned'
          ? null
          : auction.status !== 'completed'
            ? 'The fixtures are drawn as soon as the auction ends.'
            : 'At least two teams need players before the fixtures can be drawn.',
    };
  }

  private summary(row: MatchRow, names: Map<string, string>): MatchSummary {
    const side = (
      franchiseId: string | null,
      source: Record<string, number> | null,
    ): MatchSide => ({
      franchiseId,
      source: (source as SlotSource | null) ?? null,
      label: franchiseId
        ? (names.get(franchiseId) ?? 'Team')
        : sourceLabel(source as SlotSource | null),
    });
    return {
      id: row.id,
      number: row.number,
      stage: row.stage,
      round: row.round,
      roundLabel: row.roundLabel,
      home: side(row.homeFranchiseId, row.homeSource),
      away: side(row.awayFranchiseId, row.awaySource),
      scheduledAt: row.scheduledAt?.toISOString() ?? null,
      venue: row.venue,
      status: row.status,
      result: (row.result as unknown as MatchResult | null) ?? null,
      seq: row.seq,
    };
  }

  // The teams that take part: those that bought at least one player
  private async playingTeams(tx: Transaction, auctionId: string) {
    const rows = await tx
      .select({ id: players.franchiseId, size: count() })
      .from(players)
      .where(and(eq(players.auctionId, auctionId), eq(players.status, 'sold')))
      .groupBy(players.franchiseId);
    const ids = rows.filter((row) => row.id && row.size > 0).map((row) => row.id!);
    if (ids.length === 0) return [];
    return tx
      .select({ id: franchises.id })
      .from(franchises)
      .where(inArray(franchises.id, ids))
      .orderBy(asc(franchises.name));
  }

  private async teamNames(tx: Transaction, auctionId: string) {
    const rows = await tx
      .select({ id: franchises.id, name: franchises.name })
      .from(franchises)
      .where(eq(franchises.auctionId, auctionId));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  private planOf(row: TournamentRow): TournamentPlan {
    return tournamentPlanSchema.parse(row.plan);
  }

  // The host is whoever created the auction. An auction whose creator has left falls to anyone
  // who may manage auctions in the league.
  private isHost(actor: Actor, auction: AuctionRow): boolean {
    return auction.createdBy
      ? auction.createdBy === actor.userId
      : can(actor.role, 'auctions:manage');
  }

  private requireHost(actor: Actor, auction: AuctionRow): void {
    if (!this.isHost(actor, auction)) {
      throw new AppError('forbidden', 'Only the host of this auction can do this');
    }
  }

  private async auction(tx: Transaction, actor: Actor, auctionId: string, lock: boolean) {
    const query = tx
      .select()
      .from(auctions)
      .where(and(eq(auctions.id, auctionId), eq(auctions.organizationId, actor.orgId)));
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw notFound('Auction');
    return row;
  }

  private async tournament(tx: Transaction, auctionId: string, lock: boolean) {
    const query = tx.select().from(tournaments).where(eq(tournaments.auctionId, auctionId));
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw notFound('Tournament');
    return row;
  }

  private async match(tx: Transaction, tournamentId: string, matchId: string, lock: boolean) {
    const query = tx
      .select()
      .from(matches)
      .where(and(eq(matches.id, matchId), eq(matches.tournamentId, tournamentId)));
    const [row] = lock ? await query.for('update') : await query;
    if (!row) throw notFound('Match');
    return row;
  }

  private tenant<T>(actor: Actor, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, fn);
  }
}

const toEvent = (row: typeof matchEvents.$inferSelect): MatchEvent => ({
  seq: row.seq,
  type: row.type,
  payload: row.payload,
  recordedAt: row.recordedAt.toISOString(),
});

const asResult = (row: MatchRow) => ({
  homeId: row.homeFranchiseId,
  awayId: row.awayFranchiseId,
  status: row.status,
  result: (row.result as unknown as MatchResult | null) ?? null,
});
