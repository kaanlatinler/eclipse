import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

/** Who is calling. Set by `AuthGuard` after it has checked the token and the session. */
export interface Auth {
  userId: string;
  sessionId: string;
}

export interface AuthenticatedRequest extends Request {
  auth?: Auth;
}

export const IS_PUBLIC = 'isPublic';

/** Opens a route to callers without a token. Every other route needs one. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const CurrentAuth = createParamDecorator((_: unknown, context: ExecutionContext): Auth => {
  const { auth } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!auth) throw new Error('CurrentAuth was used on a public route');
  return auth;
});
