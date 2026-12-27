import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type Message } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import { ApiError } from '../http/api-error.js';
import {
  forbidden,
  PermissionService,
  requirePermission,
} from '../permissions/permission.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { MessageReader } from './message-reader.js';
import { lockMessage, MessagesService } from './messages.service.js';

const REACT = { name: 'message-react', burst: 20, everyMs: 500 };
const MAX_EMOJI = 20;
const MAX_PINS = 50;

/** Reactions and pins. */
@Injectable()
export class ReactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly messages: MessagesService,
    private readonly reader: MessageReader,
    private readonly throttle: ThrottleService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async react(userId: string, messageId: string, emoji: string, on: boolean): Promise<void> {
    const { channel } = await this.messages.placeOf(userId, messageId);
    await this.throttle.pace(REACT, userId);
    const changed = await this.prisma.$transaction(async (tx) => {
      await lockMessage(messageId, tx);
      const { permissions } = await this.messages.placeOf(userId, messageId, tx);
      // Taking one back is always fine.
      if (on && !permissions.has('SEND_MESSAGES')) {
        throw forbidden('You can’t react in this channel');
      }
      const reaction = { messageId, userId, emoji };
      if (!on) return (await tx.messageReaction.deleteMany({ where: reaction })).count > 0;
      const used = await tx.messageReaction.groupBy({ by: ['emoji'], where: { messageId } });
      if (used.length >= MAX_EMOJI && !used.some((entry) => entry.emoji === emoji)) {
        throw limit(`A message can have ${MAX_EMOJI} different reactions`);
      }
      const { count } = await tx.messageReaction.createMany({
        data: [reaction],
        skipDuplicates: true,
      });
      return count > 0;
    });
    if (!changed) return;
    this.realtime.toChannel(channel.id, on ? 'reaction:added' : 'reaction:removed', {
      channelId: channel.id,
      messageId,
      emoji,
      userId,
    });
  }

  async pin(userId: string, messageId: string, on: boolean): Promise<void> {
    const place = await this.messages.placeOf(userId, messageId);
    const channelId = place.channel.id;
    await this.throttle.pace(REACT, userId);
    const changed = await this.prisma.$transaction(async (tx) => {
      // The limit counts the whole channel.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${channelId}, 2))`;
      await lockMessage(messageId, tx);
      requirePermission(await this.messages.placeOf(userId, messageId, tx), 'MANAGE_MESSAGES');
      if (!on) return (await tx.pinnedMessage.deleteMany({ where: { messageId } })).count > 0;
      if (await tx.pinnedMessage.findUnique({ where: { messageId } })) return false;
      if ((await tx.pinnedMessage.count({ where: { message: { channelId } } })) >= MAX_PINS) {
        throw limit(`A channel can have ${MAX_PINS} pinned messages`);
      }
      await tx.pinnedMessage.create({ data: { messageId, pinnedById: userId } });
      return true;
    });
    if (changed)
      this.messages.announce('message:updated', await this.messages.one(messageId, place));
  }

  /** Newest message first. */
  async pins(userId: string, channelId: string): Promise<Message[]> {
    const { access } = await this.permissions.forChannel(userId, channelId);
    return this.reader.read(
      { channelId, pin: { isNot: null } },
      { viewerId: userId, serverId: access.serverId, order: 'desc' },
    );
  }
}

function limit(message: string): ApiError {
  return new ApiError(HttpStatus.CONFLICT, ErrorCode.LIMIT_REACHED, message);
}
