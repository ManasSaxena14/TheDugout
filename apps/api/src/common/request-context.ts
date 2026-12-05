import type { Role } from '@thedugout/shared';

export interface AuthContext {
  userId: string;
  email: string;
  emailVerified: boolean;
}

export interface MembershipContext {
  orgId: string;
  role: Role;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
    membership?: MembershipContext;
  }
}
