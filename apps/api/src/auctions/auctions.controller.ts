import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  auctionStatusRequestSchema,
  createAuctionRequestSchema,
  franchiseInputSchema,
  importPlayersRequestSchema,
  playerInputSchema,
  playerListQuerySchema,
  updateAuctionRequestSchema,
  teamSheetRequestSchema,
  updateFranchiseRequestSchema,
  updatePlayerRequestSchema,
} from '@leagueforge/shared';
import { Auth, Client, type ClientInfo, Membership } from '../common/decorators.js';
import { parseId, parseInput } from '../common/parse.js';
import type { AuthContext, MembershipContext } from '../common/request-context.js';
import { OrganizationGuard, RequirePermission } from '../organizations/organization.guard.js';
import type { FastifyReply } from 'fastify';
import { type Actor, AuctionsService } from './auctions.service.js';
import { ReportsService } from './reports.service.js';
import { TeamSheetsService } from './team-sheets.service.js';

const actorOf = (auth: AuthContext, membership: MembershipContext): Actor => ({
  userId: auth.userId,
  ...membership,
});

@Controller('orgs/:orgId')
@UseGuards(OrganizationGuard)
export class AuctionsController {
  constructor(
    private readonly auctions: AuctionsService,
    private readonly reports: ReportsService,
    private readonly sheets: TeamSheetsService,
  ) {}

  @Get('auction-presets')
  @RequirePermission('auctions:manage')
  presets() {
    return { presets: this.auctions.listPresets() };
  }

  @Get('auctions')
  @RequirePermission('auctions:read')
  async list(@Auth() auth: AuthContext, @Membership() membership: MembershipContext) {
    return { auctions: await this.auctions.list(actorOf(auth, membership)) };
  }

  @Post('auctions')
  @RequirePermission('auctions:manage')
  async create(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const input = parseInput(createAuctionRequestSchema, body);
    return { auction: await this.auctions.create(actorOf(auth, membership), input, client) };
  }

  @Get('auctions/:auctionId')
  @RequirePermission('auctions:read')
  async get(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
  ) {
    return {
      auction: await this.auctions.get(actorOf(auth, membership), parseId(auctionId, 'Auction')),
    };
  }

  @Get('auctions/:auctionId/report')
  @RequirePermission('auctions:read')
  async report(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
  ) {
    return {
      report: await this.reports.report(actorOf(auth, membership), parseId(auctionId, 'Auction')),
    };
  }

  @Get('auctions/:auctionId/report.csv')
  @RequirePermission('auctions:read')
  async reportCsv(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<string> {
    const file = await this.reports.csv(actorOf(auth, membership), parseId(auctionId, 'Auction'));
    void reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${file.name}"`)
      .header('cache-control', 'no-store');
    return file.body;
  }

  @Patch('auctions/:auctionId')
  @RequirePermission('auctions:manage')
  async update(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const input = parseInput(updateAuctionRequestSchema, body);
    return {
      auction: await this.auctions.update(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        input,
        client,
      ),
    };
  }

  @Post('auctions/:auctionId/status')
  @HttpCode(200)
  @RequirePermission('auctions:manage')
  async setStatus(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const input = parseInput(auctionStatusRequestSchema, body);
    return {
      auction: await this.auctions.setStatus(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        input,
        client,
      ),
    };
  }

  @Delete('auctions/:auctionId')
  @HttpCode(204)
  @RequirePermission('auctions:manage')
  async remove(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Client() client: ClientInfo,
  ) {
    await this.auctions.remove(actorOf(auth, membership), parseId(auctionId, 'Auction'), client);
  }

  @Post('auctions/:auctionId/franchises')
  @RequirePermission('auctions:manage')
  async addFranchise(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const input = parseInput(franchiseInputSchema, body);
    return {
      auction: await this.auctions.addFranchise(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        input,
        client,
      ),
    };
  }

  @Patch('auctions/:auctionId/franchises/:franchiseId')
  @RequirePermission('auctions:manage')
  async updateFranchise(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('franchiseId') franchiseId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const input = parseInput(updateFranchiseRequestSchema, body);
    return {
      auction: await this.auctions.updateFranchise(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseId(franchiseId, 'Team'),
        input,
        client,
      ),
    };
  }

  @Get('auctions/:auctionId/lineups')
  @RequirePermission('auctions:read')
  async lineups(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
  ) {
    return this.sheets.lineups(actorOf(auth, membership), parseId(auctionId, 'Auction'));
  }

  @Get('auctions/:auctionId/franchises/:franchiseId/sheet')
  @RequirePermission('auctions:read')
  async teamSheet(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('franchiseId') franchiseId: string,
  ) {
    return this.sheets.get(
      actorOf(auth, membership),
      parseId(auctionId, 'Auction'),
      parseId(franchiseId, 'Team'),
    );
  }

  // Readers may call this; the service lets through only the team's owner and the organisers
  @Put('auctions/:auctionId/franchises/:franchiseId/sheet')
  @RequirePermission('auctions:read')
  async saveTeamSheet(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('franchiseId') franchiseId: string,
    @Body() body: unknown,
  ) {
    return this.sheets.save(
      actorOf(auth, membership),
      parseId(auctionId, 'Auction'),
      parseId(franchiseId, 'Team'),
      parseInput(teamSheetRequestSchema, body),
    );
  }

  @Delete('auctions/:auctionId/franchises/:franchiseId')
  @RequirePermission('auctions:manage')
  async removeFranchise(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('franchiseId') franchiseId: string,
    @Client() client: ClientInfo,
  ) {
    return {
      auction: await this.auctions.removeFranchise(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseId(franchiseId, 'Team'),
        client,
      ),
    };
  }

  @Get('auctions/:auctionId/players')
  @RequirePermission('auctions:read')
  async players(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Query() query: unknown,
  ) {
    return this.auctions.listPlayers(
      actorOf(auth, membership),
      parseId(auctionId, 'Auction'),
      parseInput(playerListQuerySchema, query),
    );
  }

  @Post('auctions/:auctionId/players')
  @RequirePermission('auctions:manage')
  async addPlayer(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const input = parseInput(playerInputSchema, body);
    return {
      player: await this.auctions.addPlayer(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        input,
        client,
      ),
    };
  }

  @Post('auctions/:auctionId/players/import')
  @HttpCode(200)
  @RequirePermission('auctions:manage')
  async importPlayers(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const { csv } = parseInput(importPlayersRequestSchema, body);
    return this.auctions.importPlayers(
      actorOf(auth, membership),
      parseId(auctionId, 'Auction'),
      csv,
      client,
    );
  }

  @Patch('auctions/:auctionId/players/:playerId')
  @RequirePermission('auctions:manage')
  async updatePlayer(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('playerId') playerId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const input = parseInput(updatePlayerRequestSchema, body);
    return {
      player: await this.auctions.updatePlayer(
        actorOf(auth, membership),
        parseId(auctionId, 'Auction'),
        parseId(playerId, 'Player'),
        input,
        client,
      ),
    };
  }

  @Delete('auctions/:auctionId/players/:playerId')
  @HttpCode(204)
  @RequirePermission('auctions:manage')
  async removePlayer(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('auctionId') auctionId: string,
    @Param('playerId') playerId: string,
    @Client() client: ClientInfo,
  ) {
    await this.auctions.removePlayer(
      actorOf(auth, membership),
      parseId(auctionId, 'Auction'),
      parseId(playerId, 'Player'),
      client,
    );
  }
}
