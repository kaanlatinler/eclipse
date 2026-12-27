import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  ErrorCode,
  type searchQuerySchema,
  type searchResultSchema,
  type UnreadPlace,
} from '@eclipse/shared';
import type { z } from 'zod';
import { PrismaService } from '../database/prisma.service.js';
import { withTimeLimit } from '../database/time-limit.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { forbidden, PermissionService } from '../permissions/permission.service.js';
import { inPlace, PlacesService } from '../places/places.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { SocialPolicy } from '../social/social-policy.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';
import { MessageReader } from './message-reader.js';
import { MessagesService } from './messages.service.js';

const UNREAD = { name: 'unread', burst: 40, everyMs: 500 };
const TYPING = { name: 'typing', burst: 5, everyMs: 2_000 };
const SEARCH = { name: 'search', burst: 10, everyMs: 1_000 };
/** A search that takes longer ends, and with it its load on the database. */
const SEARCH_MS = 3_000;
const SEARCH_PAGE = 25;
const MAX_COUNTED = 100;
const MAX_LOOKED_AT = 1_000;

/** What somebody has read, who is writing, and finding messages again. */
@Injectable()
export class ReadingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly places: PlacesService,
    private readonly policy: SocialPolicy,
    private readonly messages: MessagesService,
    private readonly reader: MessageReader,
    private readonly throttle: ThrottleService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async unread(userId: string): Promise<UnreadPlace[]> {
    await this.throttle.pace(UNREAD, userId);
    // Whom somebody blocked cannot call for them.
    const blocked = await this.policy.blockedBy(userId);
    return [
      ...(await this.unreadChannels(userId, blocked)),
      ...(await this.unreadConversations(userId, blocked)),
    ];
  }

  /** Everything counts, because it is all meant for them. */
  private async unreadConversations(userId: string, blocked: string[]): Promise<UnreadPlace[]> {
    const rows = await this.prisma.$queryRaw<
      { placeId: string; mentions: number; readUpTo: string }[]
    >`
      SELECT member."conversationId" AS "placeId", fresh."count" AS "mentions",
        seen."id" AS "readUpTo"
      FROM "direct_conversation_members" AS member
      CROSS JOIN LATERAL (
        SELECT COALESCE(
          member."lastReadMessageId", '00000000-0000-0000-0000-000000000000'::uuid
        ) AS "id"
      ) AS seen
      CROSS JOIN LATERAL (
        SELECT count(*)::int AS "count" FROM (
          SELECT 1 FROM (
            -- Only so far back, however many of them turn out not to count.
            SELECT d."messageId" FROM "direct_messages" AS d
            WHERE d."conversationId" = member."conversationId" AND d."messageId" > seen."id"
            ORDER BY d."messageId" DESC LIMIT ${MAX_LOOKED_AT}
          ) AS recent
          JOIN "messages" AS m ON m."id" = recent."messageId"
          WHERE m."deletedAt" IS NULL AND m."authorId" <> ${userId}::uuid
            AND NOT m."authorId" = ANY(${blocked}::uuid[])
            AND m."createdAt" >= member."joinedAt"
          LIMIT ${MAX_COUNTED}
        ) AS found
      ) AS fresh
      WHERE member."userId" = ${userId}::uuid AND member."leftAt" IS NULL AND fresh."count" > 0`;
    return rows.map((row) => ({ serverId: null, ...row }));
  }

  /** The channels with something new. What was written before somebody joined is not new. */
  private async unreadChannels(userId: string, blocked: string[]): Promise<UnreadPlace[]> {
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
    const silent = [userId, ...blocked];
    const rows = await this.prisma.$queryRaw<
      { channelId: string; mentions: number; readUpTo: string }[]
    >`
      WITH place AS MATERIALIZED (
        SELECT one."channelId", GREATEST(one."joined", state."lastReadMessageId") AS "seen"
        FROM unnest(
          ${places.map(({ channelId }) => channelId)}::uuid[],
          ${places.map(({ joined }) => joined)}::uuid[]
        ) AS one("channelId", "joined")
        LEFT JOIN "channel_read_states" AS state
          ON state."channelId" = one."channelId" AND state."userId" = ${userId}::uuid
      ), mentioned AS (
        SELECT "channelId", LEAST(count(*), ${MAX_COUNTED})::int AS "count" FROM (
          -- Once for all channels. Somebody can be in thousands of them.
          SELECT m."channelId", m."id" FROM (
            SELECT "messageId" FROM "message_mentions" WHERE "userId" = ${userId}::uuid
            ORDER BY "messageId" DESC LIMIT ${MAX_LOOKED_AT}
          ) AS recent
          JOIN "messages" AS m ON m."id" = recent."messageId"
          JOIN place ON place."channelId" = m."channelId" AND m."id" > place."seen"
          WHERE m."authorId" <> ALL(${silent}::uuid[])
          UNION
          SELECT place."channelId", called."id" FROM place CROSS JOIN LATERAL (
            SELECT m."id" FROM "messages" AS m
            WHERE m."channelId" = place."channelId" AND m."id" > place."seen"
              AND m."mentionsEveryone" AND m."authorId" <> ALL(${silent}::uuid[])
            LIMIT ${MAX_COUNTED}
          ) AS called
        ) AS found
        GROUP BY "channelId"
      )
      SELECT place."channelId", COALESCE(mentioned."count", 0) AS "mentions",
        place."seen" AS "readUpTo"
      FROM place LEFT JOIN mentioned ON mentioned."channelId" = place."channelId"
      WHERE EXISTS (
        SELECT 1 FROM "messages" AS m
        WHERE m."channelId" = place."channelId" AND m."id" > place."seen"
          AND m."deletedAt" IS NULL AND m."authorId" <> ALL(${silent}::uuid[])
      )`;
    const serverOf = new Map(places.map(({ channelId, serverId }) => [channelId, serverId]));
    return rows.flatMap(({ channelId, mentions, readUpTo }) => {
      const serverId = serverOf.get(channelId);
      return serverId ? [{ serverId, placeId: channelId, mentions, readUpTo }] : [];
    });
  }

  /** Only ever moves forward, however requests arrive. */
  async markRead(userId: string, placeId: string, messageId: string): Promise<void> {
    const place = await this.places.find(userId, placeId);
    if (!(await this.prisma.message.findFirst({ where: { ...inPlace(place), id: messageId } }))) {
      throw new NotFoundException();
    }
    const moved = place.serverId
      ? await this.prisma.$executeRaw`
          INSERT INTO "channel_read_states"
            ("userId", "channelId", "lastReadMessageId", "updatedAt")
          VALUES (${userId}::uuid, ${placeId}::uuid, ${messageId}::uuid, now())
          ON CONFLICT ("userId", "channelId") DO UPDATE
          SET "lastReadMessageId" = excluded."lastReadMessageId", "updatedAt" = now()
          WHERE "channel_read_states"."lastReadMessageId" < excluded."lastReadMessageId"`
      : await this.prisma.$executeRaw`
          UPDATE "direct_conversation_members" SET "lastReadMessageId" = ${messageId}::uuid
          WHERE "conversationId" = ${placeId}::uuid AND "userId" = ${userId}::uuid
            AND ("lastReadMessageId" IS NULL OR "lastReadMessageId" < ${messageId}::uuid)`;
    if (moved > 0) this.realtime.toUsers([userId], 'read:updated', { placeId, messageId });
  }

  async typing(userId: string, placeId: string): Promise<void> {
    const place = await this.places.find(userId, placeId);
    if (!place.may.write) throw forbidden('You can’t write here');
    await this.throttle.pace(TYPING, userId);
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        ...PERSON,
        memberships: {
          where: { serverId: { in: place.serverId ? [place.serverId] : [] } },
          select: { nickname: true },
        },
      },
    });
    const { name } = presentPerson(user, user.memberships[0]?.nickname ?? undefined);
    await this.messages.tell(place, 'typing:started', { placeId, userId, name });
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
    return this.searchIn(userId, serverId, channelId ? [channelId] : visible, q, before);
  }

  async searchConversation(
    userId: string,
    conversationId: string,
    { q, before }: z.output<typeof searchQuerySchema>,
  ): Promise<z.output<typeof searchResultSchema>> {
    const place = await this.places.find(userId, conversationId);
    if (place.serverId) throw new NotFoundException();
    await this.throttle.pace(SEARCH, userId);
    return this.searchIn(userId, null, [conversationId], q, before);
  }

  /** The caller has checked that the person can see all of these places. */
  private async searchIn(
    viewerId: string,
    serverId: string | null,
    placeIds: string[],
    q: string,
    before: string | undefined,
  ): Promise<z.output<typeof searchResultSchema>> {
    const within = serverId
      ? Prisma.sql`"channelId" = ANY(${placeIds}::uuid[])`
      : Prisma.sql`"id" IN (
          SELECT "messageId" FROM "direct_messages"
          WHERE "conversationId" = ANY(${placeIds}::uuid[])
        )`;
    const found = await withTimeLimit(this.prisma, SEARCH_MS, async (tx) => {
      const [free] = await tx.$queryRaw<{ slot: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtextextended(${viewerId}, 8))
          OR pg_try_advisory_xact_lock(hashtextextended(${viewerId}, 9)) AS "slot"`;
      if (!free?.slot) {
        throw new ApiError(
          HttpStatus.TOO_MANY_REQUESTS,
          ErrorCode.RATE_LIMITED,
          'Your last searches are still running. Try again in a moment.',
          undefined,
          1,
        );
      }
      const [query] = await tx.$queryRaw<{ searched: string }[]>`
        SELECT querytree(websearch_to_tsquery('simple', ${q})) AS "searched"`;
      // Nothing but excluded words would match, and read, almost every message.
      if (!query?.searched || query.searched === 'T') return [];
      return tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "messages"
        WHERE to_tsvector('simple', "content") @@ websearch_to_tsquery('simple', ${q})
          AND ${within} AND "deletedAt" IS NULL
          AND (${before ?? null}::uuid IS NULL OR "id" < ${before ?? null}::uuid)
        ORDER BY "id" DESC LIMIT ${SEARCH_PAGE + 1}`;
    });
    if (!found) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.LIMIT_REACHED,
        'That search took too long. Try rarer words.',
      );
    }
    const ids = found.slice(0, SEARCH_PAGE).map(({ id }) => id);
    const items = await this.reader.read(
      { id: { in: ids } },
      { viewerId, serverId, order: 'desc' },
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
