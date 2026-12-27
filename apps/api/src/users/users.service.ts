import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type SelfUser, type updateProfileSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { withoutUndefined } from '../database/without-undefined.js';

const PROFILE = { displayName: true, bio: true, accentColor: true, customStatus: true } as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getSelf(userId: string, db: Prisma.TransactionClient = this.prisma): Promise<SelfUser> {
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        email: true,
        platformRole: true,
        createdAt: true,
        profile: { select: PROFILE },
      },
    });
    if (!user.email || !user.profile) throw new Error(`User ${userId} is incomplete`);
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      ...user.profile,
      platformRole: user.platformRole,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async updateProfile(
    userId: string,
    changes: z.output<typeof updateProfileSchema>,
  ): Promise<SelfUser> {
    await this.prisma.userProfile.update({ where: { userId }, data: withoutUndefined(changes) });
    return this.getSelf(userId);
  }

  /**
   * Everything else that touches members locks the server first and then the person. Erasing
   * follows the same order, so it cannot deadlock with a kick or a ban.
   */
  async lockServersOf(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`
      SELECT 1 FROM "servers"
      WHERE "id" IN (SELECT "serverId" FROM "server_members" WHERE "userId" = ${userId}::uuid)
      ORDER BY "id" FOR UPDATE`;
  }

  /**
   * Erases a person and keeps a nameless row for the messages they wrote.
   * The caller holds the locks of `lockServersOf` and then the one on the user's row.
   */
  async erase(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    if ((await tx.server.count({ where: { ownerId: userId } })) > 0) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ErrorCode.OWNS_SERVERS,
        'Transfer or delete the servers you own first',
      );
    }
    const either = (a: string, b: string) => ({ OR: [{ [a]: userId }, { [b]: userId }] });
    await tx.userDevice.deleteMany({ where: { userId } });
    await tx.emailToken.deleteMany({ where: { userId } });
    await tx.userSettings.deleteMany({ where: { userId } });
    await tx.serverMember.deleteMany({ where: { userId } });
    await tx.channelPermission.deleteMany({ where: { userId } });
    await tx.friendship.deleteMany({ where: either('userAId', 'userBId') });
    await tx.friendRequest.deleteMany({ where: either('senderId', 'receiverId') });
    await tx.blockedUser.deleteMany({ where: either('blockerId', 'blockedId') });
    await tx.notification.deleteMany({ where: either('userId', 'actorId') });
    await tx.notificationSetting.deleteMany({ where: { userId } });
    await tx.channelReadState.deleteMany({ where: { userId } });
    // Groups go on without them, and with another owner. Conversations of two stay readable.
    await tx.directConversationMember.updateMany({
      where: { userId, leftAt: null, conversation: { type: 'GROUP' } },
      data: { leftAt: new Date() },
    });
    await tx.$executeRaw`
      UPDATE "direct_conversations" AS c SET "ownerId" = (
        SELECT m."userId" FROM "direct_conversation_members" AS m
        WHERE m."conversationId" = c."id" AND m."leftAt" IS NULL
        ORDER BY m."joinedAt", m."userId" LIMIT 1
      ) WHERE c."ownerId" = ${userId}::uuid`;
    await tx.userProfile.update({
      where: { userId },
      data: {
        displayName: 'Deleted user',
        bio: null,
        accentColor: null,
        avatarFileId: null,
        customStatus: null,
        customStatusEnds: null,
      },
    });
    await tx.user.update({
      where: { id: userId },
      data: {
        // A dash is not allowed in usernames, so nobody can register this one.
        username: `deleted-${randomBytes(8).toString('hex')}`,
        email: null,
        emailVerifiedAt: null,
        passwordHash: null,
        platformRole: 'USER',
        status: 'DELETED',
        deletedAt: new Date(),
      },
    });
  }
}
