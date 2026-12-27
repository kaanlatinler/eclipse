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
import { lockUser } from '../auth/lock-user.js';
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
const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a closed report, with the text in it, is kept. */
const KEPT_MS = 180 * DAY_MS;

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
  targetServer: { select: { id: true, name: true } },
  message: {
    select: {
      ...parts.message.select,
      attachments: { select: { file: true }, orderBy: { position: 'asc' } },
    },
  },
} satisfies Prisma.ReportInclude;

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
    }, DAY_MS).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async forgetOld(): Promise<void> {
    await this.prisma.report.deleteMany({
      where: { resolvedAt: { lt: new Date(Date.now() - KEPT_MS) } },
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
      await lockUser(userId, tx);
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
        const { name, description } = await tx.server.findUniqueOrThrow({
          where: { id: targetId },
        });
        about = { ...from, targetServerId: targetId, snapshot: lines(name, description) };
      } else {
        const { authorId, serverId, text } = await this.messages.forReport(userId, targetId, tx);
        if (authorId === userId) throw invalid('You wrote this yourself');
        if (to === 'SERVER' && !serverId) throw invalid('Nobody moderates a conversation');
        about = {
          ...from,
          messageId: targetId,
          targetUserId: authorId,
          targetServerId: serverId,
          snapshot: text.slice(0, 4000),
        };
      }
      const { targetUserId = null, targetServerId = null, messageId = null } = about;
      const target = { targetType: type, targetUserId, targetServerId, messageId };
      const same = { reporterId: userId, audience: to, status: 'OPEN', ...target } as const;
      if (await tx.report.findFirst({ where: same })) return null;
      return tx.report.create({
        data: about,
        select: { targetServerId: true, message: { select: { channelId: true } } },
      });
    });
    if (!created) return;
    const { targetServerId: serverId, message } = created;
    if (to === 'PLATFORM') await this.tellAdmins();
    else if (serverId && message?.channelId) {
      const channel = { id: message.channelId, serverId };
      this.realtime.toUsers(
        await this.permissions.whoMay(channel, 'MANAGE_MESSAGES'),
        'reports:changed',
        { serverId },
      );
    }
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
    const channel = await this.prisma.$transaction(async (tx) => {
      const report = await tx.report.findFirst({
        where: { ...(await this.moderated(userId, serverId, tx)), id },
        select: {
          messageId: true,
          targetUserId: true,
          audience: true,
          message: { select: { channelId: true } },
        },
      });
      const { messageId, targetUserId, message } = report ?? {};
      if (!report || !messageId || !message?.channelId) throw new NotFoundException();
      await this.close({ audience: 'SERVER', messageId }, userId, answer, tx);
      await this.log.record(
        {
          serverId,
          actorId: userId,
          action: 'REPORT_RESOLVED',
          channelId: message.channelId,
          ...(targetUserId && { targetUserId }),
          reason: answer.note?.slice(0, 500) ?? null,
        },
        tx,
      );
      return { id: message.channelId, serverId };
    });
    this.realtime.toUsers(
      await this.permissions.whoMay(channel, 'MANAGE_MESSAGES'),
      'reports:changed',
      { serverId },
    );
  }

  // For the platform's administrators. The guard of their endpoints has checked that it is one.

  async forPlatform({
    open,
    type,
    userId,
    before,
  }: z.output<typeof adminReportQuerySchema>): Promise<z.output<typeof adminReportPageSchema>> {
    const reports = await this.prisma.report.findMany({
      where: {
        audience: 'PLATFORM',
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
      server: row.targetServer,
      attachments: row.message?.attachments.map(({ file }) => presentFile(file)) ?? [],
    }));
  }

  async resolveForPlatform(
    adminId: string,
    id: string,
    answer: z.output<typeof resolveReportSchema>,
    ip: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const report = await tx.report.findFirst({ where: { id, audience: 'PLATFORM' } });
      if (!report) throw new NotFoundException();
      const { messageId } = report;
      const same = messageId ? { messageId } : { id };
      await this.close({ audience: 'PLATFORM', ...same }, adminId, answer, tx);
      const metadata = { reportId: id, status: answer.status };
      await this.audit.record(
        { event: 'admin.report_resolved', userId: adminId, ip, metadata },
        tx,
      );
    });
    await this.tellAdmins();
  }

  /** Administrators remove only what somebody reported to them. */
  async removeMessage(adminId: string, id: string, ip: string): Promise<void> {
    const report = await this.prisma.report.findFirst({
      where: { id, audience: 'PLATFORM', message: { deletedAt: null } },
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
        },
        tx,
      ),
    );
    await this.tellAdmins();
  }

  /** For a file in a reported message. Each look is recorded, because it may be private. */
  async openFile(
    adminId: string,
    id: string,
    fileId: string,
    ip: string,
  ): Promise<z.output<typeof fileUrlSchema>> {
    const report = await this.prisma.report.findFirst({
      where: { id, audience: 'PLATFORM', message: { attachments: { some: { fileId } } } },
      select: { id: true },
    });
    if (!report) throw new NotFoundException();
    const metadata = { reportId: id, fileId };
    await this.audit.record({ event: 'admin.report_file_opened', userId: adminId, ip, metadata });
    return this.files.signedUrl(fileId);
  }

  private async tellAdmins(): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { platformRole: 'ADMIN', status: 'ACTIVE' },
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

  private async close(
    where: Prisma.ReportWhereInput,
    userId: string,
    { status, note }: z.output<typeof resolveReportSchema>,
    tx: Db,
  ): Promise<void> {
    const { count } = await tx.report.updateMany({
      where: { ...where, status: 'OPEN' },
      data: { status, resolution: note, resolvedById: userId, resolvedAt: new Date() },
    });
    if (count === 0) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        ErrorCode.OUT_OF_DATE,
        'Somebody else has closed this report',
      );
    }
  }
}

type Row = Prisma.ReportGetPayload<{ include: typeof parts }>;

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
