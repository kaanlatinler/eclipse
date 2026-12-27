import { idSchema } from '@eclipse/shared';
import { Inject, Injectable } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { Auth } from './auth.decorators.js';
import { deriveKey } from './keys.js';

const LIFETIME_MS = 10 * 60 * 1000;
const ISSUER = 'eclipse';
const AUDIENCE = 'eclipse-api';
const claimsSchema = z.object({ sub: idSchema, sid: idSchema, exp: z.number() });

export interface VerifiedAuth extends Auth {
  expiresAt: Date;
}

@Injectable()
export class AccessTokenService {
  private readonly key: Buffer;

  constructor(@Inject(ENV) env: Env) {
    this.key = deriveKey(env.AUTH_SECRET, 'access-token');
  }

  async issue(auth: Auth): Promise<{ token: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + LIFETIME_MS);
    const token = await new SignJWT({ sid: auth.sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(auth.userId)
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .sign(this.key);
    return { token, expiresAt };
  }

  /** Null for a token that is malformed, forged or expired. Does not look at the session. */
  async verify(token: string): Promise<VerifiedAuth | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: ['HS256'],
        issuer: ISSUER,
        audience: AUDIENCE,
        requiredClaims: ['exp'],
      });
      const claims = claimsSchema.safeParse(payload);
      if (!claims.success) return null;
      const { sub, sid, exp } = claims.data;
      return { userId: sub, sessionId: sid, expiresAt: new Date(exp * 1000) };
    } catch (error) {
      if (error instanceof errors.JOSEError) return null;
      throw error;
    }
  }
}
