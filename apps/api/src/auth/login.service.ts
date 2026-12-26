import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type LoginResult, type loginSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { ApiError } from '../http/api-error.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { UsersService } from '../users/users.service.js';
import { lockUser } from './lock-user.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionService } from './session.service.js';
import { throttleFor } from './throttle-policies.js';

@Injectable()
export class LoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly throttle: ThrottleService,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  async login(
    { email, password, device }: z.output<typeof loginSchema>,
    ip: string,
  ): Promise<LoginResult> {
    const [pair, account, network] = throttleFor.login(email, ip);
    await this.throttle.attempt(pair, account, network);

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!(await this.hasher.verify(user?.passwordHash, password)) || !user) {
      if (user) await this.audit.record({ event: 'login.failed', userId: user.id, ip });
      throw invalidCredentials();
    }
    await this.throttle.clear(pair, account);

    // Only someone who knows the password learns the state of the account.
    if (!user.emailVerifiedAt) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        ErrorCode.EMAIL_NOT_VERIFIED,
        'Verify your email address first',
      );
    }
    if (user.status === 'SUSPENDED') {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        ErrorCode.ACCOUNT_SUSPENDED,
        'This account is suspended',
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const current = await lockUser(user.id, tx);
      // The password or the account may have changed while the hash was computed.
      if (
        current.passwordHash !== user.passwordHash ||
        (current.status !== 'ACTIVE' && current.status !== 'DEACTIVATED')
      ) {
        throw invalidCredentials();
      }
      if (current.status === 'DEACTIVATED') {
        await tx.user.update({ where: { id: user.id }, data: { status: 'ACTIVE' } });
        await this.audit.record({ event: 'account.reactivated', userId: user.id, ip }, tx);
      }
      const session = await this.sessions.create(user.id, device, ip, tx);
      await this.audit.record(
        {
          event: 'login.succeeded',
          userId: user.id,
          ip,
          metadata: { sessionId: session.sessionId },
        },
        tx,
      );
      return { ...session, self: await this.users.getSelf(user.id, tx) };
    });

    const { sessionId, deviceId, refreshToken, self } = result;
    const tokens = await this.sessions.tokensFor({ userId: user.id, sessionId }, refreshToken);
    return { ...tokens, deviceId, user: self };
  }
}

function invalidCredentials(): ApiError {
  return new ApiError(
    HttpStatus.UNAUTHORIZED,
    ErrorCode.INVALID_CREDENTIALS,
    'The email or password is wrong',
  );
}
