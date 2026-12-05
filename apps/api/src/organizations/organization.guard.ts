import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { can, type Permission, type Role } from '@leagueforge/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error.js';
import { parseId } from '../common/parse.js';
import { DatabaseService } from '../database/database.service.js';
import { memberships } from '../database/schema.js';

const PERMISSION = 'hx:permission';
export const RequirePermission = (permission: Permission) => SetMetadata(PERMISSION, permission);

// A membership looked up moments ago is reused, because a busy room checks the same one on every
// request. The window is short on purpose: a removed member or a lowered role takes effect within
// it, and every write still checks again inside its own transaction under row-level security.
const MEMBERSHIP_TTL_MS = 3000;
const MAX_CACHED = 5000;
// Only memberships that exist are kept, so someone who has just joined is never turned away
const recent = new Map<string, { role: Role; at: number }>();

export function forgetMembership(userId: string, orgId: string): void {
  recent.delete(`${userId}:${orgId}`);
}

// Resolves :orgId to the caller's membership. Non-members get 404 rather than 403, so the
// existence of other organisations is never revealed.
@Injectable()
export class OrganizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly database: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.reflector.get<Permission | undefined>(PERMISSION, context.getHandler());
    if (!permission) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const userId = request.auth?.userId;
    const params = request.params as { orgId?: string };
    if (!userId || !params.orgId) throw new AppError('not_found', 'Organisation not found');
    const orgId = parseId(params.orgId, 'Organisation');

    const membership = await this.lookup(userId, orgId);
    if (!membership) throw new AppError('not_found', 'Organisation not found');
    if (!can(membership.role, permission)) {
      throw new AppError('forbidden', 'Your role does not allow this');
    }
    request.membership = { orgId, role: membership.role };
    return true;
  }

  private async lookup(userId: string, orgId: string): Promise<{ role: Role } | null> {
    const key = `${userId}:${orgId}`;
    const cached = recent.get(key);
    if (cached && Date.now() - cached.at < MEMBERSHIP_TTL_MS) return { role: cached.role };
    const [membership] = await this.database.withTenant({ userId, orgId }, (tx) =>
      tx
        .select({ role: memberships.role })
        .from(memberships)
        .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId))),
    );
    if (!membership) return null;
    if (recent.size >= MAX_CACHED) recent.delete(recent.keys().next().value!);
    recent.set(key, { role: membership.role, at: Date.now() });
    return membership;
  }
}
