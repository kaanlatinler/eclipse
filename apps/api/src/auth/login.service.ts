import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ErrorCode, type LoginResult, type loginSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { ApiError } from '../http/api-error.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { UsersService } from '../users/users.service.js';
import { lockUser } from './lock-user.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionService } from './session.service.js';
import { throttleFor } from './throttle-policies.js';

@Injectable()
export class LoginService {
  private readonly logger = new Logger(LoginService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly throttle: ThrottleService,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async login(
    { email, password, device }: z.output<typeof loginSchema>,
    ip: string,
  ): Promise<LoginResult> {
    const [pair, account, network] = throttleFor.login(email, ip);
    await this.throttle.attempt(pair, account, network);

    const user = await this.prisma.user.findUnique({ where: { email } });
    const correct = await this.hasher.verify(user?.passwordHash, password);
    // An unverified account looks like none. Anybody can make one for an address they do not
    // own, and a different answer here would tell them whether it already had an account.
    if (!correct || !user?.emailVerifiedAt) {
      if (user) this.recordFailure(user.id, ip);
      throw invalidCredentials();
    }
    await this.throttle.clear(pair, account);

    // Only someone who knows the password learns the state of the account.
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

    // This device may have had an earlier session.
    await this.realtime.sessionsChanged(user.id);
    const { sessionId, deviceId, refreshToken, self } = result;
    const tokens = await this.sessions.tokensFor({ userId: user.id, sessionId }, refreshToken);
    return { ...tokens, deviceId, user: self };
  }

  /** Not awaited: only known addresses have an entry, and the wait would show. */
  private recordFailure(userId: string, ip: string): void {
    this.audit.record({ event: 'login.failed', userId, ip }).catch((error: unknown) => {
      this.logger.error('A failed sign-in could not be recorded', error);
    });
  }
}

function invalidCredentials(): ApiError {
  return new ApiError(
    HttpStatus.UNAUTHORIZED,
    ErrorCode.INVALID_CREDENTIALS,
    'The email or password is wrong, or the email is not verified yet',
  );
}
