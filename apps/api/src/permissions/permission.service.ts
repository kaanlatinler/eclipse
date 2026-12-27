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
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { Turns } from '../realtime/turns.js';
import { ThrottleService } from '../throttle/throttle.service.js';

const CHANGE = { name: 'server-change', burst: 60, everyMs: 1_000 };

/** One member's standing in one server, read at one moment. */
export interface Access {
  userId: string;
  serverId: string;
  ownerId: string;
  subject: Subject;
  permissions: Set<Permission>;
  /** Position of the highest role. The owner stands above every role. */
  rank: number;
  joinedAt: Date;
}

export interface ChannelAccess {
  channel: Channel;
  access: Access;
  permissions: Set<Permission>;
}

/** Deleting a server or channel deletes every message in it, which may take a while. */
const BIG_CHANGE = { timeout: 120_000 };
type Db = Prisma.TransactionClient;
type StoredChannel = Channel & { permissions: ChannelPermission[] };
export interface VisibleChannel {
  channel: Channel;
  permissions: Set<Permission>;
}

const withRoles = {
  server: {
    select: { ownerId: true, roles: { where: { kind: 'MEMBER' }, include: { permissions: true } } },
  },
  roles: { include: { role: { include: { permissions: true } } } },
} satisfies Prisma.ServerMemberInclude;
type StoredMember = Prisma.ServerMemberGetPayload<{ include: typeof withRoles }>;

/**
 * The only place that answers "may this person do this here". Somebody who is not a member, or
 * cannot see a channel, gets the same 404 as for something that does not exist.
 *
 * To answer from one consistent read, it queries servers, members and channels itself.
 */
@Injectable()
export class PermissionService {
  /** Changes to one server wait here for each other, without holding a database connection. */
  private readonly turns = new Turns();

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimePublisher,
    private readonly throttle: ThrottleService,
  ) {}

  async forServer(userId: string, serverId: string, db: Db = this.prisma): Promise<Access> {
    const member = await db.serverMember.findUnique({
      where: { serverId_userId: { serverId, userId } },
      include: withRoles,
    });
    if (!member) throw new NotFoundException();
    return accessOf(member);
  }

  /** Every server of one person, with the channels they can see in it. */
  async forEveryServer(
    userId: string,
    db: Db = this.prisma,
  ): Promise<{ access: Access; channels: VisibleChannel[] }[]> {
    const members = await db.serverMember.findMany({ where: { userId }, include: withRoles });
    const all = members.map(accessOf);
    const channels = await this.loadChannels(
      all.map(({ serverId }) => serverId),
      all,
      db,
    );
    return all.map((access) => ({
      access,
      channels: visible(evaluate(access, channels.get(access.serverId) ?? [])),
    }));
  }

  /** The channels each of these people can see. Whoever is not a member is left out. */
  async visibleTo(
    serverId: string,
    userIds: readonly string[],
    db: Db = this.prisma,
  ): Promise<Map<string, string[]>> {
    const members = await db.serverMember.findMany({
      where: { serverId, userId: { in: [...userIds] } },
      include: withRoles,
    });
    const all = members.map(accessOf);
    const channels = (await this.loadChannels([serverId], all, db)).get(serverId) ?? [];
    return new Map(
      all.map((access) => [
        access.userId,
        visible(evaluate(access, channels)).map(({ channel }) => channel.id),
      ]),
    );
  }

  /** What these people may do in a channel. Whoever cannot see it is left out. */
  async inChannel(
    { id, serverId }: { id: string; serverId: string },
    userIds: readonly string[],
    db: Db = this.prisma,
  ): Promise<Map<string, Set<Permission>>> {
    const members = await db.serverMember.findMany({
      where: { serverId, userId: { in: [...userIds] } },
      include: withRoles,
    });
    const all = members.map(accessOf);
    const channels = (await this.loadChannels([serverId], all, db)).get(serverId) ?? [];
    return new Map(
      all.flatMap((access) => {
        const found = visible(evaluate(access, channels)).find(({ channel }) => channel.id === id);
        return found ? [[access.userId, found.permissions] as const] : [];
      }),
    );
  }

  /**
   * People who have this right in a channel through a role or an override of their own. Whoever has
   * it only because every member does is left out.
   */
  async whoMay(
    channel: { id: string; serverId: string },
    permission: Permission,
    db: Db = this.prisma,
  ): Promise<string[]> {
    const { serverId } = channel;
    const { ownerId } = await db.server.findUniqueOrThrow({ where: { id: serverId } });
    const candidates = await db.serverMember.findMany({
      where: { serverId, OR: [{ roles: { some: {} } }, { userId: ownerId }] },
      select: { userId: true },
    });
    const named = await db.channelPermission.findMany({
      where: { serverId, permission, effect: 'ALLOW', userId: { not: null } },
      select: { userId: true },
    });
    const userIds = new Set([...candidates, ...named].flatMap(({ userId }) => userId ?? []));
    const rights = await this.inChannel(channel, [...userIds], db);
    return [...rights].flatMap(([userId, held]) => (held.has(permission) ? [userId] : []));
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
  async visibleChannels(access: Access, db: Db = this.prisma): Promise<VisibleChannel[]> {
    return visible(await this.evaluateChannels(access, db));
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
  private async evaluateChannels(access: Access, db: Db): Promise<VisibleChannel[]> {
    const channels = await this.loadChannels([access.serverId], [access], db);
    return evaluate(access, channels.get(access.serverId) ?? []);
  }

  /** Channels by server, in display order, with the overrides that concern these people. */
  private async loadChannels(
    serverIds: string[],
    people: readonly Access[],
    db: Db,
  ): Promise<Map<string, StoredChannel[]>> {
    // No override applies to an administrator.
    const concerned = people.filter(({ permissions }) => !permissions.has('ADMINISTRATOR'));
    const roleIds = new Set(
      concerned.flatMap(({ subject }) =>
        [subject.memberRole, ...subject.roles].map(({ id }) => id),
      ),
    );
    const userIds = new Set(concerned.map(({ userId }) => userId));
    const all = await db.channel.findMany({
      where: { serverId: { in: serverIds } },
      include: {
        permissions: {
          where: { OR: [{ roleId: { in: [...roleIds] } }, { userId: { in: [...userIds] } }] },
        },
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    return Map.groupBy(all, ({ serverId }) => serverId);
  }

  /**
   * Runs a change to roles, members or channels. All such changes in a server happen one after
   * another, and `access` is read once it is this one's turn, so a right that was just taken
   * away no longer counts. Afterwards the members' connections are brought up to date, which costs
   * less if the change cannot affect who sees what.
   */
  async change<Result>(
    userId: string,
    serverId: string,
    run: (tx: Db, access: Access) => Promise<Result>,
    affects: { access: boolean } = { access: true },
  ): Promise<Result> {
    await this.throttle.pace(CHANGE, userId);
    return this.inTurn(
      serverId,
      async (tx) => run(tx, await this.forServer(userId, serverId, tx)),
      affects,
    );
  }

  /** For the platform's administrators, who need not be members. The caller checks who they are. */
  changeAsPlatform<Result>(serverId: string, run: (tx: Db) => Promise<Result>): Promise<Result> {
    return this.inTurn(serverId, run, { access: true });
  }

  private async inTurn<Result>(
    serverId: string,
    run: (tx: Db) => Promise<Result>,
    affects: { access: boolean },
  ): Promise<Result> {
    const result = await this.turns.take([serverId], () =>
      this.prisma.$transaction(async (tx) => {
        await lockServer(serverId, tx);
        return run(tx);
      }, BIG_CHANGE),
    );
    await this.realtime.serverChanged(serverId, affects);
    return result;
  }

  /** The same for one channel the person can see. */
  async changeChannel<Result>(
    userId: string,
    channelId: string,
    run: (tx: Db, access: ChannelAccess) => Promise<Result>,
  ): Promise<Result> {
    const channel = await this.prisma.channel.findUnique({ where: { id: channelId } });
    if (!channel) throw new NotFoundException();
    return this.change(userId, channel.serverId, async (tx) =>
      run(tx, await this.forChannel(userId, channelId, tx)),
    );
  }
}

function accessOf(member: StoredMember): Access {
  const { serverId, userId, joinedAt } = member;
  const [memberRole] = member.server.roles;
  if (!memberRole) throw new Error(`Server ${serverId} has no member role`);
  const grant = (role: typeof memberRole) => ({
    id: role.id,
    permissions: role.permissions.map(({ permission }) => permission),
  });
  const { ownerId } = member.server;
  const isOwner = ownerId === userId;
  const subject = {
    userId,
    isOwner,
    memberRole: grant(memberRole),
    roles: member.roles.map(({ role }) => grant(role)),
  };
  return {
    userId,
    serverId,
    ownerId,
    subject,
    permissions: serverPermissions(subject),
    rank: isOwner
      ? Number.MAX_SAFE_INTEGER
      : Math.max(0, ...member.roles.map(({ role }) => role.position)),
    joinedAt,
  };
}

function evaluate({ subject }: Access, all: readonly StoredChannel[]): VisibleChannel[] {
  const overridesOf = new Map(all.map(({ id, permissions }) => [id, permissions]));
  return all.map(({ permissions, ...channel }) => {
    const layers: Override[][] = [permissions];
    if (channel.parentId) layers.unshift(overridesOf.get(channel.parentId) ?? []);
    return { channel, permissions: channelPermissions(subject, layers) };
  });
}

function visible(evaluated: VisibleChannel[]): VisibleChannel[] {
  const parents = new Set(
    evaluated
      .filter(({ permissions }) => permissions.has('VIEW_CHANNEL'))
      .map(({ channel }) => channel.parentId),
  );
  return evaluated.filter(
    ({ channel, permissions }) => permissions.has('VIEW_CHANNEL') || parents.has(channel.id),
  );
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
