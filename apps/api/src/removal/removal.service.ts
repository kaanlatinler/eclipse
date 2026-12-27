import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ChannelsService } from '../channels/channels.service.js';
import { MessagesService } from '../messaging/messages.service.js';
import { ServersService } from '../servers/servers.service.js';

const INTERVAL_MS = 60_000;

/**
 * Erases deleted servers and channels with everything in them. That may take minutes, which is
 * why it does not happen in the request. Safe to run on several instances at once, and an
 * interrupted run is taken up again by the next.
 */
@Injectable()
export class RemovalService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RemovalService.name);
  private timer?: NodeJS.Timeout;
  private stopping = false;
  private running: Promise<void> | undefined;

  constructor(
    private readonly channels: ChannelsService,
    private readonly messages: MessagesService,
    private readonly servers: ServersService,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.run().catch((error: unknown) => {
        this.logger.error('Erasing failed', error instanceof Error ? error.stack : String(error));
      });
    }, INTERVAL_MS).unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    this.stopping = true;
    await Promise.allSettled([this.running]);
  }

  /** Joins the run that is going on, if there is one. */
  run(): Promise<void> {
    this.running ??= this.erase().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async erase(): Promise<void> {
    for (const id of await this.channels.removed()) {
      await this.messages.eraseIn(id, () => !this.stopping);
      if (this.stopping) return;
      await this.channels.erase(id);
    }
    await this.servers.eraseRemoved();
  }
}
