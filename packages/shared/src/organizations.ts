import { z } from 'zod';
import { emailSchema } from './auth.js';
import { invitableRoles, type InvitableRole, type Role, roles } from './roles.js';

export const organizationNameSchema = z
  .string()
  .trim()
  .min(2, 'Use at least 2 characters')
  .max(80, 'Use at most 80 characters');

export const createOrganizationRequestSchema = z.object({ name: organizationNameSchema });
export const updateOrganizationRequestSchema = z.object({ name: organizationNameSchema });
export const deleteOrganizationRequestSchema = z.object({ confirmSlug: z.string().min(1) });

export const updateMemberRequestSchema = z.object({ role: z.enum(roles) });
export const transferOwnershipRequestSchema = z.object({ userId: z.uuid() });

export const createInvitationRequestSchema = z.object({
  email: emailSchema,
  role: z.enum(invitableRoles),
});

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: Role;
  createdAt: string;
}

export interface OrganizationDetail extends OrganizationSummary {
  memberCount: number;
}

export interface MemberSummary {
  userId: string;
  displayName: string;
  email: string;
  role: Role;
  joinedAt: string;
}

export interface InvitationSummary {
  id: string;
  email: string;
  role: InvitableRole;
  invitedBy: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface CreatedInvitation {
  id: string;
  email: string;
  role: InvitableRole;
  createdAt: string;
  expiresAt: string;
  link: string;
  emailed: boolean;
}

export interface InvitationPreview {
  organizationName: string;
  role: InvitableRole;
  invitedBy: string | null;
  email: string;
  expiresAt: string;
}

export interface AuditEventSummary {
  id: string;
  action: string;
  actor: string | null;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}
