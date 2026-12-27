import { Injectable } from '@nestjs/common';
import type { ModerationAction, Prisma } from '../generated/prisma/client.js';

export interface ModerationEntry {
  serverId: string;
  actorId: string;
  action: ModerationAction;
  targetUserId?: string;
  channelId?: string;
  reason?: string | null;
  details?: Prisma.InputJsonObject;
}

@Injectable()
export class ModerationLogService {
  /** Always inside the transaction that makes the change: neither exists without the other. */
  async record(entry: ModerationEntry, tx: Prisma.TransactionClient): Promise<void> {
    await tx.moderationLog.create({ data: entry });
  }
}
