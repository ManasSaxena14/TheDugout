import { liveSettingsSchema, startRequestSchema } from '@thedugout/shared';
import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { Auth, Membership } from '../common/decorators.js';
import { parseId, parseInput } from '../common/parse.js';
import type { AuthContext, MembershipContext } from '../common/request-context.js';
import { OrganizationGuard, RequirePermission } from '../organizations/organization.guard.js';
import { LiveService } from './live.service.js';

const actorOf = (auth: AuthContext, membership: MembershipContext) => ({
  userId: auth.userId,
  ...membership,
});

// The auctioneer's controls. Every change is also pushed to the room over the live socket.
@Controller('orgs/:orgId/auctions/:auctionId/live')
@UseGuards(OrganizationGuard)
export class LiveController {
  constructor(private readonly live: LiveService) {}

  @Get()
  @RequirePermission('auctions:read')
  async snapshot(@Membership() membership: MembershipContext, @Param('auctionId') id: string) {
    return { snapshot: await this.live.snapshot(membership.orgId, parseId(id, 'Auction')) };
  }

  @Post('start')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async start(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
    @Body() body: unknown,
  ) {
    const { bots } = parseInput(startRequestSchema, body);
    return {
      snapshot: await this.live.start(actorOf(auth, membership), parseId(id, 'Auction'), bots),
    };
  }

  // Pace and visibility, changed while the auction runs
  @Post('settings')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async settings(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
    @Body() body: unknown,
  ) {
    return {
      snapshot: await this.live.updateSettings(
        actorOf(auth, membership),
        parseId(id, 'Auction'),
        parseInput(liveSettingsSchema, body),
      ),
    };
  }

  @Post('next')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async next(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
  ) {
    return { snapshot: await this.live.nextLot(actorOf(auth, membership), parseId(id, 'Auction')) };
  }

  @Post('sold')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async sold(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
  ) {
    return {
      snapshot: await this.live.closeNow(actorOf(auth, membership), parseId(id, 'Auction'), false),
    };
  }

  @Post('unsold')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async unsold(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
  ) {
    return {
      snapshot: await this.live.closeNow(actorOf(auth, membership), parseId(id, 'Auction'), true),
    };
  }

  @Post('pause')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async pause(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
  ) {
    return {
      snapshot: await this.live.pause(actorOf(auth, membership), parseId(id, 'Auction'), 'pause'),
    };
  }

  @Post('resume')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async resume(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
  ) {
    return {
      snapshot: await this.live.pause(actorOf(auth, membership), parseId(id, 'Auction'), 'resume'),
    };
  }

  @Post('end')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async end(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
  ) {
    return { snapshot: await this.live.end(actorOf(auth, membership), parseId(id, 'Auction')) };
  }

  @Post('undo')
  @HttpCode(200)
  @RequirePermission('auctions:run')
  async undo(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
  ) {
    return { snapshot: await this.live.undo(actorOf(auth, membership), parseId(id, 'Auction')) };
  }

  // Compares the room with the permanent record
  @Get('reconcile')
  @RequirePermission('auctions:run')
  async reconcile(@Membership() membership: MembershipContext, @Param('auctionId') id: string) {
    return this.live.reconcile(membership.orgId, parseId(id, 'Auction'));
  }

  // The event log, oldest first, for audit and replay
  @Get('events')
  @RequirePermission('auctions:read')
  async events(
    @Membership() membership: MembershipContext,
    @Param('auctionId') id: string,
    @Query() query: unknown,
  ) {
    const { after, limit } = parseInput(eventsQuerySchema, query);
    return {
      events: await this.live.events(membership.orgId, parseId(id, 'Auction'), after, limit),
    };
  }
}

const eventsQuerySchema = z.object({
  after: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
