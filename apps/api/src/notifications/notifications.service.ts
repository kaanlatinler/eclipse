import {
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  type changeNotificationSettingSchema,
  levelFor,
  type Notification,
  type notificationPageSchema,
  type NotificationSetting,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import type {
  Invitation,
  NotificationSetting as StoredSetting,
  NotificationType,
  Prisma,
} from '../generated/prisma/client.js';
import { PermissionService } from '../permissions/permission.service.js';
import { PlacesService } from '../places/places.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { SocialPolicy } from '../social/social-policy.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';

const CHANGE = { name: 'notification-setting', burst: 20, everyMs: 2_000 };
const PAGE = 30;
const MAX_COUNTED = 100;
const EXCERPT_LENGTH = 200;
const KEPT_MS = 90 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const COLUMN = {
  SERVER: 'serverId',
  CHANNEL: 'channelId',
  CONVERSATION: 'conversationId',
} as const;

type Db = Prisma.TransactionClient;
export interface NewNotification {
  type: NotificationType & Notification['type'];
  userId: string;
  /** Who it is from. Only what moderators do comes from nobody. */
  actorId?: string;
  serverId?: string;
  channelId?: string;
  messageId?: string;
  invitationId?: string;
  conversationId?: string;
  callId?: string;
  moderationId?: string;
}

const parts = {
  actor: { select: PERSON },
  server: { select: { id: true, name: true } },
  channel: { select: { id: true, name: true } },
  message: { select: { id: true, content: true } },
  invitation: true,
  moderation: { select: { action: true } },
} satisfies Prisma.NotificationInclude;
type Row = Prisma.NotificationGetPayload<{ include: typeof parts }>;

/**
 * What somebody should know about even if they were not looking. A notification only points to
 * things, and each time it is read it is checked whether the person can still see them. New
 * messages in conversations need none: they are counted as unread.
 */
@Injectable()
export class NotificationsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly places: PlacesService,
    private readonly policy: SocialPolicy,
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
    await this.prisma.notification.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - KEPT_MS) } },
    });
  }

  /** Part of the change that it is about. Pass the result to `announce` after the commit. */
  async create(entries: NewNotification[], tx: Db): Promise<{ id: string; userId: string }[]> {
    if (entries.length === 0) return [];
    const wanted = await this.wanted(entries, tx);
    return tx.notification.createManyAndReturn({
      data: wanted,
      select: { id: true, userId: true },
    });
  }

  async announce(created: { id: string; userId: string }[]): Promise<void> {
    if (created.length === 0) return;
    // Whoever made them has just checked that these people can see what they are about.
    const rows = await this.prisma.notification.findMany({
      where: { id: { in: created.map(({ id }) => id) } },
      include: parts,
    });
    for (const row of rows) {
      const notification = present(row);
      if (notification) this.realtime.toUsers([row.userId], 'notification:created', notification);
    }
  }

  /** Takes back what is no longer true, such as a withdrawn friend request. */
  async withdraw(where: Prisma.NotificationWhereInput, tx: Db): Promise<void> {
    await tx.notification.deleteMany({ where });
  }

  async list(
    userId: string,
    before: string | undefined,
  ): Promise<z.output<typeof notificationPageSchema>> {
    const visible = await this.visible(userId);
    const items = await this.read(userId, before ? { id: { lt: before } } : {}, PAGE + 1, visible);
    const unread = await this.prisma.notification.findMany({
      where: { AND: [{ userId, readAt: null }, visible] },
      select: { id: true },
      take: MAX_COUNTED,
    });
    const more = items.length > PAGE;
    return {
      items: items.slice(0, PAGE),
      nextCursor: more ? (items[PAGE - 1]?.id ?? null) : null,
      unread: unread.length,
    };
  }

  async markRead(userId: string, upTo: string): Promise<void> {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, id: { lte: upTo } },
      data: { readAt: new Date() },
    });
    if (count > 0) this.realtime.toUsers([userId], 'notifications:changed', {});
  }

  async settings(userId: string): Promise<NotificationSetting[]> {
    const rows = await this.prisma.notificationSetting.findMany({ where: { userId } });
    return rows.map(presentSetting);
  }

  /** Only for something the person can see, so that a setting tells nothing. */
  async changeSetting(
    userId: string,
    { kind, targetId, level }: z.output<typeof changeNotificationSettingSchema>,
  ): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    if (kind === 'SERVER') await this.permissions.forServer(userId, targetId);
    else {
      const { serverId } = await this.places.find(userId, targetId);
      if ((kind === 'CHANNEL') !== (serverId !== null)) throw new NotFoundException();
    }
    const target = { userId, [COLUMN[kind]]: targetId };
    await this.prisma.$transaction(async (tx) => {
      await tx.notificationSetting.deleteMany({ where: target });
      if (level) {
        // Two devices at the same moment: the first one's choice is as good as the second's.
        await tx.notificationSetting.createMany({
          data: [{ ...target, level }],
          skipDuplicates: true,
        });
      }
    });
    this.realtime.toUsers([userId], 'settings:changed', {});
  }

  /** Leaves out people who want to hear nothing from there. All entries are about one place. */
  private async wanted(entries: NewNotification[], tx: Db): Promise<NewNotification[]> {
    const { serverId = null, channelId, conversationId } = entries[0] ?? {};
    const placeId = channelId ?? conversationId;
    if (!placeId) return entries;
    const rows = await tx.notificationSetting.findMany({
      where: {
        userId: { in: entries.map(({ userId }) => userId) },
        OR: [
          ...(serverId ? [{ serverId }] : []),
          { channelId: placeId },
          { conversationId: placeId },
        ],
      },
    });
    const settings = Map.groupBy(rows, ({ userId }) => userId);
    return entries.filter(({ userId }) => {
      const own = (settings.get(userId) ?? []).map(presentSetting);
      return levelFor(own, { serverId, placeId }) !== 'NONE';
    });
  }

  /** Matches what the person can see now. */
  private async visible(userId: string): Promise<Prisma.NotificationWhereInput> {
    const about = await this.prisma.notification.groupBy({
      by: 'channelId',
      where: { userId, channelId: { not: null } },
    });
    const channelIds = await this.permissions.visibleAmong(
      userId,
      about.flatMap(({ channelId }) => channelId ?? []),
    );
    return {
      AND: [
        { OR: [{ channelId: null }, { channelId: { in: channelIds } }] },
        {
          OR: [
            { conversationId: null },
            { conversation: { members: { some: { userId, leftAt: null } } } },
          ],
        },
      ],
      // One may have been made in the same moment as the block.
      OR: [{ actorId: null }, { actorId: { notIn: await this.policy.blockedBy(userId) } }],
    };
  }

  private async read(
    userId: string,
    where: Prisma.NotificationWhereInput,
    take: number,
    visible: Prisma.NotificationWhereInput,
  ): Promise<Notification[]> {
    const rows = await this.prisma.notification.findMany({
      where: { AND: [{ userId }, where, visible] },
      include: parts,
      orderBy: { id: 'desc' },
      take,
    });
    return rows.flatMap((row) => present(row) ?? []);
  }
}

function present({
  actor,
  server,
  channel,
  message,
  invitation,
  moderation,
  ...row
}: Row): Notification | null {
  if (!actor && !moderation) return null;
  return {
    id: row.id,
    type: row.type as Notification['type'],
    actor: actor && presentPerson(actor),
    server,
    channel,
    message: message && {
      id: message.id,
      excerpt: message.content.slice(0, EXCERPT_LENGTH).replace(/[\ud800-\udbff]$/, ''),
    },
    invitationCode: invitation && isUsable(invitation) ? invitation.code : null,
    conversationId: row.conversationId,
    moderation: moderation && (moderation.action as Notification['moderation']),
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
  };
}

function presentSetting(row: StoredSetting): NotificationSetting {
  const [kind, targetId] = row.serverId
    ? (['SERVER', row.serverId] as const)
    : row.channelId
      ? (['CHANNEL', row.channelId] as const)
      : (['CONVERSATION', row.conversationId ?? ''] as const);
  return { kind, targetId, level: row.level };
}

function isUsable({ revokedAt, expiresAt, maxUses, useCount }: Invitation): boolean {
  return (
    !revokedAt &&
    (!expiresAt || expiresAt.getTime() > Date.now()) &&
    (maxUses === null || useCount < maxUses)
  );
}
