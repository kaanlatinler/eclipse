import { HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  canWrite,
  type createMessageSchema,
  ErrorCode,
  MENTION,
  type Message,
  type MessagePage,
  type messageQuerySchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import {
  type ChannelAccess,
  forbidden,
  PermissionService,
} from '../permissions/permission.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { LinkPreviewsService } from './link-previews.service.js';
import { MessageReader } from './message-reader.js';

const SEND = { name: 'message-send', burst: 10, everyMs: 1_000 };
const CHANGE = { name: 'message-change', burst: 20, everyMs: 500 };
const MAX_MENTIONS = 20;

type Db = Prisma.TransactionClient;

@Injectable()
export class MessagesService {
  private readonly logger = new Logger(MessagesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly reader: MessageReader,
    private readonly files: FilesService,
    private readonly previews: LinkPreviewsService,
    private readonly throttle: ThrottleService,
    private readonly log: ModerationLogService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async list(
    userId: string,
    channelId: string,
    { before, after, around, limit }: z.output<typeof messageQuerySchema>,
  ): Promise<MessagePage> {
    const { access } = await this.permissions.forChannel(userId, channelId);
    const options = { viewerId: userId, serverId: access.serverId };
    const older = async (id: Prisma.UuidFilter | undefined, count: number) => {
      const rows = await this.reader.read(
        { channelId, ...(id && { id }) },
        { ...options, order: 'desc', take: count + 1 },
      );
      return { items: rows.slice(0, count).reverse(), more: rows.length > count };
    };
    const newer = async (id: Prisma.UuidFilter, count: number) => {
      const rows = await this.reader.read({ channelId, id }, { ...options, take: count + 1 });
      return { items: rows.slice(0, count), more: rows.length > count };
    };

    if (around) {
      const half = Math.ceil(limit / 2);
      const [past, future] = await Promise.all([
        older({ lte: around }, half),
        newer({ gt: around }, half),
      ]);
      const items = [...past.items, ...future.items];
      return {
        items,
        older: past.more ? (items[0]?.id ?? null) : null,
        newer: future.more ? (items.at(-1)?.id ?? null) : null,
      };
    }
    if (after) {
      const { items, more } = await newer({ gt: after }, limit);
      return {
        items,
        older: items[0]?.id ?? null,
        newer: more ? (items.at(-1)?.id ?? null) : null,
      };
    }
    const { items, more } = await older(before ? { lt: before } : undefined, limit);
    return {
      items,
      older: more ? (items[0]?.id ?? null) : null,
      newer: before ? (items.at(-1)?.id ?? null) : null,
    };
  }

  async create(
    userId: string,
    channelId: string,
    { clientNonce, content, replyToId, attachmentIds }: z.output<typeof createMessageSchema>,
  ): Promise<Message> {
    const place = await this.permissions.forChannel(userId, channelId);
    requireWrite(place);
    const earlier = await this.sentBefore(place, clientNonce);
    if (earlier) return earlier;
    if (attachmentIds.length > 0 && !place.permissions.has('ATTACH_FILES')) {
      throw forbidden('You can’t attach files in this channel');
    }
    await this.throttle.pace(SEND, userId);

    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        await this.files.claim(userId, attachmentIds, tx);
        // IDs grow with time. One message after another per channel means that they also become
        // visible in that order, so nobody who reads up to an ID can miss a smaller one.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${channelId}, 1))`;
        // Again after the wait, which may have cost the sender their access.
        const now = await this.permissions.forChannel(userId, channelId, tx);
        requireWrite(now);
        const { userIds, everyone } = await this.mentionsIn(content, now, tx);
        if (
          replyToId &&
          !(await tx.message.findFirst({ where: { id: replyToId, channelId, deletedAt: null } }))
        ) {
          throw gone('The message you are answering was deleted');
        }
        const message = await tx.message.create({
          data: {
            scope: 'CHANNEL',
            channelId,
            authorId: userId,
            clientNonce,
            content,
            replyToId,
            mentionsEveryone: everyone,
            mentions: { create: userIds.map((mentioned) => ({ userId: mentioned })) },
            attachments: {
              create: attachmentIds.map((fileId, position) => ({ fileId, position })),
            },
          },
          select: { id: true },
        });
        return message.id;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // The same message, sent twice at the same moment.
      const first = await this.sentBefore(place, clientNonce);
      if (!first) throw error;
      return first;
    }
    const message = await this.one(id, place);
    this.announce('message:created', message);
    this.previews.add(message);
    return message;
  }

  async edit(userId: string, messageId: string, content: string): Promise<Message> {
    await this.placeOf(userId, messageId);
    await this.throttle.pace(CHANGE, userId);
    const place = await this.prisma.$transaction(async (tx) => {
      const row = await lockMessage(messageId, tx);
      const place = await this.placeOf(userId, messageId, tx);
      if (row.authorId !== userId) throw forbidden('You can only edit your own messages');
      requireWrite(place);
      if (content === '' && row._count.attachments === 0) {
        throw new ApiError(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          'A message cannot be empty. Delete it instead.',
        );
      }
      const { userIds, everyone } = await this.mentionsIn(content, place, tx);
      await tx.message.update({
        where: { id: messageId },
        data: {
          content,
          editedAt: new Date(),
          mentionsEveryone: everyone,
          mentions: {
            deleteMany: {},
            create: userIds.map((mentioned) => ({ userId: mentioned })),
          },
          linkPreviews: { deleteMany: {} },
        },
      });
      return place;
    });
    const message = await this.one(messageId, place);
    this.announce('message:updated', message);
    this.previews.add(message);
    return message;
  }

  /** The row stays, without content, so that answers to it still make sense. */
  async delete(userId: string, messageId: string): Promise<void> {
    const { channel } = await this.placeOf(userId, messageId);
    await this.throttle.pace(CHANGE, userId);
    const fileIds = await this.prisma.$transaction(async (tx) => {
      const { authorId } = await lockMessage(messageId, tx);
      const { access, permissions } = await this.placeOf(userId, messageId, tx);
      if (authorId !== userId) {
        if (!permissions.has('MANAGE_MESSAGES')) {
          throw forbidden('You can only delete your own messages');
        }
        await this.log.record(
          {
            serverId: access.serverId,
            actorId: userId,
            action: 'MESSAGE_REMOVED',
            targetUserId: authorId,
            channelId: channel.id,
          },
          tx,
        );
      }
      const attachments = await tx.messageAttachment.findMany({ where: { messageId } });
      await tx.message.update({
        where: { id: messageId },
        data: {
          content: '',
          deletedAt: new Date(),
          mentionsEveryone: false,
          attachments: { deleteMany: {} },
          mentions: { deleteMany: {} },
          reactions: { deleteMany: {} },
          linkPreviews: { deleteMany: {} },
        },
      });
      await tx.pinnedMessage.deleteMany({ where: { messageId } });
      return attachments.map(({ fileId }) => fileId);
    });
    this.realtime.toChannel(channel.id, 'message:deleted', { channelId: channel.id, messageId });
    if (fileIds.length > 0) {
      await this.files.discard(fileIds).catch((error: unknown) => {
        // Nobody can reach them any more, and the hourly cleanup tries again.
        this.logger.error('Deleting files failed', error instanceof Error ? error.stack : error);
      });
    }
  }

  /** Where a message is, for somebody who can see it. */
  async placeOf(userId: string, messageId: string, db: Db = this.prisma): Promise<ChannelAccess> {
    const message = await db.message.findFirst({
      where: { id: messageId, deletedAt: null },
      select: { channelId: true },
    });
    if (!message?.channelId) throw new NotFoundException();
    return this.permissions.forChannel(userId, message.channelId, db);
  }

  async one(id: string, { channel, access }: ChannelAccess): Promise<Message> {
    const [message] = await this.reader.read(
      { id, channelId: channel.id },
      { viewerId: access.userId, serverId: access.serverId },
    );
    if (!message) throw new NotFoundException();
    return message;
  }

  announce(event: 'message:created' | 'message:updated', message: Message): void {
    this.realtime.toChannel(message.channelId, event, message);
  }

  private async sentBefore(place: ChannelAccess, clientNonce: string): Promise<Message | null> {
    const earlier = await this.prisma.message.findUnique({
      where: { authorId_clientNonce: { authorId: place.access.userId, clientNonce } },
    });
    if (!earlier) return null;
    if (earlier.channelId !== place.channel.id || earlier.deletedAt) {
      throw gone('This message was already sent and is no longer here');
    }
    return this.one(earlier.id, place);
  }

  /** Only people who can see the channel are mentioned. The others would learn that it exists. */
  private async mentionsIn(
    content: string,
    { channel, access, permissions }: ChannelAccess,
    tx: Db,
  ): Promise<{ userIds: string[]; everyone: boolean }> {
    const names = new Set(
      Array.from(content.matchAll(MENTION), ([, name = '']) =>
        name.toLowerCase().replace(/\.+$/, ''),
      ),
    );
    const everyone = names.delete('everyone') && permissions.has('MENTION_EVERYONE');
    if (names.size === 0) return { userIds: [], everyone };
    const members = await tx.serverMember.findMany({
      where: {
        serverId: channel.serverId,
        user: { username: { in: [...names].slice(0, MAX_MENTIONS) } },
      },
      select: { userId: true },
    });
    const visible = await this.permissions.visibleTo(
      access.serverId,
      members.map(({ userId }) => userId),
      tx,
    );
    const userIds = [...visible].flatMap(([userId, channels]) =>
      channels.includes(channel.id) ? [userId] : [],
    );
    return { userIds, everyone };
  }
}

function requireWrite({ channel, permissions }: ChannelAccess): void {
  if (!canWrite(channel.type, permissions)) throw forbidden('You can’t write in this channel');
}

function gone(message: string): ApiError {
  return new ApiError(HttpStatus.CONFLICT, ErrorCode.OUT_OF_DATE, message);
}

/** Changes to one message happen one after another. 404 if it was deleted meanwhile. */
export async function lockMessage(messageId: string, tx: Db) {
  await tx.$queryRaw`SELECT 1 FROM "messages" WHERE "id" = ${messageId}::uuid FOR UPDATE`;
  const row = await tx.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { authorId: true, content: true, _count: { select: { attachments: true } } },
  });
  if (!row) throw new NotFoundException();
  return row;
}
