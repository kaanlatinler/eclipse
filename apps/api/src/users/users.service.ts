import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { ErrorCode, type SelfUser, type updateProfileSchema } from '@eclipse/shared';
import type { z } from 'zod';
import { lockActiveUser } from '../auth/lock-user.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { FilesService } from '../files/files.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { withoutUndefined } from '../database/without-undefined.js';

const PROFILE = {
  displayName: true,
  bio: true,
  accentColor: true,
  customStatus: true,
  avatarFileId: true,
} as const;

/** Otherwise something could be written on somebody who is being erased. */
async function lock(userId: string, tx: Prisma.TransactionClient): Promise<void> {
  if (!(await lockActiveUser(userId, tx))) throw new UnauthorizedException();
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
    private readonly files: FilesService,
  ) {}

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
    const { avatarFileId: avatar, ...profile } = user.profile;
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      ...profile,
      avatar,
      platformRole: user.platformRole,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async updateProfile(
    userId: string,
    changes: z.output<typeof updateProfileSchema>,
  ): Promise<SelfUser> {
    return this.prisma.$transaction(async (tx) => {
      await lock(userId, tx);
      await tx.userProfile.update({ where: { userId }, data: withoutUndefined(changes) });
      return this.getSelf(userId, tx);
    });
  }

  async setAvatar(userId: string, fileId: string | null): Promise<SelfUser> {
    const before = await this.prisma.$transaction(async (tx) => {
      await lock(userId, tx);
      if (fileId) await this.files.claimPicture(userId, fileId, 'AVATAR', tx);
      const { avatarFileId } = await tx.userProfile.findUniqueOrThrow({ where: { userId } });
      await tx.userProfile.update({ where: { userId }, data: { avatarFileId: fileId } });
      return avatarFileId;
    });
    if (before) await this.files.discardLeftovers([before]);
    return this.getSelf(userId);
  }

  /**
   * Everything else that touches members locks the server or group first and then the person. Erasing
   * follows the same order, so it cannot deadlock with a kick or a ban.
   */
  async lockPlacesOf(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`
      SELECT 1 FROM "servers"
      WHERE "id" IN (SELECT "serverId" FROM "server_members" WHERE "userId" = ${userId}::uuid)
      ORDER BY "id" FOR UPDATE`;
    await this.conversations.lockGroupsOf(userId, tx);
  }

  /**
   * Erases a person and keeps a nameless row for the messages they wrote.
   * The caller holds the locks of `lockPlacesOf` and then the one on the user's row.
   */
  async erase(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    if ((await tx.server.count({ where: { ownerId: userId, deletedAt: null } })) > 0) {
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
    await this.conversations.leaveAll(userId, tx);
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
