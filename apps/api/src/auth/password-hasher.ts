import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** OWASP's first recommendation for Argon2id, which is this library's default algorithm. */
const OPTIONS = {
  memoryCost: 47_104,
  timeCost: 1,
  parallelism: 1,
} as const;

@Injectable()
export class PasswordHasher {
  private readonly decoy = this.hash(randomBytes(16).toString('hex'));

  hash(password: string): Promise<string> {
    return hash(password, OPTIONS);
  }

  /** Does the same work when there is no hash, so the time taken says nothing. */
  async verify(passwordHash: string | null | undefined, password: string): Promise<boolean> {
    const matches = await verify(passwordHash ?? (await this.decoy), password);
    return matches && !!passwordHash;
  }
}
