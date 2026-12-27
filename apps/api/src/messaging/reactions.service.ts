import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type Message } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import { ApiError } from '../http/api-error.js';
import { forbidden } from '../permissions/permission.service.js';
import { inPlace, PlacesService } from '../places/places.service.js';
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
    private readonly places: PlacesService,
    private readonly messages: MessagesService,
    private readonly reader: MessageReader,
    private readonly throttle: ThrottleService,
  ) {}

  async react(userId: string, messageId: string, emoji: string, on: boolean): Promise<void> {
    const place = await this.messages.placeOf(userId, messageId);
    await this.throttle.pace(REACT, userId);
    const changed = await this.prisma.$transaction(async (tx) => {
      await lockMessage(messageId, tx);
      const { may } = await this.messages.placeOf(userId, messageId, tx);
      // Taking one back is always fine.
      if (on && !may.react) {
        throw forbidden('You can’t react here');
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
    await this.messages.tell(place, on ? 'reaction:added' : 'reaction:removed', {
      placeId: place.id,
      messageId,
      emoji,
      userId,
    });
  }

  async pin(userId: string, messageId: string, on: boolean): Promise<void> {
    const place = await this.messages.placeOf(userId, messageId);
    await this.throttle.pace(REACT, userId);
    const changed = await this.prisma.$transaction(async (tx) => {
      // The limit counts the whole place.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${place.id}, 2))`;
      await lockMessage(messageId, tx);
      const { may } = await this.messages.placeOf(userId, messageId, tx);
      if (!may.pin) throw forbidden('You can’t pin messages here');
      if (!on) return (await tx.pinnedMessage.deleteMany({ where: { messageId } })).count > 0;
      if (await tx.pinnedMessage.findUnique({ where: { messageId } })) return false;
      if ((await tx.pinnedMessage.count({ where: { message: inPlace(place) } })) >= MAX_PINS) {
        throw limit(`There can be ${MAX_PINS} pinned messages`);
      }
      await tx.pinnedMessage.create({ data: { messageId, pinnedById: userId } });
      return true;
    });
    if (!changed) return;
    const message = await this.messages.one(messageId, place);
    await this.messages.announce(place, 'message:updated', message);
  }

  /** Newest message first. */
  async pins(userId: string, placeId: string): Promise<Message[]> {
    const place = await this.places.find(userId, placeId);
    return this.reader.read(
      { ...inPlace(place), pin: { isNot: null } },
      { viewerId: userId, serverId: place.serverId, order: 'desc' },
    );
  }
}

function limit(message: string): ApiError {
  return new ApiError(HttpStatus.CONFLICT, ErrorCode.LIMIT_REACHED, message);
}
