import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  channelPermissions,
  ErrorCode,
  type Override,
  type Permission,
  serverPermissions,
  type Subject,
} from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import type { Channel, ChannelPermission, Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';

/** One member's standing in one server, read at one moment. */
export interface Access {
  userId: string;
  serverId: string;
  ownerId: string;
  subject: Subject;
  permissions: Set<Permission>;
  /** Position of the highest role. The owner stands above every role. */
  rank: number;
}

export interface ChannelAccess {
  channel: Channel;
  access: Access;
  permissions: Set<Permission>;
}

type Db = Prisma.TransactionClient;
type StoredChannel = Channel & { permissions: ChannelPermission[] };

/**
 * The only place that answers "may this person do this here". Somebody who is not a member, or
 * cannot see a channel, gets the same 404 as for something that does not exist.
 *
 * To answer from one consistent read, it queries servers, members and channels itself.
 */
@Injectable()
export class PermissionService {
  constructor(private readonly prisma: PrismaService) {}

  async forServer(userId: string, serverId: string, db: Db = this.prisma): Promise<Access> {
    const member = await db.serverMember.findUnique({
      where: { serverId_userId: { serverId, userId } },
      include: {
        server: {
          select: {
            ownerId: true,
            roles: { where: { kind: 'MEMBER' }, include: { permissions: true } },
          },
        },
        roles: { include: { role: { include: { permissions: true } } } },
      },
    });
    if (!member) throw new NotFoundException();
    const [memberRole] = member.server.roles;
    if (!memberRole) throw new Error(`Server ${serverId} has no member role`);

    const grant = (role: typeof memberRole) => ({
      id: role.id,
      permissions: role.permissions.map(({ permission }) => permission),
    });
    const { ownerId } = member.server;
    const isOwner = ownerId === member.userId;
    const subject = {
      userId: member.userId,
      isOwner,
      memberRole: grant(memberRole),
      roles: member.roles.map(({ role }) => grant(role)),
    };
    return {
      userId: member.userId,
      serverId: member.serverId,
      ownerId,
      subject,
      permissions: serverPermissions(subject),
      rank: isOwner
        ? Number.MAX_SAFE_INTEGER
        : Math.max(0, ...member.roles.map(({ role }) => role.position)),
    };
  }

  /** Throws 404 unless the person can see the channel. */
  async forChannel(
    userId: string,
    channelId: string,
    db: Db = this.prisma,
  ): Promise<ChannelAccess> {
    const channel = await db.channel.findUnique({ where: { id: channelId } });
    if (!channel) throw new NotFoundException();
    const access = await this.forServer(userId, channel.serverId, db);
    const visible = await this.visibleChannels(access, db);
    const found = visible.find((entry) => entry.channel.id === channelId);
    if (!found) throw new NotFoundException();
    return { ...found, access };
  }

  /** In display order. A category is visible too if anything in it is. */
  async visibleChannels(
    access: Access,
    db: Db = this.prisma,
  ): Promise<{ channel: Channel; permissions: Set<Permission> }[]> {
    const evaluated = await this.evaluateChannels(access, db);
    const parents = new Set(
      evaluated
        .filter(({ permissions }) => permissions.has('VIEW_CHANNEL'))
        .map(({ channel }) => channel.parentId),
    );
    return evaluated.filter(
      ({ channel, permissions }) => permissions.has('VIEW_CHANNEL') || parents.has(channel.id),
    );
  }

  /**
   * An override can be made, removed or handed on only by somebody who has that permission
   * wherever it counts. For a category that includes the channels in it.
   */
  async requireGrantableIn(
    access: Access,
    overrides: { channelId: string; permission: Permission }[],
    tx: Db,
  ): Promise<void> {
    if (overrides.length === 0 || access.permissions.has('ADMINISTRATOR')) return;
    const channels = await this.evaluateChannels(access, tx);
    for (const { channelId, permission } of overrides) {
      for (const { channel, permissions } of channels) {
        if (channel.id === channelId || channel.parentId === channelId) {
          requireGrantable(access, [permission], permissions);
        }
      }
    }
  }

  /** Every channel, also those the person cannot see. */
  private async evaluateChannels(
    access: Access,
    db: Db,
  ): Promise<{ channel: Channel; permissions: Set<Permission> }[]> {
    const { userId, subject, permissions: held } = access;
    const roleIds = [subject.memberRole, ...subject.roles].map(({ id }) => id);
    const all: StoredChannel[] = await db.channel.findMany({
      where: { serverId: access.serverId },
      include: {
        permissions: {
          // No override applies to an administrator, and nobody needs those of others.
          where: held.has('ADMINISTRATOR')
            ? { id: { in: [] } }
            : { OR: [{ roleId: { in: roleIds } }, { userId }] },
        },
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    const overridesOf = new Map(all.map(({ id, permissions }) => [id, permissions]));
    return all.map(({ permissions, ...channel }) => {
      const layers: Override[][] = [permissions];
      if (channel.parentId) layers.unshift(overridesOf.get(channel.parentId) ?? []);
      return { channel, permissions: channelPermissions(subject, layers) };
    });
  }

  /**
   * Runs a change to roles, members or channels. All such changes in a server happen one after
   * another, and `access` is read once it is this one's turn, so a right that was just taken
   * away no longer counts.
   */
  async change<Result>(
    userId: string,
    serverId: string,
    run: (tx: Db, access: Access) => Promise<Result>,
  ): Promise<Result> {
    return this.prisma.$transaction(async (tx) => {
      await lockServer(serverId, tx);
      return run(tx, await this.forServer(userId, serverId, tx));
    });
  }

  /** The same for one channel the person can see. */
  async changeChannel<Result>(
    userId: string,
    channelId: string,
    run: (tx: Db, access: ChannelAccess) => Promise<Result>,
  ): Promise<Result> {
    const channel = await this.prisma.channel.findUnique({ where: { id: channelId } });
    if (!channel) throw new NotFoundException();
    return this.prisma.$transaction(async (tx) => {
      await lockServer(channel.serverId, tx);
      return run(tx, await this.forChannel(userId, channelId, tx));
    });
  }
}

/** Every change to a server's members, roles, channels or owner holds this lock. */
export async function lockServer(serverId: string, tx: Db): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "servers" WHERE "id" = ${serverId}::uuid FOR UPDATE`;
}

export function requirePermission(
  { permissions }: { permissions: Set<Permission> },
  permission: Permission,
): void {
  if (!permissions.has(permission)) throw forbidden('You don’t have permission to do this');
}

/** Rights can only be passed on by somebody who has them, and ADMINISTRATOR only by the owner. */
export function requireGrantable(
  access: Access,
  permissions: Iterable<Permission>,
  held: Set<Permission> = access.permissions,
): void {
  for (const permission of permissions) {
    const allowed = permission === 'ADMINISTRATOR' ? access.subject.isOwner : held.has(permission);
    if (!allowed) throw forbidden('You can only change permissions that you have yourself');
  }
}

export function requireOutranks(access: Access, position: number): void {
  if (access.rank <= position) throw forbidden('Your highest role is not high enough');
}

export function forbidden(message: string): ApiError {
  return new ApiError(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, message);
}
