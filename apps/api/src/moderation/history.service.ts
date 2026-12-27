import { Injectable } from '@nestjs/common';
import type {
  auditLogQuerySchema,
  auditLogSchema,
  ModerationAction,
  ModerationEntry,
  moderationLogQuerySchema,
  moderationLogSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { forbidden, PermissionService } from '../permissions/permission.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';
import { paged } from './reports.service.js';

const PAGE = 50;

const parts = {
  actor: { select: PERSON },
  targetUser: { select: PERSON },
  channel: { select: { id: true, name: true } },
} satisfies Prisma.ModerationLogInclude;
/** These always happen in a channel. Without one, it was deleted. */
const IN_CHANNELS = [
  'CHANNEL_CREATED',
  'CHANNEL_UPDATED',
  'CHANNEL_DELETED',
  'CHANNEL_PERMISSIONS_CHANGED',
  'MESSAGE_REMOVED',
  'REPORT_RESOLVED',
  'MEMBER_DISCONNECTED',
] satisfies ModerationAction[];
type Row = Prisma.ModerationLogGetPayload<{ include: typeof parts }>;

/** Reads what moderators, administrators and accounts did. Nothing here can be changed. */
@Injectable()
export class HistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
  ) {}

  /** Whoever cannot see a channel does not learn of it here either. */
  async ofServer(
    userId: string,
    serverId: string,
    { userId: about, before }: z.output<typeof moderationLogQuerySchema>,
  ): Promise<z.output<typeof moderationLogSchema>> {
    const access = await this.permissions.forServer(userId, serverId);
    if (!access.permissions.has('BAN_MEMBERS') && !access.permissions.has('MANAGE_SERVER')) {
      throw forbidden('You don’t have permission to do this');
    }
    // Not even the owner reads here that somebody reported them.
    const conditions: Prisma.ModerationLogWhereInput[] = [
      {
        OR: [
          { action: { not: 'REPORT_RESOLVED' } },
          { targetUserId: null },
          { targetUserId: { not: userId } },
        ],
      },
    ];
    if (about) conditions.push({ OR: [{ actorId: about }, { targetUserId: about }] });
    if (!access.permissions.has('ADMINISTRATOR')) {
      const visible = await this.permissions.visibleChannels(access);
      conditions.push({
        OR: [
          { channelId: { in: visible.map(({ channel }) => channel.id) } },
          // Nothing tells any more whether a deleted channel was a private one.
          { channelId: null, action: { notIn: IN_CHANNELS } },
        ],
      });
    }
    const rows = await this.prisma.moderationLog.findMany({
      where: { serverId, ...(before && { id: { lt: before } }), AND: conditions },
      include: parts,
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });
    return paged(rows, present, PAGE);
  }

  /** What administrators decided about somebody. */
  async ofAccount(userId: string): Promise<ModerationEntry[]> {
    const rows = await this.prisma.moderationLog.findMany({
      where: {
        targetUserId: userId,
        action: { in: ['USER_SUSPENDED', 'USER_REINSTATED', 'SERVER_REMOVED'] },
      },
      include: parts,
      orderBy: { id: 'desc' },
      take: PAGE,
    });
    return rows.map(present);
  }

  /** Without what became of reports about the reader. */
  async ofAccounts(
    readerId: string,
    { userId, admin, before }: z.output<typeof auditLogQuerySchema>,
  ): Promise<z.output<typeof auditLogSchema>> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        NOT: { hiddenFrom: { has: readerId } },
        ...(userId && { userId }),
        ...(admin && { event: { startsWith: 'admin.' } }),
        ...(before && { id: { lt: before } }),
      },
      include: { user: { select: PERSON } },
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });
    return paged(
      rows,
      ({ id, event, user, ipAddress, metadata, createdAt }) => ({
        id,
        event,
        person: user && presentPerson(user),
        ipAddress,
        details: plain(metadata),
        createdAt: createdAt.toISOString(),
      }),
      PAGE,
    );
  }
}

function present(row: Row): ModerationEntry {
  const { id, action, actor, targetUser, channel, reason, createdAt } = row;
  const { name, nickname, before, after } = objectOf(row.details);
  return {
    id,
    action,
    actor: actor && presentPerson(actor),
    target: targetUser && presentPerson(targetUser),
    channel,
    reason,
    name: textOf(name) ?? textOf(nickname),
    before: textsOf(before),
    after: textsOf(after),
    createdAt: createdAt.toISOString(),
  };
}

function objectOf(value: Prisma.JsonValue): Prisma.JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

function textOf(value: Prisma.JsonValue | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

function textsOf(value: Prisma.JsonValue | undefined): string[] | null {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return null;
  return value.filter((entry) => typeof entry === 'string');
}

function plain(value: Prisma.JsonValue): Record<string, string | number | boolean | null> {
  return Object.fromEntries(
    Object.entries(objectOf(value)).filter(
      (entry): entry is [string, string | number | boolean | null] => typeof entry[1] !== 'object',
    ),
  );
}
