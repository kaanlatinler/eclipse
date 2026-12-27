import { HttpStatus, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import {
  ErrorCode,
  type Server,
  type ServerSummary,
  type transferServerSchema,
  type updateServerSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { lockActiveUser } from '../auth/lock-user.js';
import { mails } from '../auth/mails.js';
import { PasswordConfirmation } from '../auth/password-confirmation.js';
import { ChannelsService } from '../channels/channels.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { withoutUndefined } from '../database/without-undefined.js';
import type { Prisma } from '../generated/prisma/client.js';
import { FilesService } from '../files/files.service.js';
import { ApiError } from '../http/api-error.js';
import { MailService } from '../mail/mail.service.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  type Access,
  forbidden,
  PermissionService,
  requirePermission,
} from '../permissions/permission.service.js';
import { RolesService } from '../permissions/roles.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';

const MAX_MEMBERSHIPS = 100;
const HOUR = 60 * 60 * 1000;
const CREATE_SERVER = {
  name: 'create-server',
  free: 10,
  baseMs: 60_000,
  maxMs: HOUR,
  windowMs: HOUR,
};

type Db = Prisma.TransactionClient;

@Injectable()
export class ServersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly roles: RolesService,
    private readonly channels: ChannelsService,
    private readonly passwords: PasswordConfirmation,
    private readonly throttle: ThrottleService,
    private readonly log: ModerationLogService,
    private readonly audit: AuditService,
    private readonly realtime: RealtimePublisher,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  /** In the order they were joined. */
  async list(userId: string): Promise<ServerSummary[]> {
    const memberships = await this.prisma.serverMember.findMany({
      where: { userId },
      select: { server: { select: { id: true, name: true, iconFileId: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return memberships.map(({ server: { id, name, iconFileId } }) => ({
      id,
      name,
      icon: iconFileId,
    }));
  }

  async get(userId: string, serverId: string): Promise<Server> {
    return this.describe(await this.permissions.forServer(userId, serverId), this.prisma);
  }

  async create(userId: string, name: string): Promise<Server> {
    await this.throttle.attempt({ policy: CREATE_SERVER, subject: userId });
    const server = await this.prisma.$transaction(async (tx) => {
      await prepareToJoin(userId, tx);
      const { id } = await tx.server.create({
        data: { name, ownerId: userId, members: { create: { userId } } },
      });
      await this.roles.createDefaults(id, tx);
      await this.channels.createDefaults(id, tx);
      return this.describe(await this.permissions.forServer(userId, id, tx), tx);
    });
    await this.realtime.serverChanged(server.id, { joined: [userId] });
    return server;
  }

  update(
    userId: string,
    serverId: string,
    changes: z.output<typeof updateServerSchema>,
  ): Promise<Server> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_SERVER');
      const { name } = await tx.server.update({
        where: { id: serverId },
        data: withoutUndefined(changes),
      });
      await this.log.record(
        { serverId, actorId: userId, action: 'SERVER_UPDATED', details: { name } },
        tx,
      );
      return this.describe(access, tx);
    });
  }

  async setIcon(userId: string, serverId: string, fileId: string | null): Promise<Server> {
    const { before, server } = await this.permissions.change(
      userId,
      serverId,
      async (tx, access) => {
        requirePermission(access, 'MANAGE_SERVER');
        if (fileId) await this.files.claimPicture(userId, fileId, 'SERVER_ICON', tx);
        const where = { id: serverId };
        const { iconFileId } = await tx.server.findUniqueOrThrow({ where });
        const { name } = await tx.server.update({ where, data: { iconFileId: fileId } });
        await this.log.record(
          { serverId, actorId: userId, action: 'SERVER_UPDATED', details: { name } },
          tx,
        );
        return { before: iconFileId, server: await this.describe(access, tx) };
      },
    );
    if (before) await this.files.discardLeftovers([before]);
    return server;
  }

  async delete(
    userId: string,
    serverId: string,
    currentPassword: string,
    ip: string,
  ): Promise<void> {
    requireOwner(await this.permissions.forServer(userId, serverId));
    await this.passwords.confirm(userId, currentPassword);
    const icon = await this.permissions.change(userId, serverId, async (tx, access) => {
      requireOwner(access);
      const { name, iconFileId } = await this.remove(serverId, tx);
      // The server's own log goes with it.
      await this.audit.record(
        { event: 'server.deleted', userId, ip, metadata: { serverId, name } },
        tx,
      );
      return iconFileId;
    });
    if (icon) await this.files.discardLeftovers([icon]);
  }

  /** For the platform's administrators. The caller has checked that it is one. */
  async deleteAsPlatform(
    adminId: string,
    serverId: string,
    reason: string,
    ip: string,
  ): Promise<void> {
    const { name, email, icon } = await this.permissions.changeAsPlatform(serverId, async (tx) => {
      const server = await tx.server.findUnique({
        where: { id: serverId, deletedAt: null },
        include: { owner: { select: { email: true } } },
      });
      if (!server) throw new NotFoundException();
      const { name, ownerId } = server;
      const { iconFileId: icon } = await this.remove(serverId, tx);
      await this.log.record(
        {
          action: 'SERVER_REMOVED',
          actorId: adminId,
          targetUserId: ownerId,
          reason,
          details: { name },
        },
        tx,
      );
      await this.audit.record(
        {
          event: 'admin.server_deleted',
          userId: adminId,
          ip,
          metadata: { serverId, name, ownerId, reason },
        },
        tx,
      );
      return { name, email: server.owner.email, icon };
    });
    if (icon) await this.files.discardLeftovers([icon]);
    if (email) this.mail.send(mails.serverRemoved(email, name, reason));
  }

  /** Nobody is in it any more, and so nobody can see it. `RemovalService` erases the rest. */
  private async remove(
    serverId: string,
    tx: Db,
  ): Promise<{ name: string; iconFileId: string | null }> {
    await tx.serverMember.deleteMany({ where: { serverId } });
    await tx.invitation.deleteMany({ where: { serverId } });
    await this.notifications.withdraw({ serverId }, tx);
    const where = { id: serverId };
    const select = { name: true, iconFileId: true };
    const before = await tx.server.findUniqueOrThrow({ where, select });
    await tx.server.update({ where, data: { deletedAt: new Date(), iconFileId: null } });
    return before;
  }

  /** Those that are deleted, once all their channels are erased. */
  async eraseRemoved(): Promise<void> {
    await this.prisma.server.deleteMany({
      where: { deletedAt: { not: null }, channels: { none: {} } },
    });
  }

  async transfer(
    userId: string,
    serverId: string,
    { userId: newOwnerId, currentPassword }: z.output<typeof transferServerSchema>,
  ): Promise<void> {
    requireOwner(await this.permissions.forServer(userId, serverId));
    await this.passwords.confirm(userId, currentPassword);
    await this.permissions.change(userId, serverId, async (tx, access) => {
      requireOwner(access);
      const member = await tx.serverMember.findUnique({
        where: { serverId_userId: { serverId, userId: newOwnerId } },
      });
      if (!member || !(await lockActiveUser(newOwnerId, tx))) throw new NotFoundException();
      await tx.server.update({ where: { id: serverId }, data: { ownerId: newOwnerId } });
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'OWNERSHIP_TRANSFERRED',
          targetUserId: newOwnerId,
        },
        tx,
      );
    });
  }

  private async describe(access: Access, db: Db): Promise<Server> {
    const { id, name, description, ownerId, iconFileId } = await db.server.findUniqueOrThrow({
      where: { id: access.serverId },
    });
    return {
      id,
      name,
      description,
      icon: iconFileId,
      ownerId,
      permissions: [...access.permissions],
      rank: access.rank,
      roles: await this.roles.list(id, db),
      channels: await this.channels.listVisible(access, db),
    };
  }
}

/** Locks the person's row, so that the limit holds and the account cannot vanish meanwhile. */
export async function prepareToJoin(userId: string, tx: Db): Promise<void> {
  if (!(await lockActiveUser(userId, tx))) throw new UnauthorizedException();
  if ((await tx.serverMember.count({ where: { userId } })) >= MAX_MEMBERSHIPS) {
    throw new ApiError(
      HttpStatus.CONFLICT,
      ErrorCode.LIMIT_REACHED,
      `You can be in ${MAX_MEMBERSHIPS} servers`,
    );
  }
}

function requireOwner({ subject }: Access): void {
  if (!subject.isOwner) throw forbidden('Only the owner can do this');
}
