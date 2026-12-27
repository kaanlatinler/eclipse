import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  type Contact,
  type Conversation,
  type createConversationSchema,
  ErrorCode,
  MAX_GROUP_MEMBERS,
} from '@eclipse/shared';
import type { z } from 'zod';
import { lockActiveUser } from '../auth/lock-user.js';
import { PrismaService } from '../database/prisma.service.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { forbidden } from '../permissions/permission.service.js';
import { PresenceService } from '../presence/presence.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { directKey, type Relationship, SocialPolicy } from '../social/social-policy.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';

const OPEN = { name: 'conversation-open', burst: 10, everyMs: 10_000 };
const CHANGE = { name: 'conversation-change', burst: 20, everyMs: 3_000 };
const MAX_LISTED = 200;

type Db = Prisma.TransactionClient;

const whole = {
  members: {
    where: { leftAt: null },
    orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
    include: { user: { select: { ...PERSON, profile: true } } },
  },
} satisfies Prisma.DirectConversationInclude;
type StoredConversation = Prisma.DirectConversationGetPayload<{ include: typeof whole }>;

export interface ConversationAccess {
  conversation: StoredConversation;
  /** Everybody in it now, also the one asking. */
  memberIds: string[];
  canWrite: boolean;
}

/**
 * Conversations between two people, and groups. Who may start one is up to `SocialPolicy`. In a
 * conversation of two, a block ends the writing but not the reading.
 */
@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: SocialPolicy,
    private readonly presence: PresenceService,
    private readonly throttle: ThrottleService,
    private readonly realtime: RealtimePublisher,
  ) {}

  /** Throws 404 unless the person is in it. */
  async find(userId: string, id: string, db: Db = this.prisma): Promise<ConversationAccess> {
    const conversation = await db.directConversation.findFirst({
      where: { id, members: { some: { userId, leftAt: null } } },
      include: whole,
    });
    if (!conversation) throw new NotFoundException();
    const memberIds = conversation.members.map((member) => member.userId);
    const relations =
      conversation.type === 'DIRECT'
        ? await this.policy.between(userId, memberIds, db)
        : new Map<string, Relationship>();
    return { conversation, memberIds, canWrite: isOpen(userId, conversation, relations) };
  }

  /** The most recent ones, without those that were closed since. */
  async list(userId: string): Promise<Conversation[]> {
    const rows = await this.prisma.directConversation.findMany({
      where: { members: { some: { userId, leftAt: null, hiddenAt: null } } },
      include: whole,
      orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take: MAX_LISTED,
    });
    return this.present(userId, rows);
  }

  async get(userId: string, id: string): Promise<Conversation> {
    const { conversation } = await this.find(userId, id);
    const [presented] = await this.present(userId, [conversation]);
    if (!presented) throw new NotFoundException();
    return presented;
  }

  async create(
    userId: string,
    request: z.output<typeof createConversationSchema>,
  ): Promise<Conversation> {
    await this.throttle.pace(OPEN, userId);
    const id =
      request.type === 'DIRECT'
        ? await this.openDirect(userId, request.userId)
        : await this.createGroup(userId, request.userIds, request.name);
    return this.get(userId, id);
  }

  /** Between two people there is one conversation, for good. This finds it or starts it. */
  private async openDirect(userId: string, otherId: string): Promise<string> {
    if (userId === otherId) throw unreachable();
    const key = { directKey: directKey(userId, otherId) };
    const reopen = async () => {
      const existing = await this.prisma.directConversation.findUnique({ where: key });
      if (!existing) return null;
      const { count } = await this.prisma.directConversationMember.updateMany({
        where: { conversationId: existing.id, userId, hiddenAt: { not: null } },
        data: { hiddenAt: null },
      });
      if (count > 0) this.announce([userId], existing.id);
      return existing.id;
    };
    const known = await reopen();
    if (known) return known;

    const relations = await this.policy.between(userId, [otherId]);
    if (!this.policy.allows(relations.get(otherId), 'directMessagesFrom')) throw unreachable();
    try {
      const { id } = await this.prisma.directConversation.create({
        data: {
          type: 'DIRECT',
          ...key,
          // The other person sees it once there is something in it.
          members: { create: [{ userId }, { userId: otherId, hiddenAt: new Date() }] },
        },
      });
      this.announce([userId], id);
      return id;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Both opened it at the same moment.
      const other = await reopen();
      if (!other) throw error;
      return other;
    }
  }

  private async createGroup(
    userId: string,
    userIds: string[],
    name: string | null,
  ): Promise<string> {
    const others = userIds.filter((id) => id !== userId);
    const id = await this.prisma.$transaction(async (tx) => {
      for (const person of [userId, ...others].sort()) {
        if (!(await lockIfThere(person, tx))) throw unreachable();
      }
      await this.requireAddable(userId, others, [], tx);
      const created = await tx.directConversation.create({
        data: {
          type: 'GROUP',
          name,
          ownerId: userId,
          members: { create: [userId, ...others].map((member) => ({ userId: member })) },
        },
      });
      return created.id;
    });
    this.announce([userId, ...others], id);
    return id;
  }

  async rename(userId: string, id: string, name: string | null): Promise<Conversation> {
    await this.throttle.pace(CHANGE, userId);
    const memberIds = await this.changeGroup(userId, id, async (tx) => {
      await tx.directConversation.update({ where: { id }, data: { name } });
      return [];
    });
    this.announce(memberIds, id);
    return this.get(userId, id);
  }

  async add(userId: string, id: string, newId: string): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    const memberIds = await this.changeGroup(userId, id, async (tx, { memberIds: present }) => {
      if (present.includes(newId)) return [];
      if (present.length >= MAX_GROUP_MEMBERS) {
        throw new ApiError(
          HttpStatus.CONFLICT,
          ErrorCode.LIMIT_REACHED,
          `A group can have ${MAX_GROUP_MEMBERS} people`,
        );
      }
      if (!(await lockIfThere(newId, tx))) throw unreachable();
      await this.requireAddable(userId, [newId], present, tx);
      const fresh = { joinedAt: new Date(), leftAt: null, hiddenAt: null };
      await tx.directConversationMember.upsert({
        where: { conversationId_userId: { conversationId: id, userId: newId } },
        create: { conversationId: id, userId: newId },
        update: fresh,
      });
      return [newId];
    });
    this.announce(memberIds, id);
  }

  /** Leaves a group, or removes somebody from one's own. The last one to go takes it along. */
  async remove(userId: string, id: string, targetId: string): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    const memberIds = await this.changeGroup(userId, id, async (tx, found) => {
      const { ownerId } = found.conversation;
      if (targetId !== userId && ownerId !== userId) {
        throw forbidden('Only the owner of a group can remove somebody');
      }
      if (!found.memberIds.includes(targetId)) throw new NotFoundException();
      await tx.directConversationMember.update({
        where: { conversationId_userId: { conversationId: id, userId: targetId } },
        data: { leftAt: new Date() },
      });
      const [next] = found.memberIds.filter((memberId) => memberId !== targetId);
      if (!next) {
        // Nobody could ever read it again. Its files go with the next cleanup.
        await tx.message.deleteMany({ where: { direct: { conversationId: id } } });
        await tx.directConversation.delete({ where: { id } });
      } else if (ownerId === targetId) {
        await tx.directConversation.update({ where: { id }, data: { ownerId: next } });
      }
      return [];
    });
    this.announce(memberIds, id);
  }

  /** Takes a conversation off the person's own list until somebody writes in it again. */
  async hide(userId: string, id: string): Promise<void> {
    await this.find(userId, id);
    await this.prisma.directConversationMember.updateMany({
      where: { conversationId: id, userId },
      data: { hiddenAt: new Date() },
    });
    this.announce([userId], id);
  }

  /** Part of storing a message. */
  async touch(id: string, tx: Db): Promise<void> {
    await tx.directConversation.update({ where: { id }, data: { lastMessageAt: new Date() } });
    await tx.directConversationMember.updateMany({
      where: { conversationId: id, hiddenAt: { not: null } },
      data: { hiddenAt: null },
    });
  }

  /**
   * Changes a group while nobody else does. Returns everybody who was in it before or is now;
   * `run` names the new ones.
   */
  private changeGroup(
    userId: string,
    id: string,
    run: (tx: Db, found: ConversationAccess) => Promise<string[]>,
  ): Promise<string[]> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT 1 FROM "direct_conversations" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const found = await this.find(userId, id, tx);
      if (found.conversation.type !== 'GROUP') {
        throw forbidden('A conversation between two people stays as it is');
      }
      return [...found.memberIds, ...(await run(tx, found))];
    });
  }

  /**
   * New people have to accept messages from whoever adds them. Nobody ends up in a group with
   * somebody they blocked, or who blocked them, no matter who adds them.
   */
  private async requireAddable(
    userId: string,
    newIds: string[],
    present: string[],
    tx: Db,
  ): Promise<void> {
    const relations = await this.policy.between(userId, newIds, tx);
    if (!newIds.every((id) => this.policy.allows(relations.get(id), 'directMessagesFrom'))) {
      throw unreachable();
    }
    const all = [...newIds, ...present];
    const blocks = await tx.blockedUser.count({
      where: {
        OR: [
          { blockerId: { in: newIds }, blockedId: { in: all } },
          { blockedId: { in: newIds }, blockerId: { in: all } },
        ],
      },
    });
    if (blocks > 0) throw unreachable();
  }

  private announce(userIds: string[], conversationId: string): void {
    this.realtime.toUsers(new Set(userIds), 'conversation:changed', { conversationId });
  }

  private async present(userId: string, rows: StoredConversation[]): Promise<Conversation[]> {
    const relations = await this.policy.between(
      userId,
      rows.flatMap(({ members }) => members.map((member) => member.userId)),
    );
    const presence = await this.presence.seen(relations);
    presence.set(userId, await this.presence.own(userId));
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      name: row.name,
      ownerId: row.ownerId,
      members: row.members.map(({ user }): Contact => {
        const relation = relations.get(user.id);
        const open = user.id === userId || this.policy.allows(relation, 'profileVisibleTo');
        return {
          ...presentPerson(user),
          presence: presence.get(user.id) ?? 'OFFLINE',
          customStatus: open ? (user.profile?.customStatus ?? null) : null,
        };
      }),
      canWrite: isOpen(userId, row, relations),
      lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

function isOpen(
  userId: string,
  { type, members }: StoredConversation,
  relations: Map<string, Relationship>,
): boolean {
  if (type === 'GROUP') return true;
  const other = members.find((member) => member.userId !== userId);
  const relation = other && relations.get(other.userId);
  return relation !== undefined && relation.active && !relation.blocked;
}

/** False also for an ID that nobody has. */
async function lockIfThere(userId: string, tx: Db): Promise<boolean> {
  if (!(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }))) return false;
  return lockActiveUser(userId, tx);
}

/** One answer for every reason, so that nobody learns that they were blocked. */
function unreachable(): ApiError {
  return new ApiError(
    HttpStatus.FORBIDDEN,
    ErrorCode.FORBIDDEN,
    'This person can’t be reached. They may only take messages from friends.',
  );
}
