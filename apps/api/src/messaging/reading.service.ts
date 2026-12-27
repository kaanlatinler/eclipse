import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  canWrite,
  type ChannelUnread,
  ErrorCode,
  type searchQuerySchema,
  type searchResultSchema,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { forbidden, PermissionService } from '../permissions/permission.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { MessageReader } from './message-reader.js';

const TYPING = { name: 'typing', burst: 5, everyMs: 2_000 };
const SEARCH = { name: 'search', burst: 10, everyMs: 1_000 };
/** A search that takes longer ends, and with it its load on the database. */
const SEARCH_MS = 3_000;
const SEARCH_PAGE = 25;
const MAX_COUNTED_MENTIONS = 100;

/** What somebody has read, who is writing, and finding messages again. */
@Injectable()
export class ReadingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly reader: MessageReader,
    private readonly throttle: ThrottleService,
    private readonly realtime: RealtimePublisher,
  ) {}

  /** The channels with something new. What was written before somebody joined is not new. */
  async unread(userId: string): Promise<ChannelUnread[]> {
    const servers = await this.permissions.forEveryServer(userId);
    const places = servers.flatMap(({ access, channels }) =>
      channels
        .filter(({ channel }) => channel.type === 'TEXT' || channel.type === 'ANNOUNCEMENT')
        .map(({ channel }) => ({
          channelId: channel.id,
          serverId: access.serverId,
          joined: firstIdAt(access.joinedAt),
        })),
    );
    if (places.length === 0) return [];
    const rows = await this.prisma.$queryRaw<
      { channelId: string; mentions: number; readUpTo: string }[]
    >`
      SELECT place."channelId", mentioned."count" AS "mentions", seen."id" AS "readUpTo"
      FROM unnest(
        ${places.map(({ channelId }) => channelId)}::uuid[],
        ${places.map(({ joined }) => joined)}::uuid[]
      ) AS place("channelId", "joined")
      LEFT JOIN "channel_read_states" AS state
        ON state."channelId" = place."channelId" AND state."userId" = ${userId}::uuid
      CROSS JOIN LATERAL (
        SELECT GREATEST(place."joined", state."lastReadMessageId") AS "id"
      ) AS seen
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS "count" FROM (
          SELECT m."id" FROM "message_mentions" AS mention
          JOIN "messages" AS m ON m."id" = mention."messageId"
          WHERE mention."userId" = ${userId}::uuid AND mention."messageId" > seen."id"
            AND m."channelId" = place."channelId" AND m."authorId" <> ${userId}::uuid
          UNION
          SELECT m."id" FROM "messages" AS m
          WHERE m."channelId" = place."channelId" AND m."id" > seen."id"
            AND m."mentionsEveryone" AND m."authorId" <> ${userId}::uuid
          LIMIT ${MAX_COUNTED_MENTIONS}
        ) AS found
      ) AS mentioned
      WHERE EXISTS (
        SELECT 1 FROM "messages" AS m
        WHERE m."channelId" = place."channelId" AND m."id" > seen."id"
          AND m."deletedAt" IS NULL AND m."authorId" <> ${userId}::uuid
      )`;
    const serverOf = new Map(places.map(({ channelId, serverId }) => [channelId, serverId]));
    return rows.flatMap(({ channelId, mentions, readUpTo }) => {
      const serverId = serverOf.get(channelId);
      return serverId ? [{ serverId, channelId, unread: true, mentions, readUpTo }] : [];
    });
  }

  /** Only ever moves forward, however requests arrive. */
  async markRead(userId: string, channelId: string, messageId: string): Promise<void> {
    await this.permissions.forChannel(userId, channelId);
    if (!(await this.prisma.message.findFirst({ where: { id: messageId, channelId } }))) {
      throw new NotFoundException();
    }
    const moved = await this.prisma.$executeRaw`
      INSERT INTO "channel_read_states" ("userId", "channelId", "lastReadMessageId", "updatedAt")
      VALUES (${userId}::uuid, ${channelId}::uuid, ${messageId}::uuid, now())
      ON CONFLICT ("userId", "channelId") DO UPDATE
      SET "lastReadMessageId" = excluded."lastReadMessageId", "updatedAt" = now()
      WHERE "channel_read_states"."lastReadMessageId" < excluded."lastReadMessageId"`;
    if (moved > 0) this.realtime.toUser(userId, 'read:updated', { channelId, messageId });
  }

  async typing(userId: string, channelId: string): Promise<void> {
    const { channel, access, permissions } = await this.permissions.forChannel(userId, channelId);
    if (!canWrite(channel.type, permissions)) throw forbidden('You can’t write in this channel');
    await this.throttle.pace(TYPING, userId);
    const { nickname, user } = await this.prisma.serverMember.findUniqueOrThrow({
      where: { serverId_userId: { serverId: access.serverId, userId } },
      select: {
        nickname: true,
        user: { select: { username: true, profile: { select: { displayName: true } } } },
      },
    });
    const name = nickname ?? user.profile?.displayName ?? user.username;
    this.realtime.toChannel(channelId, 'typing:started', { channelId, userId, name });
  }

  async search(
    userId: string,
    serverId: string,
    { q, channelId, before }: z.output<typeof searchQuerySchema>,
  ): Promise<z.output<typeof searchResultSchema>> {
    const access = await this.permissions.forServer(userId, serverId);
    await this.throttle.pace(SEARCH, userId);
    const visible = (await this.permissions.visibleChannels(access)).map(
      ({ channel }) => channel.id,
    );
    if (channelId && !visible.includes(channelId)) throw new NotFoundException();
    const channelIds = channelId ? [channelId] : visible;
    const found = await this.prisma
      .$transaction(async (tx) => {
        const [query] = await tx.$queryRaw<{ searched: string }[]>`
        SELECT querytree(websearch_to_tsquery('simple', ${q})) AS "searched"`;
        // Nothing but excluded words would match, and read, almost every message.
        if (!query?.searched || query.searched === 'T') return [];
        await tx.$executeRaw`SELECT set_config('statement_timeout', ${String(SEARCH_MS)}, true)`;
        return tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "messages"
        WHERE to_tsvector('simple', "content") @@ websearch_to_tsquery('simple', ${q})
          AND "channelId" = ANY(${channelIds}::uuid[]) AND "deletedAt" IS NULL
          AND (${before ?? null}::uuid IS NULL OR "id" < ${before ?? null}::uuid)
        ORDER BY "id" DESC LIMIT ${SEARCH_PAGE + 1}`;
      })
      .catch((error: unknown) => {
        if (!isTimeout(error)) throw error;
        throw new ApiError(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.LIMIT_REACHED,
          'That search took too long. Try rarer words.',
        );
      });
    const ids = found.slice(0, SEARCH_PAGE).map(({ id }) => id);
    const items = await this.reader.read(
      { id: { in: ids }, channelId: { in: channelIds } },
      { viewerId: userId, serverId, order: 'desc' },
    );
    return { items, nextCursor: found.length > SEARCH_PAGE ? (ids.at(-1) ?? null) : null };
  }
}

/** The smallest UUIDv7 of a moment. */
function firstIdAt(time: Date): string {
  const hex = time.getTime().toString(16).padStart(12, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8)}-7000-8000-000000000000`;
}

/** Postgres ended the query because of `statement_timeout`. */
function isTimeout(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2010' &&
    JSON.stringify(error.meta).includes('57014')
  );
}
