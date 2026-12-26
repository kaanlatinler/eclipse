import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type registerSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { type Mail, MailService } from '../mail/mail.service.js';
import { RedisService } from '../redis/redis.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { EmailCodeService } from './email-code.service.js';
import { mails } from './mails.js';
import { PasswordHasher } from './password-hasher.js';
import { throttleFor } from './throttle-policies.js';

/** An account that was never verified disappears after this long, and frees its username. */
export const UNVERIFIED_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class RegistrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly throttle: ThrottleService,
    private readonly hasher: PasswordHasher,
    private readonly codes: EmailCodeService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Answers the same whether or not the address already has an account. The only visible
   * failure is a taken username, and usernames are public.
   */
  async register(
    { email, username, password }: z.output<typeof registerSchema>,
    ip: string,
  ): Promise<void> {
    await this.throttle.attempt(...throttleFor.register(ip), ...throttleFor.mail(email, ip));
    const passwordHash = await this.hasher.hash(password);

    if (await this.isUsernameTaken(username, email)) throw usernameTaken();
    let message: Mail;
    try {
      message = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { email } });
        if (existing?.emailVerifiedAt) return mails.alreadyRegistered(email, existing.username);
        // Whoever reads this inbox decides, so a later registration replaces an unverified one.
        if (existing) await tx.user.delete({ where: { id: existing.id } });
        const user = await tx.user.create({
          data: {
            email,
            username,
            passwordHash,
            profile: { create: { displayName: username } },
            settings: { create: {} },
          },
        });
        await this.audit.record({ event: 'account.registered', userId: user.id, ip }, tx);
        return mails.verify(email, username, await this.codes.issue(user.id, 'VERIFY_EMAIL', tx));
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Lost a race for the username or the address. Either way, trying again gives the answer.
      throw usernameTaken();
    }
    await this.holdUsername(username, email);
    this.mail.send(message);
  }

  async resend(email: string, ip: string): Promise<void> {
    await this.throttle.attempt(...throttleFor.mail(email, ip));
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.emailVerifiedAt) return;
    const code = await this.prisma.$transaction((tx) =>
      this.codes.issue(user.id, 'VERIFY_EMAIL', tx),
    );
    this.mail.send(mails.verify(email, user.username, code));
  }

  async verify(email: string, code: string, ip: string): Promise<void> {
    await this.throttle.attempt(...throttleFor.code(email, ip));
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { email }, select: { id: true } });
      await this.codes.consume(user?.id, 'VERIFY_EMAIL', code, tx);
      await tx.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
      if (user) await this.audit.record({ event: 'account.verified', userId: user.id, ip }, tx);
    });
  }

  /**
   * A registration with a known address creates no account, so its username would stay free and
   * a second attempt would reveal that. Holding every requested username, for as long as an
   * unverified account would, makes both cases look alike.
   */
  private async holdUsername(username: string, email: string): Promise<void> {
    await this.redis.client.set(
      `username-hold:${username}`,
      holder(email),
      'PX',
      UNVERIFIED_LIFETIME_MS,
      'NX',
    );
  }

  private async isUsernameTaken(username: string, email: string): Promise<boolean> {
    const [owner, held] = await Promise.all([
      this.prisma.user.findUnique({ where: { username } }),
      this.redis.client.get(`username-hold:${username}`),
    ]);
    if (owner && (owner.emailVerifiedAt || owner.email !== email)) return true;
    return held !== null && held !== holder(email);
  }
}

function holder(email: string): string {
  return createHash('sha256').update(email).digest('base64url');
}

function usernameTaken(): ApiError {
  return new ApiError(HttpStatus.CONFLICT, ErrorCode.USERNAME_TAKEN, 'This username is taken', {
    username: ['This username is taken'],
  });
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
