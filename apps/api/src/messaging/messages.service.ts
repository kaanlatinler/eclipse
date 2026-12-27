import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  type createMessageSchema,
  ErrorCode,
  MENTION,
  type Message,
  type MessagePage,
  type messageQuerySchema,
  type ServerEvent,
  type ServerEventData,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { FilesService } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import {
  type NewNotification,
  NotificationsService,
} from '../notifications/notifications.service.js';
import { forbidden, PermissionService } from '../permissions/permission.service.js';
import { inPlace, type Place, placeOf, PlacesService } from '../places/places.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { SocialPolicy } from '../social/social-policy.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { LinkPreviewsService } from './link-previews.service.js';
import { MessageReader } from './message-reader.js';

const SEND = { name: 'message-send', burst: 10, everyMs: 1_000 };
const CHANGE = { name: 'message-change', burst: 20, everyMs: 500 };
const MAX_MENTIONS = 20;
const ERASED_AT_ONCE = 2_000;

type Db = Prisma.TransactionClient;
type Created = Awaited<ReturnType<NotificationsService['create']>>;

@Injectable()
export class MessagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly permissions: PermissionService,
    private readonly conversations: ConversationsService,
    private readonly policy: SocialPolicy,
    private readonly notifications: NotificationsService,
    private readonly reader: MessageReader,
    private readonly files: FilesService,
    private readonly previews: LinkPreviewsService,
    private readonly throttle: ThrottleService,
    private readonly log: ModerationLogService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async list(
    userId: string,
    placeId: string,
    { before, after, around, limit }: z.output<typeof messageQuerySchema>,
  ): Promise<MessagePage> {
    const place = await this.places.find(userId, placeId);
    const options = { viewerId: userId, serverId: place.serverId };
    const older = async (id: Prisma.UuidFilter | undefined, count: number) => {
      const rows = await this.reader.read(
        { ...inPlace(place), ...(id && { id }) },
        { ...options, order: 'desc', take: count + 1 },
      );
      return { items: rows.slice(0, count).reverse(), more: rows.length > count };
    };
    const newer = async (id: Prisma.UuidFilter, count: number) => {
      const rows = await this.reader.read(
        { ...inPlace(place), id },
        { ...options, take: count + 1 },
      );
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
    placeId: string,
    { clientNonce, content, replyToId, attachmentIds }: z.output<typeof createMessageSchema>,
  ): Promise<Message> {
    const before = await this.places.find(userId, placeId);
    requireWrite(before);
    const earlier = await this.sentBefore(before, clientNonce);
    if (earlier) return earlier;
    await this.throttle.pace(SEND, userId);

    let stored: { id: string; place: Place; notified: { id: string; userId: string }[] };
    try {
      stored = await this.prisma.$transaction(async (tx) => {
        await this.files.claim(userId, attachmentIds, tx);
        // IDs grow with time. One message after another per place means that they also become
        // visible in that order, so nobody who reads up to an ID can miss a smaller one.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${placeId}, 1))`;
        // Again after the wait, which may have cost the sender their access.
        const place = await this.places.find(userId, placeId, tx);
        requireWrite(place);
        if (attachmentIds.length > 0 && !place.may.attach) {
          throw forbidden('You can’t attach files here');
        }
        const replyTo =
          replyToId &&
          (await tx.message.findFirst({
            where: { ...inPlace(place), id: replyToId, deletedAt: null },
            select: { authorId: true },
          }));
        if (replyToId && !replyTo) throw gone('The message you are answering was deleted');
        const { userIds, everyone } = await this.mentionsIn(content, place, tx);
        const { id } = await tx.message.create({
          data: {
            ...(place.serverId
              ? { scope: 'CHANNEL', channelId: placeId }
              : { scope: 'DIRECT', direct: { create: { conversationId: placeId } } }),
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
        if (!place.serverId) await this.conversations.touch(placeId, userId, tx);
        const notified = await this.notifications.create(
          await this.toNotify(id, place, userIds, replyTo ? replyTo.authorId : null, tx),
          tx,
        );
        return { id, place, notified };
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // The same message, sent twice at the same moment.
      const first = await this.sentBefore(before, clientNonce);
      if (!first) throw error;
      return first;
    }
    const { id, place, notified } = stored;
    const message = await this.one(id, place);
    await this.announce(place, 'message:created', message);
    this.addPreviews(message);
    await this.notifications.announce(notified);
    return message;
  }

  async edit(userId: string, messageId: string, content: string): Promise<Message> {
    await this.placeOf(userId, messageId);
    await this.throttle.pace(CHANGE, userId);
    const place = await this.prisma.$transaction(async (tx) => {
      const row = await lockMessage(messageId, tx);
      const place = await this.placeOf(userId, messageId, tx);
      if (row.authorId !== userId) throw forbidden('You can only edit your own messages');
      // Otherwise an edit could still reach somebody who blocked the author.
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
    await this.announce(place, 'message:updated', message);
    this.addPreviews(message);
    return message;
  }

  /** The row stays, without content, so that answers to it still make sense. */
  async delete(userId: string, messageId: string): Promise<void> {
    const place = await this.placeOf(userId, messageId);
    await this.throttle.pace(CHANGE, userId);
    const removed = await this.prisma.$transaction(async (tx) => {
      const { authorId } = await lockMessage(messageId, tx);
      const { serverId, may } = await this.placeOf(userId, messageId, tx);
      let notified: Created = [];
      if (authorId !== userId) {
        if (!serverId || !may.moderate) {
          throw forbidden('You can only delete your own messages');
        }
        const moderationId = await this.log.record(
          {
            serverId,
            actorId: userId,
            action: 'MESSAGE_REMOVED',
            targetUserId: authorId,
            channelId: place.id,
          },
          tx,
        );
        notified = await this.notifyOfRemoval(authorId, serverId, moderationId, tx);
      }
      return { fileIds: await this.empty(messageId, tx), notified };
    });
    await this.afterRemoval(place, messageId, removed);
  }

  /** All that was written in a channel that is deleted. A little at a time, so nobody waits. */
  async eraseIn(channelId: string, more: () => boolean): Promise<void> {
    while (more()) {
      const erased = await this.prisma.$executeRaw`
        DELETE FROM "messages" WHERE "id" IN (
          SELECT "id" FROM "messages" WHERE "channelId" = ${channelId}::uuid
          LIMIT ${ERASED_AT_ONCE} FOR UPDATE SKIP LOCKED
        )`;
      if (erased === 0) return;
    }
  }

  /** For the platform's administrators. The caller has checked that it is one, and that they may. */
  async removeAsPlatform(messageId: string, record: (tx: Db) => Promise<void>): Promise<void> {
    const { place, ...removed } = await this.prisma.$transaction(async (tx) => {
      const { authorId } = await lockMessage(messageId, tx);
      const { channel, ...message } = await tx.message.findUniqueOrThrow({
        where: { id: messageId },
        select: {
          channelId: true,
          channel: { select: { serverId: true } },
          direct: { select: { conversationId: true } },
        },
      });
      const serverId = channel?.serverId ?? null;
      const { channelId } = message;
      const moderationId = await this.log.record(
        {
          action: 'MESSAGE_REMOVED',
          targetUserId: authorId,
          ...(serverId && { serverId }),
          ...(channelId && { channelId }),
        },
        tx,
      );
      await record(tx);
      return {
        place: { id: placeOf(message), serverId },
        notified: await this.notifyOfRemoval(authorId, null, moderationId, tx),
        fileIds: await this.empty(messageId, tx),
      };
    });
    await this.afterRemoval(place, messageId, removed);
  }

  /**
   * What a report is about, as the person can see it now. Nobody can change it until the report is
   * stored.
   */
  async forReport(
    userId: string,
    messageId: string,
    tx: Db,
  ): Promise<{
    authorId: string;
    serverId: string | null;
    channelId: string | null;
    text: string;
  }> {
    const { authorId, content } = await lockMessage(messageId, tx);
    const { serverId, id } = await this.placeOf(userId, messageId, tx);
    const files = await tx.messageAttachment.findMany({
      where: { messageId },
      select: { file: { select: { originalName: true } } },
      orderBy: { position: 'asc' },
    });
    const names = files.map(({ file }) => file.originalName).join(', ');
    return { authorId, serverId, channelId: serverId && id, text: content || names };
  }

  /** Takes out everything that was in it. Returns its files, to be discarded after the commit. */
  private async empty(messageId: string, tx: Db): Promise<string[]> {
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
    await this.notifications.withdraw({ messageId }, tx);
    return attachments.map(({ fileId }) => fileId);
  }

  private notifyOfRemoval(
    userId: string,
    serverId: string | null,
    moderationId: string,
    tx: Db,
  ): Promise<Created> {
    return this.notifications.create(
      [{ type: 'MODERATION', userId, moderationId, ...(serverId && { serverId }) }],
      tx,
    );
  }

  private async afterRemoval(
    place: Pick<Place, 'id' | 'serverId'>,
    messageId: string,
    { fileIds, notified }: { fileIds: string[]; notified: Created },
  ): Promise<void> {
    await this.tell(place, 'message:deleted', { placeId: place.id, messageId });
    await this.notifications.announce(notified);
    if (fileIds.length > 0) await this.files.discardLeftovers(fileIds);
  }

  private addPreviews(message: Message): void {
    const { id, author } = message;
    this.previews.add(message, async () => {
      // Whoever is in a conversation may have changed while the pages loaded.
      const place = await this.placeOf(author.id, id).catch((error: unknown) => {
        if (error instanceof NotFoundException) return null;
        throw error;
      });
      if (place) await this.announce(place, 'message:updated', await this.one(id, place));
    });
  }

  /** Where a message is, for somebody who can see it. */
  async placeOf(userId: string, messageId: string, db: Db = this.prisma): Promise<Place> {
    const message = await db.message.findFirst({
      where: { id: messageId, deletedAt: null },
      select: { channelId: true, direct: { select: { conversationId: true } } },
    });
    if (!message) throw new NotFoundException();
    return this.places.find(userId, placeOf(message), db);
  }

  async one(id: string, place: Place): Promise<Message> {
    const [message] = await this.reader.read(
      { ...inPlace(place), id },
      { viewerId: place.viewerId, serverId: place.serverId },
    );
    if (!message) throw new NotFoundException();
    return message;
  }

  announce(
    place: Place,
    event: 'message:created' | 'message:updated',
    message: Message,
  ): Promise<void> {
    return this.tell(place, event, message);
  }

  /** Reaches exactly the people who can see the place now, not when the request came in. */
  async tell<Event extends ServerEvent>(
    { id, serverId }: Pick<Place, 'id' | 'serverId'>,
    event: Event,
    data: ServerEventData<Event>,
  ): Promise<void> {
    if (serverId) {
      this.realtime.toChannel(id, event, data);
      return;
    }
    const memberIds = await this.conversations.memberIds(id);
    if (memberIds.length > 0) this.realtime.toUsers(memberIds, event, data);
  }

  private async sentBefore(place: Place, clientNonce: string): Promise<Message | null> {
    const earlier = await this.prisma.message.findUnique({
      where: { authorId_clientNonce: { authorId: place.viewerId, clientNonce } },
      include: { direct: true },
    });
    if (!earlier) return null;
    if (placeOf(earlier) !== place.id || earlier.deletedAt) {
      throw gone('This message was already sent and is no longer here');
    }
    return this.one(earlier.id, place);
  }

  /**
   * Only people who can see the place are mentioned. The others would learn that it exists.
   * A block changes nothing here, or a name that stays plain would tell of it.
   */
  private async mentionsIn(
    content: string,
    { serverId, memberIds, may, id }: Place,
    tx: Db,
  ): Promise<{ userIds: string[]; everyone: boolean }> {
    const names = new Set(
      Array.from(content.matchAll(MENTION), ([, name = '']) =>
        name.toLowerCase().replace(/\.+$/, ''),
      ),
    );
    const everyone = names.delete('everyone') && may.mentionEveryone;
    if (names.size === 0) return { userIds: [], everyone };
    const people = await tx.user.findMany({
      where: {
        username: { in: [...names].slice(0, MAX_MENTIONS) },
        ...(serverId ? { memberships: { some: { serverId } } } : { id: { in: memberIds ?? [] } }),
      },
      select: { id: true },
    });
    let userIds = people.map((person) => person.id);
    if (serverId) {
      const visible = await this.permissions.visibleTo(serverId, userIds, tx);
      userIds = userIds.filter((userId) => visible.get(userId)?.includes(id));
    }
    return { userIds, everyone };
  }

  /** In conversations, every message counts as unread, so nobody is notified on top. */
  private async toNotify(
    messageId: string,
    { id: channelId, serverId, viewerId: actorId }: Place,
    mentioned: string[],
    answered: string | null,
    tx: Db,
  ): Promise<NewNotification[]> {
    if (!serverId) return [];
    const about = { serverId, channelId, messageId, actorId };
    const entries: NewNotification[] = mentioned.map((userId) => ({
      ...about,
      type: 'MENTION',
      userId,
    }));
    if (answered && !mentioned.includes(answered)) {
      const visible = await this.permissions.visibleTo(serverId, [answered], tx);
      if (visible.get(answered)?.includes(channelId)) {
        entries.push({ ...about, type: 'REPLY', userId: answered });
      }
    }
    const people = entries.map(({ userId }) => userId);
    const relations = await this.policy.between(actorId, people, tx);
    // The author is not among the relations, so nobody hears about their own messages.
    return entries.filter(({ userId }) => relations.get(userId)?.blocked === false);
  }
}

function requireWrite({ may, serverId }: Place): void {
  if (may.write) return;
  throw forbidden(serverId ? 'You can’t write in this channel' : 'You can’t write to this person');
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
