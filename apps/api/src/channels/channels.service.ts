import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  type Channel,
  type channelOrderSchema,
  channelSchema,
  type createChannelSchema,
  ErrorCode,
  type ListedChannel,
  type Permission,
  type updateChannelSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import { withoutUndefined } from '../database/without-undefined.js';
import type { Channel as StoredChannel, Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import { OverridesService } from '../permissions/overrides.service.js';
import {
  type Access,
  PermissionService,
  requirePermission,
} from '../permissions/permission.service.js';
import { outOfDate } from '../permissions/roles.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';

const MAX_CHANNELS = 200;
const LIST = { name: 'channels', burst: 20, everyMs: 1_000 };

type Db = Prisma.TransactionClient;

@Injectable()
export class ChannelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly overrides: OverridesService,
    private readonly log: ModerationLogService,
    private readonly throttle: ThrottleService,
  ) {}

  async createDefaults(serverId: string, tx: Db): Promise<void> {
    await tx.channel.createMany({
      data: [
        { serverId, type: 'TEXT', name: 'general', position: 0 },
        { serverId, type: 'VOICE', name: 'Lounge', position: 1 },
      ],
    });
  }

  /** Those a person can go to, in all their servers. */
  async listAll(userId: string): Promise<ListedChannel[]> {
    await this.throttle.pace(LIST, userId);
    const servers = await this.permissions.forEveryServer(userId);
    return servers.flatMap(({ access: { serverId }, channels }) =>
      channels
        .filter(({ channel }) => channel.type !== 'CATEGORY')
        .map(({ channel: { id, name, type } }) => ({ id, name, type, serverId })),
    );
  }

  async listVisible(access: Access, db?: Db): Promise<Channel[]> {
    const visible = await this.permissions.visibleChannels(access, db);
    return visible.map(({ channel, permissions }) => present(channel, permissions));
  }

  create(
    userId: string,
    serverId: string,
    values: z.output<typeof createChannelSchema>,
  ): Promise<Channel> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_CHANNELS');
      const visible = await this.permissions.visibleChannels(access, tx);
      if (values.parentId) {
        requirePermission(findCategory(visible, values.parentId), 'MANAGE_CHANNELS');
      }
      if ((await tx.channel.count({ where: { serverId, deletedAt: null } })) >= MAX_CHANNELS) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          ErrorCode.LIMIT_REACHED,
          `A server can have ${MAX_CHANNELS} channels`,
        );
      }
      const last = await tx.channel.aggregate({ where: { serverId }, _max: { position: true } });
      const { id } = await tx.channel.create({
        data: { ...values, serverId, position: (last._max.position ?? -1) + 1 },
      });
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'CHANNEL_CREATED',
          channelId: id,
          details: { name: values.name },
        },
        tx,
      );
      const created = await this.permissions.forChannel(userId, id, tx);
      return present(created.channel, created.permissions);
    });
  }

  update(
    userId: string,
    channelId: string,
    changes: z.output<typeof updateChannelSchema>,
  ): Promise<Channel> {
    return this.permissions.changeChannel(userId, channelId, async (tx, found) => {
      requirePermission(found, 'MANAGE_CHANNELS');
      if (changes.userLimit && found.channel.type !== 'VOICE') {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'Only voice channels have a limit',
          { userLimit: ['Only voice channels have a limit'] },
        );
      }
      const channel = await tx.channel.update({
        where: { id: channelId },
        data: withoutUndefined(changes),
      });
      await this.log.record(
        {
          serverId: channel.serverId,
          actorId: userId,
          action: 'CHANNEL_UPDATED',
          channelId,
          details: { before: found.channel.name, name: channel.name },
        },
        tx,
      );
      return present(channel, found.permissions);
    });
  }

  delete(userId: string, channelId: string): Promise<void> {
    return this.permissions.changeChannel(userId, channelId, async (tx, found) => {
      requirePermission(found, 'MANAGE_CHANNELS');
      const { serverId, name } = found.channel;
      const children = await tx.channel.findMany({ where: { serverId, parentId: channelId } });
      for (const child of children) {
        // Otherwise deleting a private category would open the channels in it.
        await this.overrides.detach(serverId, channelId, child.id, tx);
      }
      await tx.channel.updateMany({
        where: { serverId, parentId: channelId },
        data: { parentId: null },
      });
      await this.overrides.remove(channelId, tx);
      await this.log.forgetChannel(channelId, tx);
      await tx.channel.update({
        where: { id: channelId },
        data: { deletedAt: new Date(), parentId: null },
      });
      await this.log.record(
        { serverId, actorId: userId, action: 'CHANNEL_DELETED', details: { name } },
        tx,
      );
    });
  }

  /** Those that are deleted but not erased yet, also because their server is. */
  async removed(): Promise<string[]> {
    const rows = await this.prisma.channel.findMany({
      where: { OR: [{ deletedAt: { not: null } }, { server: { deletedAt: { not: null } } }] },
      select: { id: true },
    });
    return rows.map(({ id }) => id);
  }

  /** With whatever still belongs to it. */
  async erase(id: string): Promise<void> {
    await this.prisma.channel.deleteMany({ where: { id } });
  }

  /** The whole order as the caller sees it. Channels hidden from them keep their place after it. */
  reorder(
    userId: string,
    serverId: string,
    { channels }: z.output<typeof channelOrderSchema>,
  ): Promise<Channel[]> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_CHANNELS');
      const visible = await this.permissions.visibleChannels(access, tx);
      const byId = new Map(visible.map((entry) => [entry.channel.id, entry]));
      if (
        channels.length !== visible.length ||
        new Set(channels.map(({ id }) => id)).size !== visible.length ||
        channels.some(({ id }) => !byId.has(id))
      ) {
        throw outOfDate('The channels have changed. Look at them again.');
      }
      const moved: string[] = [];
      for (const { id, parentId } of channels) {
        const entry = byId.get(id);
        if (!entry || entry.channel.parentId === parentId) continue;
        requirePermission(entry, 'MANAGE_CHANNELS');
        if (parentId !== null) {
          requirePermission(findCategory(visible, parentId), 'MANAGE_CHANNELS');
          if (entry.channel.type === 'CATEGORY') throw new NotFoundException();
          await this.overrides.requireAttachable(access, parentId, id, tx);
        }
        if (entry.channel.parentId) {
          await this.overrides.detach(serverId, entry.channel.parentId, id, tx);
        }
        await tx.channel.update({ where: { id }, data: { parentId } });
        moved.push(entry.channel.name);
      }
      const hidden = await tx.channel.findMany({
        where: { serverId, deletedAt: null, id: { notIn: channels.map(({ id }) => id) } },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      for (const [position, { id }] of [...channels, ...hidden].entries()) {
        await tx.channel.update({ where: { id }, data: { position } });
      }
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'CHANNEL_UPDATED',
          details: { reordered: true, moved },
        },
        tx,
      );
      return this.listVisible(access, tx);
    });
  }
}

function findCategory<Entry extends { channel: StoredChannel }>(
  visible: Entry[],
  id: string,
): Entry {
  const found = visible.find(({ channel }) => channel.id === id && channel.type === 'CATEGORY');
  if (!found) throw new NotFoundException();
  return found;
}

function present(channel: StoredChannel, permissions: Set<Permission>): Channel {
  return channelSchema.parse({ ...channel, permissions: [...permissions] });
}
