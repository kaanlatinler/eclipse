import { Injectable } from '@nestjs/common';
import { canWrite } from '@eclipse/shared';
import { ConversationsService } from '../conversations/conversations.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PermissionService } from '../permissions/permission.service.js';

/** Where messages are, a channel or a conversation, and what one person may do there. */
export interface Place {
  id: string;
  viewerId: string;
  /** Null in a conversation. */
  serverId: string | null;
  /** Everybody in the conversation. Null in a channel. */
  memberIds: string[] | null;
  may: {
    write: boolean;
    attach: boolean;
    react: boolean;
    pin: boolean;
    /** Delete what others wrote. */
    moderate: boolean;
    mentionEveryone: boolean;
  };
}

/** Everything about messages asks here first, so channels and conversations follow one path. */
@Injectable()
export class PlacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly conversations: ConversationsService,
  ) {}

  /** Throws 404 for a place that the person cannot see. */
  async find(
    userId: string,
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Place> {
    const stored = await db.channel.findUnique({ where: { id, deletedAt: null } });
    if (stored) {
      const { channel, access, permissions } = await this.permissions.forChannel(
        userId,
        stored,
        db,
      );
      return {
        id,
        viewerId: userId,
        serverId: access.serverId,
        memberIds: null,
        may: {
          write: canWrite(channel.type, permissions),
          attach: permissions.has('ATTACH_FILES'),
          react: permissions.has('SEND_MESSAGES'),
          pin: permissions.has('MANAGE_MESSAGES'),
          moderate: permissions.has('MANAGE_MESSAGES'),
          mentionEveryone: permissions.has('MENTION_EVERYONE'),
        },
      };
    }
    const { memberIds, canWrite: open } = await this.conversations.find(userId, id, db);
    return {
      id,
      viewerId: userId,
      serverId: null,
      memberIds,
      may: {
        write: open,
        attach: open,
        react: open,
        pin: open,
        moderate: false,
        mentionEveryone: false,
      },
    };
  }
}

/** The place of a stored message. */
export function placeOf(message: {
  channelId: string | null;
  direct: { conversationId: string } | null;
}): string {
  const id = message.channelId ?? message.direct?.conversationId;
  if (!id) throw new Error('A message is nowhere');
  return id;
}

/** Matches the messages of a place. */
export function inPlace({ id, serverId }: Place): Prisma.MessageWhereInput {
  return serverId ? { channelId: id } : { direct: { conversationId: id } };
}
