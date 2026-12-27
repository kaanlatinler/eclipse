import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  banListSchema,
  Member,
  memberPageSchema,
  memberQuerySchema,
  Presence,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  forbidden,
  PermissionService,
  requireOutranks,
  requirePermission,
} from '../permissions/permission.service.js';
import { PresenceService } from '../presence/presence.service.js';
import { SocialPolicy } from '../social/social-policy.service.js';

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly log: ModerationLogService,
    private readonly policy: SocialPolicy,
    private readonly presence: PresenceService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(
    userId: string,
    serverId: string,
    { q, after, limit }: z.output<typeof memberQuerySchema>,
  ): Promise<z.output<typeof memberPageSchema>> {
    await this.permissions.forServer(userId, serverId);
    // Prisma passes LIKE wildcards through.
    const startsWith = q?.replaceAll(/[\\%_]/g, '\\$&');
    const match = { startsWith: startsWith ?? '', mode: 'insensitive' as const };
    const rows = await this.prisma.serverMember.findMany({
      where: {
        serverId,
        ...(after && { userId: { gt: after } }),
        ...(startsWith && {
          OR: [
            { nickname: match },
            { user: { username: match } },
            { user: { profile: { displayName: match } } },
          ],
        }),
      },
      include: { roles: true, user: { select: { username: true, profile: true } } },
      orderBy: { userId: 'asc' },
      take: limit + 1,
    });
    const relations = await this.policy.between(
      userId,
      rows.map((row) => row.userId),
    );
    const presence = await this.presence.seen(relations);
    if (rows.some((row) => row.userId === userId)) {
      presence.set(userId, await this.presence.own(userId));
    }
    const items = rows.slice(0, limit).map((row) => {
      const relation = relations.get(row.userId);
      const open = row.userId === userId || this.policy.allows(relation, 'profileVisibleTo');
      return present(row, presence.get(row.userId) ?? 'OFFLINE', open);
    });
    return { items, nextCursor: rows.length > limit ? (items.at(-1)?.userId ?? null) : null };
  }

  rename(
    userId: string,
    serverId: string,
    targetId: string,
    nickname: string | null,
  ): Promise<void> {
    return this.permissions.change(
      userId,
      serverId,
      async (tx, access) => {
        const target = await this.permissions.forServer(targetId, serverId, tx);
        const own = target.userId === access.userId;
        if (!own) {
          requirePermission(access, 'MANAGE_MEMBERS');
          requireOutranks(access, target.rank);
        }
        await tx.serverMember.update({
          where: { serverId_userId: { serverId, userId: targetId } },
          data: { nickname },
        });
        if (own) return;
        await this.log.record(
          {
            serverId,
            actorId: userId,
            action: 'MEMBER_RENAMED',
            targetUserId: targetId,
            details: { nickname },
          },
          tx,
        );
      },
      { access: false },
    );
  }

  leave(userId: string, serverId: string): Promise<void> {
    return this.permissions.change(userId, serverId, async (tx, { subject }) => {
      if (subject.isOwner) throw forbidden('Transfer or delete the server first');
      await remove(serverId, userId, tx);
      await this.log.record(
        { serverId, actorId: userId, action: 'MEMBER_LEFT', targetUserId: userId },
        tx,
      );
    });
  }

  async kick(userId: string, serverId: string, targetId: string): Promise<void> {
    const notified = await this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'KICK_MEMBERS');
      requireOutranks(access, (await this.permissions.forServer(targetId, serverId, tx)).rank);
      await remove(serverId, targetId, tx);
      const moderationId = await this.log.record(
        { serverId, actorId: userId, action: 'MEMBER_KICKED', targetUserId: targetId },
        tx,
      );
      return this.tellOf(moderationId, targetId, serverId, tx);
    });
    await this.notifications.announce(notified);
  }

  /** Works on somebody who already left, too, but says nothing about people who were never here. */
  async ban(
    userId: string,
    serverId: string,
    targetId: string,
    reason: string | null,
  ): Promise<void> {
    const notified = await this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'BAN_MEMBERS');
      const where = { serverId_userId: { serverId, userId: targetId } };
      const member = await tx.serverMember.findUnique({ where });
      if (member) {
        requireOutranks(access, (await this.permissions.forServer(targetId, serverId, tx)).rank);
        await remove(serverId, targetId, tx);
      } else if (
        !(await tx.serverBan.findUnique({ where })) &&
        !(await tx.moderationLog.findFirst({
          where: {
            serverId,
            targetUserId: targetId,
            action: { in: ['MEMBER_LEFT', 'MEMBER_KICKED', 'MEMBER_BANNED'] },
            targetUser: { status: { not: 'DELETED' } },
          },
        }))
      ) {
        throw new NotFoundException();
      }
      await tx.serverBan.upsert({
        where,
        create: { serverId, userId: targetId, bannedById: userId, reason },
        update: { bannedById: userId, reason },
      });
      const moderationId = await this.log.record(
        { serverId, actorId: userId, action: 'MEMBER_BANNED', targetUserId: targetId, reason },
        tx,
      );
      // Whoever had left already need not hear of it. Changing the reason is no news either.
      return member ? this.tellOf(moderationId, targetId, serverId, tx) : [];
    });
    await this.notifications.announce(notified);
  }

  private tellOf(
    moderationId: string,
    userId: string,
    serverId: string,
    tx: Prisma.TransactionClient,
  ): Promise<{ id: string; userId: string }[]> {
    return this.notifications.create([{ type: 'MODERATION', userId, serverId, moderationId }], tx);
  }

  unban(userId: string, serverId: string, targetId: string): Promise<void> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'BAN_MEMBERS');
      const { count } = await tx.serverBan.deleteMany({ where: { serverId, userId: targetId } });
      if (count === 0) throw new NotFoundException();
      await this.log.record(
        { serverId, actorId: userId, action: 'MEMBER_UNBANNED', targetUserId: targetId },
        tx,
      );
    });
  }

  async listBans(userId: string, serverId: string): Promise<z.output<typeof banListSchema>> {
    requirePermission(await this.permissions.forServer(userId, serverId), 'BAN_MEMBERS');
    const bans = await this.prisma.serverBan.findMany({
      where: { serverId },
      include: { user: { select: { username: true, profile: true } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return {
      bans: bans.map((ban) => ({
        userId: ban.userId,
        username: ban.user.username,
        displayName: ban.user.profile?.displayName ?? ban.user.username,
        reason: ban.reason,
        createdAt: ban.createdAt.toISOString(),
      })),
    };
  }
}

/**
 * Roles go with the membership, by cascade. What channels deny this person stays, or leaving and
 * coming back would lift it.
 */
async function remove(
  serverId: string,
  userId: string,
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.serverMember.delete({ where: { serverId_userId: { serverId, userId } } });
  await tx.channelPermission.deleteMany({ where: { serverId, userId, effect: 'ALLOW' } });
}

type Row = Prisma.ServerMemberGetPayload<{
  include: { roles: true; user: { select: { username: true; profile: true } } };
}>;

function present(
  { userId, nickname, joinedAt, roles, user }: Row,
  presence: Presence,
  /** Whether the profile may be seen. */
  open: boolean,
): Member {
  const { username, profile } = user;
  return {
    userId,
    username,
    displayName: profile?.displayName ?? username,
    nickname,
    presence,
    bio: open ? (profile?.bio ?? null) : null,
    accentColor: profile?.accentColor ?? null,
    avatar: profile?.avatarFileId ?? null,
    customStatus: open ? (profile?.customStatus ?? null) : null,
    roleIds: roles.map(({ roleId }) => roleId),
    joinedAt: joinedAt.toISOString(),
  };
}
