import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { UNVERIFIED_LIFETIME_MS } from './registration.service.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const AUDIT_LIFETIME_MS = 180 * DAY_MS;

/** Removes what has expired. Every statement is safe to run on several instances at once. */
@Injectable()
export class CleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CleanupService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.run().catch((error: unknown) => {
        this.logger.error('Cleanup failed', error instanceof Error ? error.stack : String(error));
      });
    }, HOUR_MS).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async run(): Promise<void> {
    const now = Date.now();
    const past = (ageMs = 0) => ({ lt: new Date(now - ageMs) });
    await this.prisma.refreshToken.deleteMany({ where: { expiresAt: past() } });
    // Kept a month after they end, to explain a report of a stolen account.
    await this.prisma.session.deleteMany({
      where: { OR: [{ expiresAt: past(30 * DAY_MS) }, { revokedAt: past(30 * DAY_MS) }] },
    });
    await this.prisma.userDevice.deleteMany({
      where: { sessions: { none: {} }, lastSeenAt: past(30 * DAY_MS) },
    });
    await this.prisma.emailToken.deleteMany({ where: { expiresAt: past() } });
    await this.prisma.user.deleteMany({
      where: { emailVerifiedAt: null, status: 'ACTIVE', createdAt: past(UNVERIFIED_LIFETIME_MS) },
    });
    await this.prisma.auditLog.deleteMany({ where: { createdAt: past(AUDIT_LIFETIME_MS) } });
  }
}
