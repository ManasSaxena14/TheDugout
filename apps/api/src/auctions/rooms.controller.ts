import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { joinCodeSchema, joinRoomRequestSchema } from '@leagueforge/shared';
import { Auth, Client, type ClientInfo, Membership, Public } from '../common/decorators.js';
import { parseId, parseInput } from '../common/parse.js';
import type { AuthContext, MembershipContext } from '../common/request-context.js';
import { OrganizationGuard, RequirePermission } from '../organizations/organization.guard.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { AuctionsService } from './auctions.service.js';
import { RoomsService } from './rooms.service.js';

// A room's share link: anyone may look, and anyone signed in (a guest too) may join
@Controller('rooms/:code')
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Public()
  @Get()
  @RateLimit('room:ip')
  async preview(@Param('code') code: string) {
    return { room: await this.rooms.preview(parseInput(joinCodeSchema, code)) };
  }

  @Post('join')
  @HttpCode(200)
  @RateLimit('room:ip')
  async join(
    @Auth() auth: AuthContext,
    @Param('code') code: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    return this.rooms.join(
      auth.userId,
      parseInput(joinCodeSchema, code),
      parseInput(joinRoomRequestSchema, body),
      client,
    );
  }
}

// Members picking a team for themselves, or giving it up, before the bidding starts
@Controller('orgs/:orgId/auctions/:auctionId/franchises/:franchiseId/claim')
@UseGuards(OrganizationGuard)
export class TeamClaimsController {
  constructor(
    private readonly rooms: RoomsService,
    private readonly auctions: AuctionsService,
  ) {}

  @Post()
  @HttpCode(200)
  @RequirePermission('auctions:read')
  async claim(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('franchiseId') franchiseId: string,
    @Client() client: ClientInfo,
  ) {
    const id = parseId(auctionId, 'Auction');
    await this.rooms.claim(auth.userId, membership.orgId, id, parseId(franchiseId, 'Team'), client);
    return { auction: await this.auctions.get({ userId: auth.userId, ...membership }, id) };
  }

  @Delete()
  @RequirePermission('auctions:read')
  async release(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('franchiseId') franchiseId: string,
    @Client() client: ClientInfo,
  ) {
    const id = parseId(auctionId, 'Auction');
    await this.rooms.release(
      auth.userId,
      membership.orgId,
      id,
      parseId(franchiseId, 'Team'),
      client,
    );
    return { auction: await this.auctions.get({ userId: auth.userId, ...membership }, id) };
  }
}
