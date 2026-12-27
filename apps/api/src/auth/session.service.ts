import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type SessionInfo } from '@eclipse/shared';
import type { z } from 'zod';
import type { deviceSchema, tokensSchema } from '@eclipse/shared';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { AccessTokenService } from './access-token.service.js';
import type { Auth } from './auth.decorators.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const IDLE_LIFETIME_MS = 30 * DAY_MS;
const ABSOLUTE_LIFETIME_MS = 90 * DAY_MS;
/** How long a client that lost the response may ask again with the same token. */
const RETRY_GRACE_MS = 30_000;

export type RevokeReason =
  | 'logout'
  | 'revoked'
  | 'token_reused'
  | 'password_changed'
  | 'password_reset'
  | 'email_changed'
  | 'account_closed'
  | 'suspended';

type Tokens = z.infer<typeof tokensSchema>;
type Device = z.infer<typeof deviceSchema>;

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessTokens: AccessTokenService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async isLive({ userId, sessionId }: Auth): Promise<boolean> {
    const session = await this.prisma.session.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'ACTIVE' },
      },
      select: { id: true },
    });
    return session !== null;
  }

  /** Those of these sessions that have not ended. */
  async liveAmong(sessions: readonly Auth[]): Promise<Set<string>> {
    const rows = await this.prisma.session.findMany({
      where: {
        OR: sessions.map(({ userId, sessionId }) => ({ userId, id: sessionId })),
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'ACTIVE' },
      },
      select: { id: true },
    });
    return new Set(rows.map(({ id }) => id));
  }

  /** The caller has verified the person and holds the lock on their row. */
  async create(
    userId: string,
    device: Device,
    ip: string,
    tx: Prisma.TransactionClient,
  ): Promise<{ sessionId: string; deviceId: string; refreshToken: string }> {
    const deviceId = await this.registerDevice(userId, device, tx);
    // One session per device: signing in again replaces the earlier one.
    await tx.session.updateMany({
      where: { deviceId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: 'logout' satisfies RevokeReason },
    });
    const session = await tx.session.create({
      data: {
        userId,
        deviceId,
        ipAddress: ip,
        expiresAt: new Date(Date.now() + ABSOLUTE_LIFETIME_MS),
      },
    });
    const refreshToken = await this.addRefreshToken(session.id, session.expiresAt, tx);
    return { sessionId: session.id, deviceId, refreshToken };
  }

  /**
   * Swaps a refresh token for a new pair. A token that was already swapped means two parties
   * hold it, so the session ends. The exception is a client that never received the answer:
   * for a few seconds it may repeat the call, which voids the pair it did not get.
   */
  async refresh(refreshToken: string, ip: string): Promise<Tokens> {
    const now = new Date();
    let stolenFrom: string | undefined;
    const outcome = await this.prisma.$transaction(async (tx) => {
      const tokenHash = hashToken(refreshToken);
      const found = await tx.refreshToken.findUnique({
        where: { tokenHash },
        select: { sessionId: true },
      });
      if (!found) return null;
      // Locking the session puts all refreshes of it in order.
      await tx.$queryRaw`SELECT 1 FROM "sessions" WHERE "id" = ${found.sessionId}::uuid FOR UPDATE`;
      const token = await tx.refreshToken.findUniqueOrThrow({
        where: { tokenHash },
        include: { session: { include: { user: { select: { status: true } } } } },
      });
      const { session } = token;
      if (
        session.revokedAt ||
        session.expiresAt <= now ||
        token.expiresAt <= now ||
        session.user.status !== 'ACTIVE'
      ) {
        return null;
      }
      if (token.usedAt && !(await this.isRetry(token, now, tx))) {
        stolenFrom = session.userId;
        await this.revoke({ id: session.id }, 'token_reused', tx);
        await this.audit.record(
          {
            event: 'refresh.reused',
            userId: session.userId,
            ip,
            metadata: { sessionId: session.id },
          },
          tx,
        );
        return null;
      }
      await tx.refreshToken.updateMany({
        where: { sessionId: session.id, usedAt: null },
        data: { usedAt: now },
      });
      await tx.session.update({
        where: { id: session.id },
        data: { lastActiveAt: now, ipAddress: ip },
      });
      await tx.userDevice.update({ where: { id: session.deviceId }, data: { lastSeenAt: now } });
      return {
        auth: { userId: session.userId, sessionId: session.id },
        refreshToken: await this.addRefreshToken(session.id, session.expiresAt, tx),
      };
    });
    if (stolenFrom) await this.realtime.sessionsChanged(stolenFrom);
    if (!outcome) {
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        ErrorCode.INVALID_REFRESH_TOKEN,
        'Your session has ended. Sign in again.',
      );
    }
    return this.tokensFor(outcome.auth, outcome.refreshToken);
  }

  async tokensFor(auth: Auth, refreshToken: string): Promise<Tokens> {
    const { token, expiresAt } = await this.accessTokens.issue(auth);
    return {
      accessToken: token,
      accessTokenExpiresAt: expiresAt.toISOString(),
      refreshToken,
    };
  }

  async list({ userId, sessionId }: Auth): Promise<SessionInfo[]> {
    const sessions = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      include: { device: true },
      orderBy: { lastActiveAt: 'desc' },
    });
    return sessions.map((session) => ({
      id: session.id,
      current: session.id === sessionId,
      deviceName: session.device.name,
      platform: session.device.platform,
      ipAddress: session.ipAddress,
      createdAt: session.createdAt.toISOString(),
      lastActiveAt: session.lastActiveAt.toISOString(),
    }));
  }

  async logout({ userId, sessionId }: Auth, ip: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.revoke({ id: sessionId }, 'logout', tx);
      await this.audit.record({ event: 'logout', userId, ip, metadata: { sessionId } }, tx);
    });
    await this.realtime.sessionsChanged(userId);
  }

  /** Signs out one of the caller's own devices. False if there is no such session. */
  async revokeOne({ userId }: Auth, sessionId: string, ip: string): Promise<boolean> {
    const revoked = await this.prisma.$transaction(async (tx) => {
      const count = await this.revoke({ id: sessionId, userId }, 'revoked', tx);
      if (count === 0) return false;
      const metadata = { sessionId };
      await this.audit.record({ event: 'session.revoked', userId, ip, metadata }, tx);
      return true;
    });
    await this.realtime.sessionsChanged(userId);
    return revoked;
  }

  async revokeOthers({ userId, sessionId }: Auth, ip: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const count = await this.revoke({ userId, id: { not: sessionId } }, 'revoked', tx);
      await this.audit.record({ event: 'sessions.revoked', userId, ip, metadata: { count } }, tx);
    });
    await this.realtime.sessionsChanged(userId);
  }

  /** Returns how many sessions ended. After the commit, tell `RealtimePublisher`. */
  async revoke(
    where: Prisma.SessionWhereInput,
    reason: RevokeReason,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const { count } = await tx.session.updateMany({
      where: { ...where, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return count;
  }

  private async isRetry(
    token: { id: string; sessionId: string; usedAt: Date | null },
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (!token.usedAt || now.getTime() - token.usedAt.getTime() > RETRY_GRACE_MS) return false;
    // If the token that replaced it was used too, the answer did arrive somewhere.
    const laterUsed = await tx.refreshToken.count({
      where: { sessionId: token.sessionId, id: { gt: token.id }, usedAt: { not: null } },
    });
    return laterUsed === 0;
  }

  private async registerDevice(
    userId: string,
    { id, name, platform, appVersion }: Device,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    if (id) {
      const { count } = await tx.userDevice.updateMany({
        where: { id, userId },
        data: { name, platform, appVersion, lastSeenAt: new Date() },
      });
      if (count === 1) return id;
    }
    const device = await tx.userDevice.create({ data: { userId, name, platform, appVersion } });
    return device.id;
  }

  private async addRefreshToken(
    sessionId: string,
    sessionEnds: Date,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const idleEnd = Date.now() + IDLE_LIFETIME_MS;
    await tx.refreshToken.create({
      data: {
        sessionId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Math.min(idleEnd, sessionEnds.getTime())),
      },
    });
    return token;
  }
}

/** Plain SHA-256 is enough here: the input is 256 random bits. */
function hashToken(token: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(token).digest());
}
