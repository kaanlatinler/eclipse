import { randomInt } from 'node:crypto';
import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  type createInvitationSchema,
  ErrorCode,
  type Invitation,
  type invitationPreviewSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { lockUser } from '../auth/lock-user.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Invitation as StoredInvitation, Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import {
  lockServer,
  PermissionService,
  requirePermission,
} from '../permissions/permission.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SocialPolicy } from '../social/social-policy.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { prepareToJoin } from './servers.service.js';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const CODE_LENGTH = 12;
const MAX_ACTIVE = 100;
const HOUR = 60 * 60 * 1000;
const SEND = { name: 'invitation-send', burst: 20, everyMs: 10_000 };
/** 71 random bits cannot be guessed. This only keeps people from trying. */
const LOOK_UP = {
  name: 'invitation',
  free: 30,
  baseMs: 5_000,
  maxMs: 15 * 60_000,
  windowMs: HOUR,
};

type Db = Prisma.TransactionClient;

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly throttle: ThrottleService,
    private readonly log: ModerationLogService,
    private readonly realtime: RealtimePublisher,
    private readonly policy: SocialPolicy,
    private readonly notifications: NotificationsService,
  ) {}

  async list(userId: string, serverId: string): Promise<Invitation[]> {
    requirePermission(await this.permissions.forServer(userId, serverId), 'MANAGE_INVITATIONS');
    const rows = await this.prisma.invitation.findMany({
      where: { serverId, ...this.usable() },
      include: { createdBy: { select: { username: true } } },
      orderBy: { id: 'desc' },
    });
    return rows.map((row) => present(row, row.createdBy?.username ?? null));
  }

  create(
    userId: string,
    serverId: string,
    { maxUses, expiresInHours }: z.output<typeof createInvitationSchema>,
  ): Promise<Invitation> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_INVITATIONS');
      if ((await tx.invitation.count({ where: { serverId, ...this.usable() } })) >= MAX_ACTIVE) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          ErrorCode.LIMIT_REACHED,
          'There are too many open invitations. Revoke some first.',
        );
      }
      const row = await tx.invitation.create({
        data: {
          serverId,
          createdById: userId,
          maxUses,
          code: Array.from({ length: CODE_LENGTH }, () =>
            ALPHABET.charAt(randomInt(ALPHABET.length)),
          ).join(''),
          expiresAt: expiresInHours === null ? null : new Date(Date.now() + expiresInHours * HOUR),
        },
        include: { createdBy: { select: { username: true } } },
      });
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'INVITATION_CREATED',
          details: { maxUses, expiresInHours },
        },
        tx,
      );
      return present(row, row.createdBy?.username ?? null);
    });
  }

  revoke(userId: string, serverId: string, invitationId: string): Promise<void> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_INVITATIONS');
      const { count } = await tx.invitation.updateMany({
        where: { id: invitationId, serverId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException();
      await this.log.record({ serverId, actorId: userId, action: 'INVITATION_REVOKED' }, tx);
    });
  }

  async preview(userId: string, code: string): Promise<z.output<typeof invitationPreviewSchema>> {
    await this.throttle.attempt({ policy: LOOK_UP, subject: userId });
    const { serverId } = await this.findUsable(userId, code, this.prisma);
    const [server, memberCount, member] = await Promise.all([
      this.prisma.server.findUniqueOrThrow({ where: { id: serverId } }),
      this.prisma.serverMember.count({ where: { serverId } }),
      this.prisma.serverMember.findUnique({ where: { serverId_userId: { serverId, userId } } }),
    ]);
    return {
      serverName: server.name,
      description: server.description,
      memberCount,
      icon: server.iconFileId,
      serverId: member ? serverId : null,
    };
  }

  /** Returns the server. Accepting again as a member changes nothing. */
  async accept(userId: string, code: string): Promise<string> {
    await this.throttle.attempt({ policy: LOOK_UP, subject: userId });
    const { serverId } = await this.findUsable(userId, code, this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await lockServer(serverId, tx);
      const where = { serverId_userId: { serverId, userId } };
      if (await tx.serverMember.findUnique({ where })) return;
      // Again, now that no ban, revocation or other use can come in between.
      const { id } = await this.findUsable(userId, code, tx);
      await prepareToJoin(userId, tx);
      await tx.serverMember.create({ data: { serverId, userId } });
      await tx.invitation.update({ where: { id }, data: { useCount: { increment: 1 } } });
    });
    await this.realtime.serverChanged(serverId, { joined: [userId] });
    return serverId;
  }

  /** Puts an invitation in front of somebody who takes messages from the sender. */
  async send(userId: string, code: string, targetId: string): Promise<void> {
    await this.throttle.pace(SEND, userId);
    const { id: invitationId, serverId } = await this.findUsable(userId, code, this.prisma);
    await this.permissions.forServer(userId, serverId);
    const target = { serverId_userId: { serverId, userId: targetId } };
    const unreachable = () =>
      new ApiError(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, 'This person can’t be invited');
    if (!(await this.prisma.user.findUnique({ where: { id: targetId } }))) throw unreachable();
    const created = await this.prisma.$transaction(async (tx) => {
      // Against a block or the same invitation at the same moment.
      await lockUser(targetId, tx);
      const relations = await this.policy.between(userId, [targetId], tx);
      if (
        !this.policy.allows(relations.get(targetId), 'directMessagesFrom') ||
        (await tx.serverBan.findUnique({ where: target }))
      ) {
        throw unreachable();
      }
      if (await tx.serverMember.findUnique({ where: target })) return [];
      const entry = { type: 'SERVER_INVITATION', userId: targetId, actorId: userId } as const;
      if (await tx.notification.findFirst({ where: { ...entry, invitationId } })) return [];
      return this.notifications.create([{ ...entry, serverId, invitationId }], tx);
    });
    await this.notifications.announce(created);
  }

  private usable() {
    return {
      revokedAt: null,
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        { OR: [{ maxUses: null }, { useCount: { lt: this.prisma.invitation.fields.maxUses } }] },
      ],
    } satisfies Prisma.InvitationWhereInput;
  }

  /** One answer for unknown, expired, used up, revoked and banned: none of it is their business. */
  private async findUsable(userId: string, code: string, db: Db): Promise<StoredInvitation> {
    const invitation = await db.invitation.findUnique({ where: { ...this.usable(), code } });
    const banned =
      invitation &&
      (await db.serverBan.findUnique({
        where: { serverId_userId: { serverId: invitation.serverId, userId } },
      }));
    if (!invitation || banned) {
      throw new ApiError(
        HttpStatus.NOT_FOUND,
        ErrorCode.INVITATION_INVALID,
        'This invitation is wrong, used up or expired',
      );
    }
    return invitation;
  }
}

function present(row: StoredInvitation, createdBy: string | null): Invitation {
  const { id, code, maxUses, useCount, expiresAt } = row;
  return { id, code, createdBy, maxUses, useCount, expiresAt: expiresAt?.toISOString() ?? null };
}
