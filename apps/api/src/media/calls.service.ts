import { Injectable, NotFoundException } from '@nestjs/common';
import { type Call, RING_MS } from '@eclipse/shared';
import { ConversationsService } from '../conversations/conversations.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { forbidden } from '../permissions/permission.service.js';
import { SocialPolicy } from '../social/social-policy.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';

/** Each one makes other computers ring. */
const START = { name: 'call-start', burst: 5, everyMs: 60_000 };
const START_ANY = { name: 'call-start-any', burst: 10, everyMs: 30_000 };

type Db = Prisma.TransactionClient;

/** The life of a call: it rings, somebody answers, and it ends when it has nobody left. */
@Injectable()
export class CallsService {
  constructor(
    private readonly throttle: ThrottleService,
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
    private readonly notifications: NotificationsService,
    private readonly policy: SocialPolicy,
  ) {}

  /** The call that is going on in a conversation, or a new one. */
  async open(userId: string, conversationId: string): Promise<OpenCall> {
    const { memberIds, canWrite } = await this.conversations.find(userId, conversationId);
    if (canWrite && !(await this.openIn(conversationId))) {
      await this.throttle.pace(START, `${userId}:${conversationId}`);
      await this.throttle.pace(START_ANY, userId);
    }
    // Whoever blocked the caller does not hear it ring, and never learns that it did.
    const deaf = new Set(await this.policy.blockersOf(userId));
    return this.prisma.$transaction(async (tx) => {
      // Two who call each other at the same moment end up in one call.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${conversationId}, 6))`;
      const existing = await tx.call.findFirst({
        where: { conversationId, status: { not: 'ENDED' } },
      });
      if (existing) {
        await this.join(existing.id, userId, tx);
        return { id: existing.id, ringsFor: [] };
      }
      if (!canWrite) throw forbidden('You can’t call this person');
      const { id } = await tx.call.create({ data: { conversationId, startedById: userId } });
      await tx.callParticipant.createMany({
        data: memberIds
          .filter((member) => !deaf.has(member))
          .map((member) =>
            member === userId
              ? { callId: id, userId: member, state: 'JOINED' as const, joinedAt: new Date() }
              : { callId: id, userId: member },
          ),
      });
      // Whoever it rings for has to find the conversation, too.
      await this.conversations.touch(conversationId, userId, tx);
      return { id, ringsFor: memberIds.filter((member) => !deaf.has(member)) };
    });
  }

  private async join(callId: string, userId: string, tx: Db): Promise<void> {
    const now = { state: 'JOINED' as const, joinedAt: new Date(), leftAt: null };
    await tx.callParticipant.upsert({
      where: { callId_userId: { callId, userId } },
      create: { callId, userId, ...now },
      update: now,
    });
  }

  async announce({ ringsFor }: OpenCall, conversationId: string): Promise<void> {
    if (ringsFor.length > 0) await this.conversations.announce(ringsFor, conversationId);
  }

  /** Returns the conversation, or null if there was nothing to decline. */
  async decline(userId: string, callId: string): Promise<string | null> {
    const { conversationId } = await this.find(userId, callId);
    const { count } = await this.prisma.callParticipant.updateMany({
      where: { callId, userId, state: 'INVITED' },
      data: { state: 'DECLINED' },
    });
    return count > 0 ? conversationId : null;
  }

  /** Throws 404 unless the call goes on in a conversation of this person. */
  private async find(userId: string, id: string): Promise<{ conversationId: string }> {
    const call = await this.prisma.call.findFirst({
      where: {
        id,
        status: { not: 'ENDED' },
        conversation: { members: { some: { userId, leftAt: null } } },
      },
      select: { conversationId: true },
    });
    if (!call) throw new NotFoundException();
    return call;
  }

  async openIn(conversationId: string): Promise<string | null> {
    const call = await this.prisma.call.findFirst({
      where: { conversationId, status: { not: 'ENDED' } },
      select: { id: true },
    });
    return call?.id ?? null;
  }

  async openIds(): Promise<string[]> {
    const calls = await this.prisma.call.findMany({
      where: { status: { not: 'ENDED' } },
      select: { id: true },
    });
    return calls.map(({ id }) => id);
  }

  /** Who may be in it at this moment. Null once it is over. */
  async allowed(id: string): Promise<{ conversationId: string; memberIds: string[] } | null> {
    const call = await this.prisma.call.findUnique({ where: { id } });
    if (!call || call.status === 'ENDED') return null;
    const { conversationId } = call;
    const found = await this.conversations.callable(conversationId);
    return { conversationId, memberIds: found?.memberIds ?? [] };
  }

  /** Everybody who sees it. Whoever leaves the conversation is told by that. */
  async toTell(id: string): Promise<string[]> {
    const call = await this.prisma.call.findUnique({
      where: { id },
      select: { conversationId: true },
    });
    return call ? this.conversations.memberIds(call.conversationId) : [];
  }

  /** Brings the stored call in line with who is there or on the way. */
  async settle(id: string, people: string[]): Promise<CallOutcome> {
    const now = new Date();
    const outcome = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "calls" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const call = await tx.call.findUnique({
        where: { id },
        include: {
          participants: true,
          conversation: {
            select: { type: true, members: { where: { leftAt: null }, select: { userId: true } } },
          },
        },
      });
      if (!call || call.status === 'ENDED') return { over: true, changed: false, missed: [] };

      const inside = new Set(people);
      const ringsUntil = new Date(call.createdAt.getTime() + RING_MS);
      const left = call.participants.filter(
        ({ userId, state }) => state === 'JOINED' && !inside.has(userId),
      );
      const invited = call.participants.filter(({ state }) => state === 'INVITED');
      const answered =
        call.answeredAt !== null || people.some((userId) => userId !== call.startedById);
      const others = call.conversation.members.filter(({ userId }) => userId !== call.startedById);
      const declined = new Set(
        call.participants.flatMap(({ userId, state }) => (state === 'DECLINED' ? [userId] : [])),
      );
      // Silence has to look the same whether somebody ignores the call or never heard of it. So
      // everybody counts, also those for whom it did not ring.
      const refused = declined.size > 0 && others.every(({ userId }) => declined.has(userId));
      const over =
        inside.size === 0 ||
        (answered
          ? call.conversation.type === 'DIRECT' && inside.size < 2
          : refused || ringsUntil <= now);
      const missed = over || ringsUntil <= now ? invited.map(({ userId }) => userId) : [];

      if (left.length > 0) {
        await tx.callParticipant.updateMany({
          where: { callId: id, userId: { in: left.map(({ userId }) => userId) } },
          data: { state: 'LEFT', leftAt: now },
        });
      }
      if (missed.length > 0) {
        await tx.callParticipant.updateMany({
          where: { callId: id, userId: { in: missed } },
          data: { state: 'MISSED' },
        });
      }
      if (over) {
        await tx.callParticipant.updateMany({
          where: { callId: id, state: 'JOINED' },
          data: { state: 'LEFT', leftAt: now },
        });
        await tx.call.update({ where: { id }, data: { status: 'ENDED', endedAt: now } });
      } else if (answered && !call.answeredAt) {
        await tx.call.update({ where: { id }, data: { status: 'ACTIVE', answeredAt: now } });
      }
      // Whoever left or blocked the caller while it rang does not want to hear of it.
      const deaf = new Set(await this.policy.blockersOf(call.startedById, tx));
      const told = missed.filter(
        (userId) => !deaf.has(userId) && others.some((other) => other.userId === userId),
      );
      const about = { actorId: call.startedById, conversationId: call.conversationId };
      // However often somebody calls, it is one thing to know.
      await this.notifications.withdraw(
        { type: 'MISSED_CALL', userId: { in: told }, ...about, readAt: null },
        tx,
      );
      const created = await this.notifications.create(
        told.map((userId) => ({
          type: 'MISSED_CALL',
          userId,
          ...about,
          callId: id,
        })),
        tx,
      );
      return {
        over,
        changed: over || left.length > 0 || missed.length > 0 || (answered && !call.answeredAt),
        missed: created,
        ...(!over && ringsUntil > now && { ringsUntil }),
      };
    });
    await this.notifications.announce(outcome.missed);
    return outcome;
  }

  /** The open calls in conversations of this person. Who is inside is added by the caller. */
  async list(userId: string): Promise<Omit<Call, 'members'>[]> {
    const calls = await this.prisma.call.findMany({
      where: {
        status: { not: 'ENDED' },
        conversation: { members: { some: { userId, leftAt: null } } },
      },
      include: {
        startedBy: { select: PERSON },
        participants: { where: { userId, state: 'INVITED' } },
      },
      orderBy: { id: 'asc' },
      take: 100,
    });
    return calls.map(({ id, conversationId, startedBy, participants, createdAt }) => {
      const ringsUntil = new Date(createdAt.getTime() + RING_MS);
      const rings = participants.length > 0 && ringsUntil > new Date();
      return {
        id,
        conversationId,
        startedBy: presentPerson(startedBy),
        ringsUntil: rings ? ringsUntil.toISOString() : null,
        createdAt: createdAt.toISOString(),
      };
    });
  }
}

interface OpenCall {
  id: string;
  /** Everybody in it, if it is new. They have to be told, but not before somebody is expected. */
  ringsFor: string[];
}

export interface CallOutcome {
  over: boolean;
  changed: boolean;
  /** Set while it can still ring for somebody. */
  ringsUntil?: Date;
}
