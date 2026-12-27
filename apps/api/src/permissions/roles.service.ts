import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  type changeMemberRolesSchema,
  type createRoleSchema,
  ErrorCode,
  type Permission,
  type Role,
  type updateRoleSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { withoutUndefined } from '../database/without-undefined.js';
import { ApiError } from '../http/api-error.js';
import { ModerationLogService } from '../moderation/moderation-log.service.js';
import {
  type Access,
  forbidden,
  PermissionService,
  requireGrantable,
  requireOutranks,
  requirePermission,
} from './permission.service.js';

const MAX_ROLES = 100;

const MEMBER_DEFAULTS: Permission[] = [
  'VIEW_CHANNEL',
  'SEND_MESSAGES',
  'ATTACH_FILES',
  'CONNECT',
  'SPEAK',
  'USE_VIDEO',
  'SHARE_SCREEN',
];
const MODERATOR_DEFAULTS: Permission[] = [
  'MANAGE_MEMBERS',
  'KICK_MEMBERS',
  'BAN_MEMBERS',
  'MANAGE_INVITATIONS',
  'MANAGE_MESSAGES',
  'MENTION_EVERYONE',
];

type Db = Prisma.TransactionClient;

@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly log: ModerationLogService,
  ) {}

  async createDefaults(serverId: string, tx: Db): Promise<void> {
    const defaults = [
      { kind: 'MEMBER', name: 'Member', permissions: MEMBER_DEFAULTS },
      { kind: 'MODERATOR', name: 'Moderator', permissions: MODERATOR_DEFAULTS },
      { kind: 'ADMINISTRATOR', name: 'Administrator', permissions: ['ADMINISTRATOR'] },
    ] satisfies { kind: Role['kind']; name: string; permissions: Permission[] }[];
    for (const [position, { permissions, ...role }] of defaults.entries()) {
      await tx.role.create({
        data: { ...role, serverId, position, permissions: { create: asRows(permissions) } },
      });
    }
  }

  /** Highest first. */
  async list(serverId: string, db: Db = this.prisma): Promise<Role[]> {
    const roles = await db.role.findMany({
      where: { serverId },
      include: { permissions: true },
      orderBy: { position: 'desc' },
    });
    return roles.map(present);
  }

  create(
    userId: string,
    serverId: string,
    { name, color, permissions }: z.output<typeof createRoleSchema>,
  ): Promise<Role> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_ROLES');
      requireOutranks(access, 0);
      requireGrantable(access, permissions);
      if ((await tx.role.count({ where: { serverId } })) >= MAX_ROLES) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          ErrorCode.LIMIT_REACHED,
          `A server can have ${MAX_ROLES} roles`,
        );
      }
      // New roles start at the bottom, just above the one that everybody has.
      await tx.role.updateMany({
        where: { serverId, kind: { not: 'MEMBER' } },
        data: { position: { increment: 1 } },
      });
      const role = await tx.role.create({
        data: {
          serverId,
          name,
          color,
          position: 1,
          permissions: { create: asRows(permissions) },
        },
        include: { permissions: true },
      });
      await this.record(access, 'ROLE_CREATED', { name, permissions }, tx);
      return present(role);
    });
  }

  update(
    userId: string,
    serverId: string,
    roleId: string,
    { permissions, ...changes }: z.output<typeof updateRoleSchema>,
  ): Promise<Role> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      const role = await this.findChangeable(access, roleId, tx);
      if (role.kind === 'MEMBER' && changes.name !== undefined) {
        throw forbidden('The role of all members keeps its name');
      }
      if (permissions) {
        const before = new Set(role.permissions);
        const after = new Set(permissions);
        requireGrantable(access, [...before.symmetricDifference(after)]);
        if (role.kind === 'MEMBER' && after.has('ADMINISTRATOR')) {
          throw forbidden('Not everybody can be an administrator');
        }
        await tx.rolePermission.deleteMany({ where: { roleId } });
        await tx.rolePermission.createMany({
          data: permissions.map((permission) => ({ roleId, permission })),
        });
      }
      const updated = await tx.role.update({
        where: { id: roleId },
        data: withoutUndefined(changes),
        include: { permissions: true },
      });
      await this.record(
        access,
        'ROLE_UPDATED',
        {
          name: updated.name,
          ...(permissions && { before: role.permissions, after: permissions }),
        },
        tx,
      );
      return present(updated);
    });
  }

  delete(userId: string, serverId: string, roleId: string): Promise<void> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      const role = await this.findChangeable(access, roleId, tx);
      if (role.kind === 'MEMBER') throw forbidden('The role of all members cannot be deleted');
      // Deleting it takes its permissions away, like editing it does.
      requireGrantable(access, role.permissions);
      await this.requireCarried(access, [roleId], tx);
      await tx.role.delete({ where: { id: roleId } });
      await this.record(access, 'ROLE_DELETED', { name: role.name }, tx);
    });
  }

  /** `roleIds` is the whole new order, highest first. Roles the actor cannot touch stay put. */
  reorder(userId: string, serverId: string, roleIds: string[]): Promise<Role[]> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_ROLES');
      const current = (await this.list(serverId, tx)).filter(({ kind }) => kind !== 'MEMBER');
      const known = new Set(current.map(({ id }) => id));
      if (roleIds.length !== known.size || !new Set(roleIds).isSupersetOf(known)) {
        throw outOfDate('The roles have changed. Look at them again.');
      }
      const fixed = current.filter(({ position }) => position >= access.rank);
      if (fixed.some(({ id }, index) => roleIds[index] !== id)) {
        throw forbidden('Your highest role is not high enough');
      }
      for (const [index, id] of roleIds.entries()) {
        await tx.role.update({ where: { id }, data: { position: roleIds.length - index } });
      }
      await this.record(access, 'ROLE_UPDATED', { reordered: true }, tx);
      return this.list(serverId, tx);
    });
  }

  /** Gives and takes roles. The one that everybody has is not among them. */
  assign(
    userId: string,
    serverId: string,
    targetId: string,
    { add, remove }: z.output<typeof changeMemberRolesSchema>,
  ): Promise<void> {
    return this.permissions.change(userId, serverId, async (tx, access) => {
      requirePermission(access, 'MANAGE_ROLES');
      const target = await this.permissions.forServer(targetId, serverId, tx);
      if (target.userId !== access.userId) requireOutranks(access, target.rank);

      const before = new Set(target.subject.roles.map(({ id }) => id));
      const after = before.union(new Set(add)).difference(new Set(remove));
      const roles = new Map((await this.list(serverId, tx)).map((role) => [role.id, role]));
      for (const id of [...add, ...remove]) {
        const role = roles.get(id);
        if (!role || role.kind === 'MEMBER') throw new NotFoundException();
      }
      const changed = [...before.symmetricDifference(after)];
      if (changed.length === 0) return;
      for (const id of changed) {
        const role = roles.get(id);
        if (!role) throw new NotFoundException();
        requireOutranks(access, role.position);
        // Both ways: taking a right away needs it as much as giving it.
        requireGrantable(access, role.permissions);
      }
      await this.requireCarried(access, changed, tx);
      await tx.memberRole.deleteMany({
        where: { serverId, userId: targetId, roleId: { in: [...before.difference(after)] } },
      });
      await tx.memberRole.createMany({
        data: [...after.difference(before)].map((roleId) => ({
          serverId,
          userId: targetId,
          roleId,
        })),
      });
      const names = (ids: Set<string>) => [...ids].map((id) => roles.get(id)?.name ?? '');
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'MEMBER_ROLES_CHANGED',
          targetUserId: targetId,
          details: { before: names(before), after: names(after) },
        },
        tx,
      );
    });
  }

  /** A role also carries what channels allow and deny it, and that is handed on with it. */
  private async requireCarried(access: Access, roleIds: string[], tx: Db): Promise<void> {
    const carried = await tx.channelPermission.findMany({
      where: { serverId: access.serverId, roleId: { in: roleIds } },
      select: { channelId: true, permission: true },
      distinct: ['channelId', 'permission'],
    });
    await this.permissions.requireGrantableIn(access, carried, tx);
  }

  private async findChangeable(access: Access, roleId: string, tx: Db): Promise<Role> {
    requirePermission(access, 'MANAGE_ROLES');
    const role = await tx.role.findUnique({
      where: { id: roleId, serverId: access.serverId },
      include: { permissions: true },
    });
    if (!role) throw new NotFoundException();
    requireOutranks(access, role.position);
    return present(role);
  }

  private async record(
    { serverId, userId }: Access,
    action: 'ROLE_CREATED' | 'ROLE_UPDATED' | 'ROLE_DELETED',
    details: Prisma.InputJsonObject,
    tx: Db,
  ): Promise<void> {
    await this.log.record({ serverId, actorId: userId, action, details }, tx);
  }
}

function asRows(permissions: Permission[]): { permission: Permission }[] {
  return permissions.map((permission) => ({ permission }));
}

function present(role: Prisma.RoleGetPayload<{ include: { permissions: true } }>): Role {
  const { id, kind, name, color, position } = role;
  const permissions = role.permissions.map(({ permission }) => permission);
  return { id, kind, name, color, position, permissions };
}

export function outOfDate(message: string): ApiError {
  return new ApiError(HttpStatus.CONFLICT, ErrorCode.OUT_OF_DATE, message);
}
