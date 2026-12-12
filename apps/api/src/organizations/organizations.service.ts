import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  type AuditEventSummary,
  canAssignRole,
  canRemoveMember,
  type CreatedInvitation,
  type InvitableRole,
  type InvitationPreview,
  type InvitationSummary,
  type MemberSummary,
  type OrganizationDetail,
  type OrganizationSummary,
  type Role,
  roleLabels,
} from '@thedugout/shared';
import { and, count, desc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service.js';
import { INVITATION_TTL_MS } from '../auth/auth.constants.js';
import { forgetMembership } from './organization.guard.js';
import { AppError } from '../common/app-error.js';
import { hashToken, randomToken } from '../common/crypto.js';
import type { ClientInfo } from '../common/decorators.js';
import type { MembershipContext } from '../common/request-context.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { DatabaseService, type Transaction } from '../database/database.service.js';
import {
  auctions,
  auditEvents,
  franchises,
  invitations,
  memberships,
  organizations,
  users,
} from '../database/schema.js';
import { OutboxService } from '../email/outbox.service.js';
import { templates } from '../email/templates.js';
import { generateSlug } from './slug.js';

const UNIQUE_VIOLATION = '23505';
const AUDIT_PAGE_SIZE = 50;

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } }).cause?.code === UNIQUE_VIOLATION ||
  (error as { code?: string }).code === UNIQUE_VIOLATION;

interface Actor extends MembershipContext {
  userId: string;
}

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(userId: string): Promise<OrganizationSummary[]> {
    const rows = await this.database.withTenant({ userId }, (tx) =>
      tx
        .select({ organization: organizations, role: memberships.role })
        .from(memberships)
        .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
        .where(eq(memberships.userId, userId))
        .orderBy(organizations.name),
    );
    return rows.map(({ organization, role }) => this.toSummary(organization, role));
  }

  async create(userId: string, name: string, client: ClientInfo): Promise<OrganizationDetail> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const orgId = randomUUID();
      try {
        return await this.database.withTenant({ userId, orgId }, async (tx) => {
          const [organization] = await tx
            .insert(organizations)
            .values({ id: orgId, name, slug: generateSlug(name), createdBy: userId })
            .returning();
          await tx.insert(memberships).values({ organizationId: orgId, userId, role: 'owner' });
          await this.audit.record(tx, {
            action: 'org.created',
            actorUserId: userId,
            organizationId: orgId,
            targetType: 'organization',
            targetId: orgId,
            ip: client.ip,
          });
          return { ...this.toSummary(organization!, 'owner'), memberCount: 1 };
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new AppError('conflict', 'Could not create the organisation. Try again.');
  }

  async get(actor: Actor): Promise<OrganizationDetail> {
    return this.inOrg(actor, async (tx) => {
      const organization = await this.loadOrganization(tx, actor.orgId);
      const [{ total }] = (await tx
        .select({ total: count() })
        .from(memberships)
        .where(eq(memberships.organizationId, actor.orgId))) as [{ total: number }];
      return { ...this.toSummary(organization, actor.role), memberCount: total };
    });
  }

  async rename(actor: Actor, name: string, client: ClientInfo): Promise<OrganizationDetail> {
    await this.inOrg(actor, async (tx) => {
      await tx
        .update(organizations)
        .set({ name, updatedAt: new Date() })
        .where(eq(organizations.id, actor.orgId));
      await this.record(tx, actor, client, 'org.renamed', 'organization', actor.orgId, { name });
    });
    return this.get(actor);
  }

  async remove(actor: Actor, confirmSlug: string, client: ClientInfo): Promise<void> {
    await this.inOrg(actor, async (tx) => {
      const organization = await this.loadOrganization(tx, actor.orgId);
      if (organization.slug !== confirmSlug.trim().toLowerCase()) {
        throw new AppError('validation_failed', 'Check the highlighted fields', {
          confirmSlug: 'Type the organisation ID exactly to confirm',
        });
      }
      await tx.delete(organizations).where(eq(organizations.id, actor.orgId));
      // Kept outside the organisation so the record survives the cascade
      await this.audit.record(tx, {
        action: 'org.deleted',
        actorUserId: actor.userId,
        targetType: 'organization',
        targetId: actor.orgId,
        metadata: { name: organization.name, slug: organization.slug },
        ip: client.ip,
      });
    });
  }

  async members(actor: Actor): Promise<MemberSummary[]> {
    const rows = await this.inOrg(actor, (tx) =>
      tx
        .select({
          userId: users.id,
          displayName: users.displayName,
          email: users.email,
          role: memberships.role,
          joinedAt: memberships.createdAt,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(eq(memberships.organizationId, actor.orgId))
        .orderBy(
          sql`array_position(array['owner','organiser','auctioneer','team_owner','viewer'], ${memberships.role})`,
          users.displayName,
        ),
    );
    return rows.map((row) => ({ ...row, joinedAt: row.joinedAt.toISOString() }));
  }

  async changeRole(actor: Actor, targetUserId: string, role: Role, client: ClientInfo) {
    if (targetUserId === actor.userId) {
      throw new AppError('forbidden', 'You cannot change your own role');
    }
    await this.inOrg(actor, async (tx) => {
      const target = await this.loadMembership(tx, actor.orgId, targetUserId);
      if (!canAssignRole(actor.role, target.role, role)) {
        throw new AppError('forbidden', 'Your role does not allow this change');
      }
      await tx
        .update(memberships)
        .set({ role, updatedAt: new Date() })
        .where(
          and(eq(memberships.organizationId, actor.orgId), eq(memberships.userId, targetUserId)),
        );
      await this.record(tx, actor, client, 'member.role_changed', 'user', targetUserId, {
        from: target.role,
        to: role,
      });
    });
    forgetMembership(targetUserId, actor.orgId);
  }

  async removeMember(actor: Actor, targetUserId: string, client: ClientInfo): Promise<void> {
    if (targetUserId === actor.userId) {
      throw new AppError('forbidden', 'Leave the organisation instead');
    }
    await this.inOrg(actor, async (tx) => {
      const target = await this.loadMembership(tx, actor.orgId, targetUserId);
      if (!canRemoveMember(actor.role, target.role)) {
        throw new AppError('forbidden', 'Your role does not allow removing this member');
      }
      await tx
        .delete(memberships)
        .where(
          and(eq(memberships.organizationId, actor.orgId), eq(memberships.userId, targetUserId)),
        );
      await this.record(tx, actor, client, 'member.removed', 'user', targetUserId, {
        role: target.role,
      });
    });
    forgetMembership(targetUserId, actor.orgId);
  }

  async leave(actor: Actor, client: ClientInfo): Promise<void> {
    if (actor.role === 'owner') {
      throw new AppError('conflict', 'Transfer ownership before leaving');
    }
    await this.inOrg(actor, async (tx) => {
      const [bidding] = await tx
        .select({ id: auctions.id })
        .from(franchises)
        .innerJoin(auctions, eq(auctions.id, franchises.auctionId))
        .where(
          and(
            eq(franchises.ownerUserId, actor.userId),
            eq(auctions.organizationId, actor.orgId),
            inArray(auctions.status, ['live', 'paused']),
          ),
        )
        .limit(1);
      if (bidding) {
        throw new AppError('conflict', 'You can leave once the auction you are bidding in ends');
      }
      await tx
        .delete(memberships)
        .where(
          and(eq(memberships.organizationId, actor.orgId), eq(memberships.userId, actor.userId)),
        );
      await this.record(tx, actor, client, 'member.left', 'user', actor.userId);
    });
    forgetMembership(actor.userId, actor.orgId);
  }

  async transferOwnership(actor: Actor, targetUserId: string, client: ClientInfo): Promise<void> {
    if (targetUserId === actor.userId) throw new AppError('conflict', 'You already own it');
    await this.inOrg(actor, async (tx) => {
      await this.loadMembership(tx, actor.orgId, targetUserId);
      // Demote first: the one-owner index never sees two owners
      await tx
        .update(memberships)
        .set({ role: 'organiser', updatedAt: new Date() })
        .where(
          and(eq(memberships.organizationId, actor.orgId), eq(memberships.userId, actor.userId)),
        );
      await tx
        .update(memberships)
        .set({ role: 'owner', updatedAt: new Date() })
        .where(
          and(eq(memberships.organizationId, actor.orgId), eq(memberships.userId, targetUserId)),
        );
      await this.record(tx, actor, client, 'org.ownership_transferred', 'user', targetUserId);
    });
    forgetMembership(actor.userId, actor.orgId);
    forgetMembership(targetUserId, actor.orgId);
  }

  async listInvitations(actor: Actor): Promise<InvitationSummary[]> {
    const rows = await this.inOrg(actor, (tx) =>
      tx
        .select({ invitation: invitations, invitedBy: users.displayName })
        .from(invitations)
        .leftJoin(users, eq(users.id, invitations.invitedBy))
        .where(
          and(
            eq(invitations.organizationId, actor.orgId),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, sql`now()`),
          ),
        )
        .orderBy(desc(invitations.createdAt)),
    );
    return rows.map(({ invitation, invitedBy }) => ({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      invitedBy,
      createdAt: invitation.createdAt.toISOString(),
      expiresAt: invitation.expiresAt.toISOString(),
    }));
  }

  async invite(actor: Actor, email: string, role: InvitableRole, client: ClientInfo) {
    if (!canAssignRole(actor.role, null, role)) {
      throw new AppError('forbidden', 'Your role does not allow inviting at this level');
    }
    const token = randomToken();
    const link = `${this.env.APP_ORIGIN}/invitations#token=${token}`;
    const invitation = await this.inOrg(actor, async (tx) => {
      const [member] = await tx
        .select({ id: users.id })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.organizationId, actor.orgId), eq(users.email, email)));
      if (member) throw new AppError('conflict', 'This person is already a member');

      // A new invitation replaces any earlier one for the same address
      await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.organizationId, actor.orgId),
            eq(invitations.email, email),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        );
      const [created] = await tx
        .insert(invitations)
        .values({
          organizationId: actor.orgId,
          email,
          role,
          tokenHash: hashToken(token),
          invitedBy: actor.userId,
          expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
        })
        .returning();
      const organization = await this.loadOrganization(tx, actor.orgId);
      const [inviter] = await tx
        .select({ name: users.displayName })
        .from(users)
        .where(eq(users.id, actor.userId));
      await this.outbox.enqueue(
        tx,
        email,
        templates.invitation(
          organization.name,
          inviter!.name,
          roleLabels[role].toLowerCase(),
          link,
        ),
      );
      await this.record(tx, actor, client, 'invitation.created', 'invitation', created!.id, {
        email,
        role,
      });
      return created!;
    });
    this.outbox.notify();
    return {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      createdAt: invitation.createdAt.toISOString(),
      expiresAt: invitation.expiresAt.toISOString(),
      // Only the hash is stored, so this is the one time the inviter can see the link to pass on
      link,
      emailed: this.outbox.enabled,
    } satisfies CreatedInvitation;
  }

  async revokeInvitation(actor: Actor, invitationId: string, client: ClientInfo): Promise<void> {
    await this.inOrg(actor, async (tx) => {
      const [revoked] = await tx
        .update(invitations)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(invitations.id, invitationId),
            eq(invitations.organizationId, actor.orgId),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id });
      if (!revoked) throw new AppError('not_found', 'Invitation not found');
      await this.record(tx, actor, client, 'invitation.revoked', 'invitation', invitationId);
    });
  }

  async previewInvitation(token: string): Promise<InvitationPreview> {
    return this.database.withTenant({ invitationTokenHash: hashToken(token) }, async (tx) => {
      const invitation = await this.openInvitation(tx, token);
      await this.database.setTenant(tx, { orgId: invitation.organizationId });
      const organization = await this.loadOrganization(tx, invitation.organizationId);
      const [inviter] = invitation.invitedBy
        ? await tx
            .select({ name: users.displayName })
            .from(users)
            .where(eq(users.id, invitation.invitedBy))
        : [];
      return {
        organizationName: organization.name,
        role: invitation.role,
        invitedBy: inviter?.name ?? null,
        email: invitation.email,
        expiresAt: invitation.expiresAt.toISOString(),
      };
    });
  }

  async acceptInvitation(
    userId: string,
    emailVerified: boolean,
    token: string,
    client: ClientInfo,
  ) {
    // The invitation was sent to an address; only someone who has proved they own it may use it
    if (!emailVerified) {
      throw new AppError(
        'email_not_verified',
        'Verify your email address before accepting an invitation',
      );
    }
    const tokenHash = hashToken(token);
    return this.database.withTenant({ userId, invitationTokenHash: tokenHash }, async (tx) => {
      const invitation = await this.openInvitation(tx, token);
      const [user] = await tx.select().from(users).where(eq(users.id, userId));
      if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase()) {
        throw new AppError(
          'forbidden',
          `This invitation was sent to ${invitation.email}. Sign in with that address to accept it.`,
        );
      }

      await this.database.setTenant(tx, {
        userId,
        orgId: invitation.organizationId,
        invitationTokenHash: tokenHash,
      });
      await tx
        .insert(memberships)
        .values({ organizationId: invitation.organizationId, userId, role: invitation.role })
        .onConflictDoNothing();
      await tx
        .update(invitations)
        .set({ acceptedAt: new Date(), acceptedBy: userId })
        .where(eq(invitations.id, invitation.id));
      await this.audit.record(tx, {
        action: 'invitation.accepted',
        actorUserId: userId,
        organizationId: invitation.organizationId,
        targetType: 'invitation',
        targetId: invitation.id,
        ip: client.ip,
      });

      const [membership] = await tx
        .select({ role: memberships.role })
        .from(memberships)
        .where(
          and(
            eq(memberships.organizationId, invitation.organizationId),
            eq(memberships.userId, userId),
          ),
        );
      const organization = await this.loadOrganization(tx, invitation.organizationId);
      return this.toSummary(organization, membership!.role);
    });
  }

  async auditEvents(
    actor: Actor,
    before?: number,
  ): Promise<{ events: AuditEventSummary[]; nextCursor: string | null }> {
    const rows = await this.inOrg(actor, (tx) =>
      tx
        .select({ event: auditEvents, actor: users.displayName })
        .from(auditEvents)
        .leftJoin(users, eq(users.id, auditEvents.actorUserId))
        .where(
          and(
            eq(auditEvents.organizationId, actor.orgId),
            before ? lt(auditEvents.id, before) : undefined,
          ),
        )
        .orderBy(desc(auditEvents.id))
        .limit(AUDIT_PAGE_SIZE + 1),
    );
    const page = rows.slice(0, AUDIT_PAGE_SIZE);
    return {
      events: page.map(({ event, actor: name }) => ({
        id: String(event.id),
        action: event.action,
        actor: name,
        targetType: event.targetType,
        targetId: event.targetId,
        metadata: event.metadata,
        createdAt: event.createdAt.toISOString(),
      })),
      nextCursor: rows.length > AUDIT_PAGE_SIZE ? String(page.at(-1)!.event.id) : null,
    };
  }

  private inOrg<T>(actor: Actor, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.withTenant({ userId: actor.userId, orgId: actor.orgId }, fn);
  }

  private async openInvitation(tx: Transaction, token: string) {
    const [invitation] = await tx
      .select()
      .from(invitations)
      .where(
        and(
          eq(invitations.tokenHash, hashToken(token)),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, sql`now()`),
        ),
      )
      .for('update');
    if (!invitation)
      throw new AppError('invalid_token', 'This invitation has expired or was already used');
    return invitation;
  }

  private async loadOrganization(tx: Transaction, orgId: string) {
    const [organization] = await tx.select().from(organizations).where(eq(organizations.id, orgId));
    if (!organization) throw new AppError('not_found', 'Organisation not found');
    return organization;
  }

  private async loadMembership(tx: Transaction, orgId: string, userId: string) {
    const [membership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId)));
    if (!membership) throw new AppError('not_found', 'Member not found');
    return membership;
  }

  private record(
    tx: Transaction,
    actor: Actor,
    client: ClientInfo,
    action: string,
    targetType: string,
    targetId: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      action,
      actorUserId: actor.userId,
      organizationId: actor.orgId,
      targetType,
      targetId,
      metadata,
      ip: client.ip,
    });
  }

  private toSummary(
    organization: typeof organizations.$inferSelect,
    role: Role,
  ): OrganizationSummary {
    return {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      role,
      createdAt: organization.createdAt.toISOString(),
    };
  }
}
