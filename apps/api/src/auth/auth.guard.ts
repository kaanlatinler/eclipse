import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@eclipse/shared';
import { ApiError } from '../http/api-error.js';
import { AccessTokenService } from './access-token.service.js';
import { type AuthenticatedRequest, IS_PUBLIC } from './auth.decorators.js';
import { SessionService } from './session.service.js';

/** Runs on every route. A route is open only if it says so with `@Public()`. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^Bearer ([\w.-]+)$/.exec(request.headers.authorization ?? '')?.[1];
    const auth = token ? await this.accessTokens.verify(token) : null;
    if (!auth || !(await this.sessions.isLive(auth))) {
      throw new ApiError(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHENTICATED, 'Sign in first');
    }
    request.auth = auth;
    return true;
  }
}
