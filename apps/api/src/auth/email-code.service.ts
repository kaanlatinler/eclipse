import { createHmac, randomInt } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { EMAIL_CODE_ALPHABET, EMAIL_CODE_LENGTH, ErrorCode } from '@eclipse/shared';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { EmailTokenPurpose, Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { deriveKey } from './keys.js';

const LIFETIME_MS: Record<EmailTokenPurpose, number> = {
  VERIFY_EMAIL: 24 * 60 * 60 * 1000,
  CHANGE_EMAIL: 60 * 60 * 1000,
  RESET_PASSWORD: 30 * 60 * 1000,
};

/**
 * Single-use codes that prove someone reads an inbox. 50 random bits, short enough to type.
 * Stored as an HMAC under a key outside the database, because a plain hash of 50 bits could
 * be searched by whoever copies the table.
 */
@Injectable()
export class EmailCodeService {
  private readonly key: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.key = deriveKey(env.AUTH_SECRET, 'email-code');
  }

  /** Makes a code and voids earlier ones for the same purpose. Returns it formatted for reading. */
  async issue(
    userId: string,
    purpose: EmailTokenPurpose,
    db: Prisma.TransactionClient,
    newEmail?: string,
  ): Promise<string> {
    const code = Array.from({ length: EMAIL_CODE_LENGTH }, () =>
      EMAIL_CODE_ALPHABET.charAt(randomInt(EMAIL_CODE_ALPHABET.length)),
    ).join('');
    await db.emailToken.deleteMany({ where: { userId, purpose } });
    await db.emailToken.create({
      data: {
        userId,
        purpose,
        tokenHash: this.hash(userId, purpose, code),
        newEmail: newEmail ?? null,
        expiresAt: new Date(Date.now() + LIFETIME_MS[purpose]),
      },
    });
    return `${code.slice(0, 5)}-${code.slice(5)}`;
  }

  /** After any change of credentials, codes that were sent before it must not work. */
  async voidAll(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.emailToken.deleteMany({ where: { userId } });
  }

  /** Uses the code up. Of several simultaneous calls, one succeeds. */
  async consume(
    userId: string | undefined,
    purpose: EmailTokenPurpose,
    code: string,
    tx: Prisma.TransactionClient,
  ): Promise<{ userId: string; newEmail: string | null }> {
    const tokenHash = this.hash(userId ?? '', purpose, code);
    const [used] = await tx.emailToken.updateManyAndReturn({
      where: { tokenHash, purpose, consumedAt: null, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
      select: { userId: true, newEmail: true },
    });
    if (!used) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        ErrorCode.INVALID_CODE,
        'This code is wrong, already used or expired',
      );
    }
    return used;
  }

  private hash(userId: string, purpose: EmailTokenPurpose, code: string): Uint8Array<ArrayBuffer> {
    return new Uint8Array(
      createHmac('sha256', this.key).update(`${purpose}:${userId}:${code}`).digest(),
    );
  }
}
