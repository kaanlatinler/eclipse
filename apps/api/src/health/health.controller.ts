import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/auth.decorators.js';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

@Public()
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /** The process runs. Failing this means: restart it. */
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** The process can serve requests. Failing this means: send traffic elsewhere. */
  @Get('ready')
  async ready(): Promise<{ status: 'ok' }> {
    const results = await Promise.allSettled([this.prisma.ping(), this.redis.ping()]);
    const failed: string[] = [];
    for (const [index, name] of ['database', 'redis'].entries()) {
      const result = results[index];
      if (result?.status !== 'rejected') continue;
      failed.push(name);
      this.logger.error(`${name} is not reachable: ${String(result.reason)}`);
    }
    if (failed.length > 0) {
      throw new ServiceUnavailableException(`Not ready: ${failed.join(', ')}`);
    }
    return { status: 'ok' };
  }
}
