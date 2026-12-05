import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  matchEventRequestSchema,
  scheduleMatchRequestSchema,
  tournamentPlanSchema,
} from '@leagueforge/shared';
import { z } from 'zod';
import type { Actor } from '../auctions/auctions.service.js';
import { Auth, Membership } from '../common/decorators.js';
import { parseId, parseInput } from '../common/parse.js';
import type { AuthContext, MembershipContext } from '../common/request-context.js';
import { OrganizationGuard, RequirePermission } from '../organizations/organization.guard.js';
import { TournamentsService } from './tournaments.service.js';

const actorOf = (auth: AuthContext, membership: MembershipContext): Actor => ({
  userId: auth.userId,
  ...membership,
});
const afterQuery = z.object({ after: z.coerce.number().int().min(0).default(0) });

// Reading is open to everyone in the league; every write checks that it comes from the host
@Controller('orgs/:orgId/auctions/:auctionId/tournament')
@UseGuards(OrganizationGuard)
export class TournamentsController {
  constructor(private readonly tournaments: TournamentsService) {}

  @Get()
  @RequirePermission('auctions:read')
  async get(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
  ) {
    return {
      tournament: await this.tournaments.get(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
      ),
    };
  }

  @Post()
  @RequirePermission('auctions:read')
  async create(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Body() body: unknown,
  ) {
    return {
      tournament: await this.tournaments.create(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseInput(tournamentPlanSchema, body),
      ),
    };
  }

  @Patch('matches/:matchId')
  @RequirePermission('auctions:read')
  async schedule(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('matchId') matchId: string,
    @Body() body: unknown,
  ) {
    return {
      tournament: await this.tournaments.schedule(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseId(matchId, 'Match'),
        parseInput(scheduleMatchRequestSchema, body),
      ),
    };
  }

  @Get('matches/:matchId')
  @RequirePermission('auctions:read')
  async match(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('matchId') matchId: string,
    @Query() query: unknown,
  ) {
    return {
      match: await this.tournaments.getMatch(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseId(matchId, 'Match'),
        parseInput(afterQuery, query).after,
      ),
    };
  }

  @Post('matches/:matchId/events')
  @HttpCode(200)
  @RequirePermission('auctions:read')
  async record(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('matchId') matchId: string,
    @Body() body: unknown,
  ) {
    return {
      match: await this.tournaments.record(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseId(matchId, 'Match'),
        parseInput(matchEventRequestSchema, body),
      ),
    };
  }
}
