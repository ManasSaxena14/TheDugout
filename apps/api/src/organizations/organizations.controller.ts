import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  createInvitationRequestSchema,
  createOrganizationRequestSchema,
  deleteOrganizationRequestSchema,
  tokenRequestSchema,
  transferOwnershipRequestSchema,
  updateMemberRequestSchema,
  updateOrganizationRequestSchema,
  isGuestEmail,
} from '@leagueforge/shared';
import { AppError } from '../common/app-error.js';
import { Auth, Client, type ClientInfo, Membership, Public } from '../common/decorators.js';
import { parseId, parseInput } from '../common/parse.js';
import type { AuthContext, MembershipContext } from '../common/request-context.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { OrganizationGuard, RequirePermission } from './organization.guard.js';
import { OrganizationsService } from './organizations.service.js';

const actorOf = (auth: AuthContext, membership: MembershipContext) => ({
  userId: auth.userId,
  ...membership,
});

@Controller('orgs')
@UseGuards(OrganizationGuard)
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Get()
  async list(@Auth() auth: AuthContext) {
    return { organizations: await this.organizations.list(auth.userId) };
  }

  @Post()
  async create(@Auth() auth: AuthContext, @Body() body: unknown, @Client() client: ClientInfo) {
    const { name } = parseInput(createOrganizationRequestSchema, body);
    return { organization: await this.organizations.create(auth.userId, name, client) };
  }

  @Get(':orgId')
  @RequirePermission('members:read')
  async get(@Auth() auth: AuthContext, @Membership() membership: MembershipContext) {
    return { organization: await this.organizations.get(actorOf(auth, membership)) };
  }

  @Patch(':orgId')
  @RequirePermission('org:update')
  async rename(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const { name } = parseInput(updateOrganizationRequestSchema, body);
    return {
      organization: await this.organizations.rename(actorOf(auth, membership), name, client),
    };
  }

  @Delete(':orgId')
  @HttpCode(204)
  @RequirePermission('org:delete')
  async remove(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const { confirmSlug } = parseInput(deleteOrganizationRequestSchema, body);
    await this.organizations.remove(actorOf(auth, membership), confirmSlug, client);
  }

  @Get(':orgId/members')
  @RequirePermission('members:read')
  async members(@Auth() auth: AuthContext, @Membership() membership: MembershipContext) {
    return { members: await this.organizations.members(actorOf(auth, membership)) };
  }

  @Patch(':orgId/members/:userId')
  @HttpCode(204)
  @RequirePermission('members:manage')
  async changeRole(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('userId') userId: string,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const { role } = parseInput(updateMemberRequestSchema, body);
    await this.organizations.changeRole(
      actorOf(auth, membership),
      parseId(userId, 'Member'),
      role,
      client,
    );
  }

  @Delete(':orgId/members/:userId')
  @HttpCode(204)
  @RequirePermission('members:manage')
  async removeMember(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('userId') userId: string,
    @Client() client: ClientInfo,
  ) {
    await this.organizations.removeMember(
      actorOf(auth, membership),
      parseId(userId, 'Member'),
      client,
    );
  }

  @Post(':orgId/leave')
  @HttpCode(204)
  @RequirePermission('members:read')
  async leave(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Client() client: ClientInfo,
  ) {
    await this.organizations.leave(actorOf(auth, membership), client);
  }

  @Post(':orgId/transfer-ownership')
  @HttpCode(204)
  @RequirePermission('org:transfer')
  async transfer(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    const { userId } = parseInput(transferOwnershipRequestSchema, body);
    await this.organizations.transferOwnership(actorOf(auth, membership), userId, client);
  }

  @Get(':orgId/invitations')
  @RequirePermission('invitations:manage')
  async invitations(@Auth() auth: AuthContext, @Membership() membership: MembershipContext) {
    return { invitations: await this.organizations.listInvitations(actorOf(auth, membership)) };
  }

  @Post(':orgId/invitations')
  @RequirePermission('invitations:manage')
  @RateLimit('invite:user')
  async invite(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Body() body: unknown,
    @Client() client: ClientInfo,
  ) {
    // A guest has no address of their own, so sending mail in their name is not allowed
    if (isGuestEmail(auth.email)) {
      throw new AppError('forbidden', 'Create an account to invite people');
    }
    const { email, role } = parseInput(createInvitationRequestSchema, body);
    return {
      invitation: await this.organizations.invite(actorOf(auth, membership), email, role, client),
    };
  }

  @Delete(':orgId/invitations/:invitationId')
  @HttpCode(204)
  @RequirePermission('invitations:manage')
  async revokeInvitation(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Param('invitationId') invitationId: string,
    @Client() client: ClientInfo,
  ) {
    await this.organizations.revokeInvitation(
      actorOf(auth, membership),
      parseId(invitationId, 'Invitation'),
      client,
    );
  }

  @Get(':orgId/audit-events')
  @RequirePermission('audit:read')
  async auditEvents(
    @Auth() auth: AuthContext,
    @Membership() membership: MembershipContext,
    @Query('before') before?: string,
  ) {
    const cursor = before && /^\d{1,18}$/.test(before) ? Number(before) : undefined;
    return this.organizations.auditEvents(actorOf(auth, membership), cursor);
  }
}

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Public()
  @Post('preview')
  @HttpCode(200)
  @RateLimit('token:ip')
  async preview(@Body() body: unknown) {
    const { token } = parseInput(tokenRequestSchema, body);
    return { invitation: await this.organizations.previewInvitation(token) };
  }

  @Post('accept')
  @HttpCode(200)
  @RateLimit('token:ip')
  async accept(@Auth() auth: AuthContext, @Body() body: unknown, @Client() client: ClientInfo) {
    const { token } = parseInput(tokenRequestSchema, body);
    return {
      organization: await this.organizations.acceptInvitation(
        auth.userId,
        auth.emailVerified,
        token,
        client,
      ),
    };
  }
}
