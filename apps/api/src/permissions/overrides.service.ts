import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  type ChannelOverride,
  ErrorCode,
  foldOverrides,
  type OverrideChange,
  overrideSchema,
} from '@eclipse/shared';
import { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import {
  type Access,
  PermissionService,
  requireOutranks,
  requirePermission,
} from './permission.service.js';

/** For a whole server. Every look at its channels reads those that apply to the person. */
const MAX_OVERRIDES = 5_000;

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

  async change(
    userId: string,
    channelId: string,
    changes: OverrideChange[],
  ): Promise<ChannelOverride[]> {
    return this.permissions.changeChannel(userId, channelId, async (tx, { access }) => {
      requirePermission(access, 'MANAGE_ROLES');
      const { serverId } = access;
      const before = await this.read(channelId, tx);
      const stored = new Map(before.map((entry) => [keyOf(entry), entry.effect]));
      const changed = changes.filter(
        (entry) => (stored.get(keyOf(entry)) ?? null) !== entry.effect,
      );
      if (changed.length === 0) return before;
      await this.permissions.requireGrantableIn(
        access,
        changed.map(({ permission }) => ({ channelId, permission })),
        tx,
      );
      await this.requireTargets(access, changed, tx);
      const touched = new Set(changed.map(keyOf));
      const next = [
        ...before.filter((entry) => !touched.has(keyOf(entry))),
        ...changed.flatMap(({ effect, ...entry }) => (effect ? [{ ...entry, effect }] : [])),
      ];
      await this.write(serverId, channelId, next, tx);
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'CHANNEL_PERMISSIONS_CHANGED',
          channelId,
          details: { changed: changed.map((entry) => ({ ...entry })) },
        },
        tx,
      );
      return this.read(channelId, tx);
    });
  }

  /**
   * Before a channel enters a category. The category's overrides count in it from then on, so
   * whoever moves it must be able to give what the category allows there.
   */
  async requireAttachable(
    access: Access,
    categoryId: string,
    channelId: string,
    tx: Db,
  ): Promise<void> {
    if (access.permissions.has('ADMINISTRATOR')) return;
    const allowed = (await this.read(categoryId, tx)).filter(({ effect }) => effect === 'ALLOW');
    if (allowed.length === 0) return;
    requirePermission(access, 'MANAGE_ROLES');
    await this.permissions.requireGrantableIn(
      access,
      allowed.map(({ permission }) => ({ channelId, permission })),
      tx,
    );
    await this.requireTargets(access, allowed, tx);
  }

  /** The roles and people concerned must exist here and stand below the actor. */
  private async requireTargets(access: Access, entries: OverrideChange[], tx: Db): Promise<void> {
    const { serverId } = access;
    for (const roleId of new Set(entries.map((entry) => entry.roleId))) {
      if (roleId === null) continue;
      const role = await tx.role.findUnique({ where: { id: roleId, serverId } });
      if (!role) throw new NotFoundException();
      requireOutranks(access, role.position);
    }
    for (const memberId of new Set(entries.map((entry) => entry.userId))) {
      if (memberId === null) continue;
      const where = { serverId_userId: { serverId, userId: memberId } };
      // Denials outlive a membership. Nothing new can be set for somebody who is not here.
      const gone = !(await tx.serverMember.findUnique({ where }));
      if (gone && entries.every(({ userId, effect }) => userId !== memberId || effect === null)) {
        requireOutranks(access, 0);
        continue;
      }
      requireOutranks(access, (await this.permissions.forServer(memberId, serverId, tx)).rank);
    }
  }

  /** Before a channel leaves its category: keeps what the category denied. */
  async detach(serverId: string, categoryId: string, channelId: string, tx: Db): Promise<void> {
    const folded = foldOverrides(await this.read(categoryId, tx), await this.read(channelId, tx));
    await this.write(serverId, channelId, z.array(overrideSchema).parse(folded), tx);
  }

  /** Of a channel that is being deleted. */
  async remove(channelId: string, tx: Db): Promise<void> {
    await tx.channelPermission.deleteMany({ where: { channelId } });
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
    if ((await tx.channelPermission.count({ where: { serverId } })) > MAX_OVERRIDES) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ErrorCode.LIMIT_REACHED,
        'This server has too many separate channel permissions',
      );
    }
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

function keyOf({ roleId, userId, permission }: Omit<OverrideChange, 'effect'>): string {
  return `${roleId ?? userId ?? ''} ${permission}`;
}
