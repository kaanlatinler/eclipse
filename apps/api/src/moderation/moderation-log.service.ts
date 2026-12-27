import { Injectable } from '@nestjs/common';
import type { ModerationAction, Prisma } from '../generated/prisma/client.js';

export interface ModerationEntry {
  /** Without one it is a decision of the platform's administrators. */
  serverId?: string;
  /** Left out when they act in a server. Its moderators see that, but not who it was. */
  actorId?: string;
  action: ModerationAction;
  targetUserId?: string;
  channelId?: string;
  reason?: string | null;
  details?: Prisma.InputJsonObject;
}

@Injectable()
export class ModerationLogService {
  /** Returns the ID of the entry. Always inside the transaction that makes the change: neither exists without the other. */
  async record(entry: ModerationEntry, tx: Prisma.TransactionClient): Promise<string> {
    const { id } = await tx.moderationLog.create({ data: entry, select: { id: true } });
    return id;
  }

  /** Whether somebody had closed their account themselves before the last suspension. */
  async wasDeactivated(userId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    const last = await tx.moderationLog.findFirst({
      where: { targetUserId: userId, action: 'USER_SUSPENDED' },
      orderBy: { id: 'desc' },
      select: { details: true },
    });
    const details = last?.details;
    return (
      typeof details === 'object' &&
      details !== null &&
      !Array.isArray(details) &&
      details['was'] === 'DEACTIVATED'
    );
  }
}
