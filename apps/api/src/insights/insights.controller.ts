import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { roomAssistRequestSchema, tidyPlayersRequestSchema } from '@leagueforge/shared';
import { z } from 'zod';
import type { Actor } from '../auctions/auctions.service.js';
import { Auth, Membership } from '../common/decorators.js';
import { parseId, parseInput } from '../common/parse.js';
import type { AuthContext, MembershipContext } from '../common/request-context.js';
import { OrganizationGuard, RequirePermission } from '../organizations/organization.guard.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { AssistService } from './assist.service.js';
import { HintService } from './hint.service.js';
import { ReviewService } from './review.service.js';
import { TidyService } from './tidy.service.js';

const actorOf = (auth: AuthContext, membership: MembershipContext): Actor => ({
  userId: auth.userId,
  ...membership,
});
const hintQuery = z.object({ playerId: z.uuid().optional() });

@Controller('orgs/:orgId/auctions/:auctionId')
@UseGuards(OrganizationGuard)
export class InsightsController {
  constructor(
    private readonly reviews: ReviewService,
    private readonly hints: HintService,
    private readonly tidier: TidyService,
  ) {}

  @Get('review')
  @RequirePermission('auctions:read')
  async review(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
  ) {
    return {
      review: await this.reviews.review(actorOf(auth, membership), parseId(auctionId, 'Auction')),
    };
  }

  // Anyone in the league may ask; the service answers only the team's own owner
  @Get('franchises/:franchiseId/hint')
  @RequirePermission('auctions:read')
  @RateLimit('hint:user')
  async hint(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('franchiseId') franchiseId: string,
    @Query() query: unknown,
  ) {
    const { playerId } = parseInput(hintQuery, query);
    return {
      hint: await this.hints.hint(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseId(franchiseId, 'Team'),
        playerId ?? null,
      ),
    };
  }

  @Post('players/import/tidy')
  @HttpCode(200)
  @RequirePermission('auctions:manage')
  @RateLimit('assist:user')
  async tidy(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Body() body: unknown,
  ) {
    const { csv } = parseInput(tidyPlayersRequestSchema, body);
    return this.tidier.tidy(actorOf(auth, membership), parseId(auctionId, 'Auction'), csv);
  }
}

// Before an auction exists there is no league to check against, only a signed-in person
@Controller('assist')
export class AssistController {
  constructor(private readonly assist: AssistService) {}

  @Post('room')
  @HttpCode(200)
  @RateLimit('assist:user')
  async room(@Body() body: unknown) {
    const { text, presetId } = parseInput(roomAssistRequestSchema, body);
    return this.assist.room(text, presetId);
  }
}
