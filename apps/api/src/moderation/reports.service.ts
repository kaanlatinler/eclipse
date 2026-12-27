import {
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  type AdminReport,
  type adminReportPageSchema,
  type adminReportQuerySchema,
  type createReportSchema,
  ErrorCode,
  type fileUrlSchema,
  type resolveReportSchema,
  type ServerReport,
  type serverReportPageSchema,
  type serverReportQuerySchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { FilesService, presentFile } from '../files/files.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { MessagesService } from '../messaging/messages.service.js';
import { forbidden, PermissionService } from '../permissions/permission.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { FriendsService } from '../social/friends.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';
import { ModerationLogService } from './moderation-log.service.js';

const REPORT = { name: 'report', burst: 10, everyMs: 2 * 60_000 };
const RESOLVE = { name: 'report-resolve', burst: 60, everyMs: 1_000 };
const PAGE = 30;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** How long a closed report, with the text in it, is kept. */
const KEPT_MS = 180 * DAY_MS;
/** Of one person. Nobody has that much to report before anything of it is handled. */
const MOST_OPEN = 100;

type Db = Prisma.TransactionClient;

const parts = {
  targetUser: { select: PERSON },
  resolvedBy: { select: PERSON },
  message: {
    select: { id: true, deletedAt: true, channel: { select: { id: true, name: true } } },
  },
} satisfies Prisma.ReportInclude;
const adminParts = {
  ...parts,
  reporter: { select: PERSON },
  targetServer: { select: { id: true, name: true, deletedAt: true } },
  message: {
    select: {
      ...parts.message.select,
      attachments: { select: { file: true }, orderBy: { position: 'asc' } },
    },
  },
} satisfies Prisma.ReportInclude;

/** What decides who handles a report, and which ones belong together. */
const concerned = {
  id: true,
  audience: true,
  targetType: true,
  messageId: true,
  targetUserId: true,
  targetServerId: true,
  targetOwnerId: true,
  targetServer: { select: { ownerId: true } },
  message: { select: { channelId: true } },
} satisfies Prisma.ReportSelect;

/**
 * A report goes either to the moderators of a server, for a message there, or to the platform's
 * administrators. Neither side sees what was sent to the other.
 */
@Injectable()
export class ReportsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ReportsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly messages: MessagesService,
    private readonly friends: FriendsService,
    private readonly files: FilesService,
    private readonly log: ModerationLogService,
    private readonly audit: AuditService,
    private readonly throttle: ThrottleService,
    private readonly realtime: RealtimePublisher,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.forgetOld().catch((error: unknown) => {
        this.logger.error('Cleanup failed', error instanceof Error ? error.stack : String(error));
      });
    }, HOUR_MS).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async forgetOld(): Promise<void> {
    await this.prisma.report.deleteMany({
      where: {
        OR: [
          { resolvedAt: { lt: new Date(Date.now() - KEPT_MS) } },
          // Its channel is gone, and with it the moderators who could see and close it.
          { audience: 'SERVER', messageId: null },
        ],
      },
    });
  }

  /** Only about something the person can see. Reporting it twice changes nothing. */
  async create(
    userId: string,
    { type, targetId, reason, details, to }: z.output<typeof createReportSchema>,
  ): Promise<void> {
    if (to === 'SERVER' && type !== 'MESSAGE') throw invalid('Only messages go to moderators');
    await this.throttle.pace(REPORT, userId);
    // Has limits and rules of its own, and changes nothing.
    const profile = type === 'USER' ? await this.friends.look(userId, targetId) : null;
    const created = await this.prisma.$transaction(async (tx) => {
      // One after another, so that the same report twice at once stays one.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 7))`;
      let about: Prisma.ReportUncheckedCreateInput;
      const from = { reporterId: userId, audience: to, targetType: type, reason, details };
      if (profile) {
        if (targetId === userId) throw invalid('This is you');
        const { username, name, customStatus, bio } = profile;
        about = {
          ...from,
          targetUserId: targetId,
          snapshot: lines(`${name} (@${username})`, customStatus, bio),
        };
      } else if (type === 'SERVER') {
        const { subject } = await this.permissions.forServer(userId, targetId, tx);
        if (subject.isOwner) throw invalid('This is your own server');
        const { name, description, ownerId } = await tx.server.findUniqueOrThrow({
          where: { id: targetId },
        });
        about = {
          ...from,
          targetServerId: targetId,
          targetOwnerId: ownerId,
          snapshot: lines(name, description),
        };
      } else {
        const { authorId, serverId, channelId, text } = await this.messages.forReport(
          userId,
          targetId,
          tx,
        );
        if (authorId === userId) throw invalid('You wrote this yourself');
        if (to === 'SERVER') {
          if (!serverId || !channelId) throw invalid('Nobody moderates a conversation');
          const moderators = await this.moderatorsFor({ id: channelId, serverId }, authorId, tx);
          if (moderators.length === 0) {
            throw invalid(
              'Nobody else moderates this channel. Report it to the people who run Eclipse.',
            );
          }
        }
        const server = serverId
          ? await tx.server.findUniqueOrThrow({
              where: { id: serverId },
              select: { ownerId: true },
            })
          : null;
        about = {
          ...from,
          messageId: targetId,
          targetUserId: authorId,
          targetServerId: serverId,
          targetOwnerId: server?.ownerId ?? null,
          snapshot: cut(text, 4000),
        };
      }
      const { targetUserId = null, targetServerId = null, messageId = null } = about;
      const target = { targetType: type, targetUserId, targetServerId, messageId };
      const same = { reporterId: userId, audience: to, status: 'OPEN', ...target } as const;
      if (await tx.report.findFirst({ where: same })) return null;
      const open = await tx.report.count({ where: { reporterId: userId, status: 'OPEN' } });
      if (open >= MOST_OPEN)
        throw invalid('Most of what you reported is still waiting. Try later.');
      return tx.report.create({ data: about, select: concerned });
    });
    if (!created) return;
    if (to === 'PLATFORM') await this.tellAdmins(created);
    else await this.tellModerators(created);
  }

  async inServer(
    userId: string,
    serverId: string,
    { open, before }: z.output<typeof serverReportQuerySchema>,
  ): Promise<z.output<typeof serverReportPageSchema>> {
    const reports = await this.prisma.report.findMany({
      where: {
        ...(await this.moderated(userId, serverId, this.prisma)),
        ...page(open, before),
      },
      include: parts,
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });
    return paged(reports, present);
  }

  /** Closes every report about the same message, because they are answered together. */
  async resolveInServer(
    userId: string,
    serverId: string,
    id: string,
    answer: z.output<typeof resolveReportSchema>,
  ): Promise<void> {
    await this.throttle.pace(RESOLVE, userId);
    const closed = await this.prisma.$transaction(async (tx) => {
      const report = await tx.report.findFirst({
        where: { ...(await this.moderated(userId, serverId, tx)), id },
        select: concerned,
      });
      const { targetUserId, message } = report ?? {};
      if (!report || !message?.channelId) throw new NotFoundException();
      await this.close(report, userId, answer, tx);
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'REPORT_RESOLVED',
          channelId: message.channelId,
          ...(targetUserId && { targetUserId }),
          reason: answer.note && cut(answer.note, 500),
        },
        tx,
      );
      return report;
    });
    await this.tellModerators(closed);
  }

  // For the platform's administrators. The guard of their endpoints has checked that it is one.

  async forPlatform(
    adminId: string,
    { open, type, userId, before }: z.output<typeof adminReportQuerySchema>,
  ): Promise<z.output<typeof adminReportPageSchema>> {
    const reports = await this.prisma.report.findMany({
      where: {
        ...forAdmin(adminId),
        ...page(open, before),
        ...(type && { targetType: type }),
        ...(userId && { targetUserId: userId }),
      },
      include: adminParts,
      orderBy: { id: 'desc' },
      take: PAGE + 1,
    });
    return paged(reports, (row): AdminReport => ({
      ...present(row),
      type: row.targetType,
      reporter: presentPerson(row.reporter),
      server:
        row.targetServer && !row.targetServer.deletedAt
          ? { id: row.targetServer.id, name: row.targetServer.name }
          : null,
      attachments: row.message?.attachments.map(({ file }) => presentFile(file)) ?? [],
    }));
  }

  async resolveForPlatform(
    adminId: string,
    id: string,
    answer: z.output<typeof resolveReportSchema>,
    ip: string,
  ): Promise<void> {
    const closed = await this.prisma.$transaction(async (tx) => {
      const report = await tx.report.findFirst({
        where: { ...forAdmin(adminId), id },
        select: concerned,
      });
      if (!report) throw new NotFoundException();
      await this.close(report, adminId, answer, tx);
      const metadata = { reportId: id, status: answer.status };
      await this.audit.record(
        {
          event: 'admin.report_resolved',
          userId: adminId,
          ip,
          metadata,
          hiddenFrom: concernedBy(report),
        },
        tx,
      );
      return report;
    });
    await this.tellAdmins(closed);
  }

  /** Administrators remove only what somebody reported to them. */
  async removeMessage(adminId: string, id: string, ip: string): Promise<void> {
    const report = await this.prisma.report.findFirst({
      where: { ...forAdmin(adminId), id, message: { deletedAt: null } },
      select: concerned,
    });
    if (!report?.messageId) throw new NotFoundException();
    const { messageId } = report;
    await this.messages.removeAsPlatform(messageId, (tx) =>
      this.audit.record(
        {
          event: 'admin.message_removed',
          userId: adminId,
          ip,
          metadata: { reportId: id, messageId },
          hiddenFrom: concernedBy(report),
        },
        tx,
      ),
    );
    await this.tellAdmins(report);
  }

  /** For a file in a reported message. Each look is recorded, because it may be private. */
  async openFile(
    adminId: string,
    id: string,
    fileId: string,
    ip: string,
  ): Promise<z.output<typeof fileUrlSchema>> {
    const report = await this.prisma.report.findFirst({
      where: { ...forAdmin(adminId), id, message: { attachments: { some: { fileId } } } },
      select: concerned,
    });
    if (!report) throw new NotFoundException();
    await this.audit.record({
      event: 'admin.report_file_opened',
      userId: adminId,
      ip,
      metadata: { reportId: id, fileId },
      hiddenFrom: concernedBy(report),
    });
    return this.files.signedUrl(fileId);
  }

  /** Whoever could handle a report about this person. That person hears nothing of it. */
  private async moderatorsFor(
    channel: { id: string; serverId: string },
    aboutId: string | null,
    db: Db,
  ): Promise<string[]> {
    const all = await this.permissions.whoMay(channel, 'MANAGE_MESSAGES', db);
    return all.filter((id) => id !== aboutId);
  }

  private async tellModerators({
    targetServerId,
    targetUserId,
    message,
  }: Concerned): Promise<void> {
    if (!targetServerId || !message?.channelId) return;
    const channel = { id: message.channelId, serverId: targetServerId };
    this.realtime.toUsers(
      await this.moderatorsFor(channel, targetUserId, this.prisma),
      'reports:changed',
      { serverId: targetServerId },
    );
  }

  private async tellAdmins(report: Concerned): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { platformRole: 'ADMIN', status: 'ACTIVE', id: { notIn: concernedBy(report) } },
      select: { id: true },
    });
    this.realtime.toUsers(
      admins.map(({ id }) => id),
      'reports:changed',
      { serverId: null },
    );
  }

  /**
   * Reports that somebody may handle: about messages in channels where they may delete what others
   * wrote. Reports about themselves are left out.
   */
  private async moderated(
    userId: string,
    serverId: string,
    db: Db,
  ): Promise<Prisma.ReportWhereInput> {
    const access = await this.permissions.forServer(userId, serverId, db);
    const channelIds = (await this.permissions.visibleChannels(access, db)).flatMap(
      ({ channel, permissions }) => (permissions.has('MANAGE_MESSAGES') ? [channel.id] : []),
    );
    if (channelIds.length === 0) throw forbidden('You don’t have permission to do this');
    return {
      audience: 'SERVER',
      targetServerId: serverId,
      message: { channelId: { in: channelIds }, authorId: { not: userId } },
    };
  }

  /** With all open reports about the same thing to the same readers. */
  private async close(
    { id, audience, targetType, messageId, targetUserId, targetServerId }: Concerned,
    userId: string,
    { status, note }: z.output<typeof resolveReportSchema>,
    tx: Db,
  ): Promise<void> {
    const data = { status, resolution: note, resolvedById: userId, resolvedAt: new Date() };
    // This one first: if it is closed already, newer ones have not been read by anybody.
    const { count } = await tx.report.updateMany({ where: { id, status: 'OPEN' }, data });
    if (count === 0) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ErrorCode.OUT_OF_DATE,
        'Somebody else has closed this report',
      );
    }
    const same = { MESSAGE: { messageId }, USER: { targetUserId }, SERVER: { targetServerId } }[
      targetType
    ];
    // What was reported may be gone. Then nothing tells which reports are about the same.
    if (Object.values(same).includes(null)) return;
    await tx.report.updateMany({ where: { audience, targetType, ...same, status: 'OPEN' }, data });
  }
}

type Row = Prisma.ReportGetPayload<{ include: typeof parts }>;
type Concerned = Prisma.ReportGetPayload<{ select: typeof concerned }>;

/** Whom a report is about, in the platform's eyes. They hear nothing of it. */
function concernedBy({ targetUserId, targetOwnerId, targetServer }: Concerned): string[] {
  const ids = [targetUserId, targetOwnerId, targetServer?.ownerId].filter((id) => id != null);
  return [...new Set(ids)];
}

/**
 * Nobody decides about themselves, or learns who reported them. That includes their servers, also
 * those they have given away or deleted since.
 */
function forAdmin(adminId: string): Prisma.ReportWhereInput {
  return {
    audience: 'PLATFORM',
    AND: [
      { OR: [{ targetUserId: null }, { targetUserId: { not: adminId } }] },
      { OR: [{ targetOwnerId: null }, { targetOwnerId: { not: adminId } }] },
      { OR: [{ targetServerId: null }, { targetServer: { ownerId: { not: adminId } } }] },
    ],
  };
}

/** Not in the middle of a character. */
const cut = (text: string, length: number): string =>
  text.slice(0, length).replace(/[\ud800-\udbff]$/, '');

function present(row: Row): ServerReport {
  const { id, reason, details, snapshot, status, message, targetUser, resolvedBy } = row;
  return {
    id,
    reason,
    details,
    snapshot,
    status,
    person: targetUser && presentPerson(targetUser),
    messageId: message && !message.deletedAt ? message.id : null,
    channel: message?.channel ?? null,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedBy: resolvedBy && presentPerson(resolvedBy).name,
    resolution: row.resolution,
  };
}

function page(open: boolean, before: string | undefined): Prisma.ReportWhereInput {
  return { status: open ? 'OPEN' : { not: 'OPEN' }, ...(before && { id: { lt: before } }) };
}

/** Expects one row more than fits, which tells whether there is another page. */
export function paged<Row extends { id: string }, Item>(
  rows: Row[],
  show: (row: Row) => Item,
  size = PAGE,
): { items: Item[]; nextCursor: string | null } {
  const shown = rows.slice(0, size);
  return {
    items: shown.map(show),
    nextCursor: rows.length > size ? (shown.at(-1)?.id ?? null) : null,
  };
}

function lines(...parts: (string | null)[]): string {
  return parts.filter(Boolean).join('\n');
}

function invalid(message: string): ApiError {
  return new ApiError(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, message);
}
