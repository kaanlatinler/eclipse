import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { FilesService } from './files.service.js';
import { StorageService } from './storage.service.js';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const INTERVAL_MS = HOUR_MS / 4;

/**
 * Removes files that nobody sent within a day, and those whose message went away with its
 * channel or server. Safe to run on several instances at once.
 */
@Injectable()
export class FilesCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(FilesCleanupService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
    private readonly storage: StorageService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.run().catch((error: unknown) => {
        this.logger.error('Cleanup failed', error instanceof Error ? error.stack : String(error));
      });
    }, INTERVAL_MS).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async run(): Promise<void> {
    const before = new Date(Date.now() - DAY_MS);
    for (;;) {
      const unused = await this.prisma.storedFile.findMany({
        where: {
          purpose: 'ATTACHMENT',
          attachment: null,
          OR: [
            { createdAt: { lt: before } },
            { status: 'DISCARDED', createdAt: { lt: FilesService.uploadsEndedBefore() } },
          ],
        },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
      if (unused.length === 0) break;
      if ((await this.files.discard(unused.map(({ id }) => id))) === 0) break;
    }
    // Somebody may have uploaded a second time after the first was checked.
    for await (const keys of this.storage.listOld('uploads/', before)) {
      await this.storage.delete(keys);
    }
  }
}
