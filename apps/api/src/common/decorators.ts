import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { AuthContext, MembershipContext } from './request-context.js';

export const IS_PUBLIC = 'dg:public';
export const Public = () => SetMetadata(IS_PUBLIC, true);

const requestOf = (ctx: ExecutionContext) => ctx.switchToHttp().getRequest<FastifyRequest>();

export const Auth = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthContext => {
  const { auth } = requestOf(ctx);
  if (!auth) throw new Error('Auth used on a public route');
  return auth;
});

export const Membership = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): MembershipContext => {
    const { membership } = requestOf(ctx);
    if (!membership) throw new Error('Membership used on a route without an organisation guard');
    return membership;
  },
);

export interface ClientInfo {
  ip: string;
  userAgent: string | null;
}

export const Client = createParamDecorator((_data: unknown, ctx: ExecutionContext): ClientInfo => {
  const request = requestOf(ctx);
  const userAgent = request.headers['user-agent'];
  return { ip: request.ip, userAgent: userAgent ? userAgent.slice(0, 300) : null };
});
