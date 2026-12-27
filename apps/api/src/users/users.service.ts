import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode, type SelfUser } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';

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
        profile: { select: { displayName: true } },
      },
    });
    if (!user.email || !user.profile) throw new Error(`User ${userId} is incomplete`);
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.profile.displayName,
      platformRole: user.platformRole,
      createdAt: user.createdAt.toISOString(),
    };
  }

  /**
   * Erases a person and keeps a nameless row for the messages they wrote.
   * The caller holds the lock on the user's row.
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
    await tx.friendship.deleteMany({ where: either('userAId', 'userBId') });
    await tx.friendRequest.deleteMany({ where: either('senderId', 'receiverId') });
    await tx.blockedUser.deleteMany({ where: either('blockerId', 'blockedId') });
    await tx.notification.deleteMany({ where: either('userId', 'actorId') });
    await tx.notificationSetting.deleteMany({ where: { userId } });
    await tx.channelReadState.deleteMany({ where: { userId } });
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
