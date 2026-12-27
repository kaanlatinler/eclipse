import { Injectable, NotFoundException } from '@nestjs/common';
import { type ChannelOverride, foldOverrides, overrideSchema } from '@eclipse/shared';
import { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import {
  PermissionService,
  requireGrantable,
  requireOutranks,
  requirePermission,
} from './permission.service.js';

type Db = Prisma.TransactionClient;

/** What a channel or category changes for one role or one member. */
@Injectable()
export class OverridesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly log: ModerationLogService,
  ) {}

  async list(userId: string, channelId: string): Promise<ChannelOverride[]> {
    const { access } = await this.permissions.forChannel(userId, channelId);
    requirePermission(access, 'MANAGE_ROLES');
    return this.read(channelId, this.prisma);
  }

  /** Replaces all of them. The rules apply to every entry that differs from before. */
  async replace(
    userId: string,
    channelId: string,
    overrides: ChannelOverride[],
  ): Promise<ChannelOverride[]> {
    return this.permissions.changeChannel(
      userId,
      channelId,
      async (tx, { access, permissions }) => {
        requirePermission(access, 'MANAGE_ROLES');
        const { serverId } = access;
        const before = await this.read(channelId, tx);
        const text = ({ roleId, userId: member, permission, effect }: ChannelOverride) =>
          JSON.stringify([roleId, member, permission, effect]);
        const old = new Set(before.map(text));
        const next = new Set(overrides.map(text));
        const changed = [
          ...before.filter((entry) => !next.has(text(entry))),
          ...overrides.filter((entry) => !old.has(text(entry))),
        ];
        if (changed.length === 0) return before;
        requireGrantable(
          access,
          changed.map(({ permission }) => permission),
          permissions,
        );
        for (const roleId of new Set(changed.map((entry) => entry.roleId))) {
          if (roleId === null) continue;
          const role = await tx.role.findUnique({ where: { id: roleId, serverId } });
          if (!role) throw new NotFoundException();
          requireOutranks(access, role.position);
        }
        for (const memberId of new Set(changed.map((entry) => entry.userId))) {
          if (memberId === null) continue;
          requireOutranks(access, (await this.permissions.forServer(memberId, serverId, tx)).rank);
        }
        await this.write(serverId, channelId, overrides, tx);
        await this.log.record(
          {
            serverId,
            actorId: userId,
            action: 'CHANNEL_PERMISSIONS_CHANGED',
            channelId,
            details: { changed: changed.length },
          },
          tx,
        );
        return this.read(channelId, tx);
      },
    );
  }

  /** Before a channel leaves its category: keeps what the category denied. */
  async detach(serverId: string, categoryId: string, channelId: string, tx: Db): Promise<void> {
    const folded = foldOverrides(await this.read(categoryId, tx), await this.read(channelId, tx));
    await this.write(serverId, channelId, z.array(overrideSchema).parse(folded), tx);
  }

  private async write(
    serverId: string,
    channelId: string,
    overrides: ChannelOverride[],
    tx: Db,
  ): Promise<void> {
    await tx.channelPermission.deleteMany({ where: { channelId } });
    await tx.channelPermission.createMany({
      data: overrides.map(({ roleId, userId, permission, effect }) => ({
        serverId,
        channelId,
        roleId,
        userId,
        permission,
        effect,
      })),
    });
  }

  private async read(channelId: string, db: Db): Promise<ChannelOverride[]> {
    const rows = await db.channelPermission.findMany({
      where: { channelId },
      select: { roleId: true, userId: true, permission: true, effect: true },
      orderBy: { id: 'asc' },
    });
    return z.array(overrideSchema).parse(rows);
  }
}
