import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type registerSchema, type verifyEmailSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { MailService } from '../mail/mail.service.js';
import { RedisService } from '../redis/redis.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { EmailCodeService } from './email-code.service.js';
import { lockEmail } from './lock-user.js';
import { mails } from './mails.js';
import { PasswordHasher } from './password-hasher.js';
import { throttleFor } from './throttle-policies.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** An account that was never verified disappears after this long, and frees its username. */
export const UNVERIFIED_LIFETIME_MS = 7 * DAY_MS;

/** One step, so that of two people who ask for a name at once, one gets it. */
const CLAIM = `
local holder = redis.call('GET', KEYS[1])
if holder and holder ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
return 1
`;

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
    if (!(await this.claimUsername(username, email))) throw usernameTaken();

    // The rest differs between new and known addresses, so nobody gets to time it.
    this.mail.sendLater(() =>
      this.prisma.$transaction(async (tx) => {
        await lockEmail(email, tx);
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
      }),
    );
  }

  async resend(email: string, ip: string): Promise<void> {
    await this.throttle.attempt(...throttleFor.mail(email, ip));
    this.mail.sendLater(() =>
      this.prisma.$transaction(async (tx) => {
        await lockEmail(email, tx);
        const user = await tx.user.findUnique({ where: { email } });
        if (!user || user.emailVerifiedAt) return null;
        const code = await this.codes.issue(user.id, 'VERIFY_EMAIL', tx);
        return mails.verify(email, user.username, code);
      }),
    );
  }

  /**
   * Needs the password as well as the code. Otherwise the owner of an inbox could be tricked
   * into confirming a registration that somebody else made with it, and its password.
   */
  async verify(
    { email, password, code }: z.output<typeof verifyEmailSchema>,
    ip: string,
  ): Promise<void> {
    await this.throttle.attempt(...throttleFor.code(email, ip));
    const pending = await this.prisma.user.findUnique({ where: { email } });
    const correct = await this.hasher.verify(pending?.passwordHash, password);
    await this.prisma.$transaction(async (tx) => {
      await lockEmail(email, tx);
      const user = await tx.user.findUnique({ where: { email } });
      const same = correct && user?.id === pending?.id && !user?.emailVerifiedAt;
      const { userId } = await this.codes.consume(
        same ? user?.id : undefined,
        'VERIFY_EMAIL',
        code,
        tx,
      );
      await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
      await this.audit.record({ event: 'account.verified', userId, ip }, tx);
    });
  }

  /**
   * A registration with a known address creates no account, so its username would stay free and
   * a second attempt would reveal that. Holding every requested username, for longer than an
   * unverified account lives, makes both cases look alike.
   */
  private async claimUsername(username: string, email: string): Promise<boolean> {
    const owner = await this.prisma.user.findUnique({ where: { username } });
    if (owner && (owner.emailVerifiedAt || owner.email !== email)) return false;
    const claimed = await this.redis.client.eval(
      CLAIM,
      1,
      `username-hold:${username}`,
      holder(email),
      UNVERIFIED_LIFETIME_MS + DAY_MS,
    );
    return claimed === 1;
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
