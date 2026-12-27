import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import { ApiError } from '../http/api-error.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PasswordHasher } from './password-hasher.js';
import { throttleFor } from './throttle-policies.js';

/** Asks a signed-in person for their password again before something that cannot be undone. */
@Injectable()
export class PasswordConfirmation {
  constructor(
    private readonly prisma: PrismaService,
    private readonly throttle: ThrottleService,
    private readonly hasher: PasswordHasher,
  ) {}

  /** Throws WRONG_PASSWORD, or returns the hash that the password matched. */
  async confirm(userId: string, password: string): Promise<string | null> {
    const key = throttleFor.confirmPassword(userId);
    await this.throttle.attempt(key);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await this.hasher.verify(user.passwordHash, password))) throw wrongPassword();
    await this.throttle.clear(key);
    return user.passwordHash;
  }
}

export function wrongPassword(): ApiError {
  return new ApiError(
    HttpStatus.FORBIDDEN,
    ErrorCode.WRONG_PASSWORD,
    'That is not your current password',
    { currentPassword: ['That is not your current password'] },
  );
}
