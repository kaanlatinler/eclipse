import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  type createFriendRequestSchema,
  ErrorCode,
  type Friends,
  type Person,
  type Settings,
  type updateSettingsSchema,
  type User,
} from '@eclipse/shared';
import type { z } from 'zod';
import { lockUser } from '../auth/lock-user.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { withTimeLimit } from '../database/time-limit.js';
import { withoutUndefined } from '../database/without-undefined.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/api-error.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PresenceService } from '../presence/presence.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import { PERSON, presentPerson } from '../users/present-person.js';
import { type Relationship, SocialPolicy } from './social-policy.service.js';

const REQUEST = { name: 'friend-request', burst: 20, everyMs: 30_000 };
/** To the same person again, after they declined. */
const REPEAT = { name: 'friend-request-again', burst: 3, everyMs: 6 * 60 * 60 * 1000 };
const CHANGE = { name: 'social-change', burst: 30, everyMs: 2_000 };
const LOOK_UP = { name: 'user-look-up', burst: 60, everyMs: 500 };
const READ = { name: 'friend-list', burst: 40, everyMs: 500 };
/** Each such change makes many people read again. */
const AUDIENCE = { name: 'audience-change', burst: 5, everyMs: 30_000 };
const MAX_FRIENDS = 1_000;
const MAX_REQUESTS = 100;
const MAX_BLOCKED = 1_000;
const MAX_FOUND = 20;
/** One letter can be the beginning of very many names. */
const SEARCH_MS = 1_000;

type Db = Prisma.TransactionClient;

/** Friends, requests, blocks, and what people see of each other. */
@Injectable()
export class FriendsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
    private readonly policy: SocialPolicy,
    private readonly presence: PresenceService,
    private readonly notifications: NotificationsService,
    private readonly throttle: ThrottleService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async list(userId: string): Promise<Friends> {
    await this.throttle.pace(READ, userId);
    const [friendIds, requests, blocks] = await Promise.all([
      this.policy.friendIds(userId),
      this.prisma.friendRequest.findMany({
        where: { OR: [{ senderId: userId }, { receiverId: userId }] },
        include: { sender: { select: PERSON }, receiver: { select: PERSON } },
        orderBy: { id: 'desc' },
        take: 2 * MAX_REQUESTS,
      }),
      this.prisma.blockedUser.findMany({
        where: { blockerId: userId },
        include: { blocked: { select: PERSON } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const relations = await this.policy.between(userId, friendIds);
    const [people, presence] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: friendIds }, status: 'ACTIVE' },
        select: { ...PERSON, profile: true },
        orderBy: { profile: { displayName: 'asc' } },
      }),
      this.presence.seen(relations),
    ]);
    return {
      friends: people.map((person) => ({
        ...presentPerson(person),
        presence: presence.get(person.id) ?? 'OFFLINE',
        customStatus: this.policy.allows(relations.get(person.id), 'profileVisibleTo')
          ? (person.profile?.customStatus ?? null)
          : null,
      })),
      requests: requests.map(({ id, senderId, sender, receiver, createdAt }) => ({
        id,
        person: presentPerson(senderId === userId ? receiver : sender),
        incoming: senderId !== userId,
        createdAt: createdAt.toISOString(),
      })),
      blocked: blocks.map(({ blocked }) => presentPerson(blocked)),
    };
  }

  /** If the other person already asked, this accepts. */
  async request(userId: string, target: z.output<typeof createFriendRequestSchema>): Promise<void> {
    await this.throttle.pace(REQUEST, userId);
    const found = await this.prisma.user.findUnique({
      where: 'userId' in target ? { id: target.userId } : { username: target.username },
      select: { id: true },
    });
    if (!found || found.id === userId) throw nobody();
    const otherId = found.id;
    const { friends, created } = await this.together(userId, otherId, async (tx) => {
      const relation = (await this.policy.between(userId, [otherId], tx)).get(otherId);
      if (relation?.friend) return { friends: false, created: [] };
      const waiting = await tx.friendRequest.findFirst({
        where: { senderId: otherId, receiverId: userId },
      });
      if (waiting && relation?.active && !relation.blocked) {
        return { friends: true, created: await this.befriend(userId, otherId, tx) };
      }
      if (!this.policy.allows(relation, 'friendRequestsFrom')) throw nobody();
      const sent = { senderId: userId, receiverId: otherId };
      if (await tx.friendRequest.findFirst({ where: sent })) return { friends: false, created: [] };
      if ((await tx.friendRequest.count({ where: { senderId: userId } })) >= MAX_REQUESTS) {
        throw limit('You have too many open requests. Withdraw some first.');
      }
      if ((await tx.friendRequest.count({ where: { receiverId: otherId } })) >= MAX_REQUESTS) {
        throw nobody();
      }
      await this.throttle.pace(REPEAT, `${userId} ${otherId}`);
      await tx.friendRequest.create({ data: sent });
      return {
        friends: false,
        created: await this.notifications.create(
          [{ type: 'FRIEND_REQUEST', userId: otherId, actorId: userId }],
          tx,
        ),
      };
    });
    await this.tell([userId, otherId], friends);
    await this.notifications.announce(created);
  }

  async accept(userId: string, requestId: string): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    const request = await this.prisma.friendRequest.findFirst({
      where: { id: requestId, receiverId: userId },
    });
    if (!request) throw new NotFoundException();
    const { senderId } = request;
    const created = await this.together(userId, senderId, async (tx) => {
      const relation = (await this.policy.between(userId, [senderId], tx)).get(senderId);
      const waiting = await tx.friendRequest.findUnique({ where: { id: requestId } });
      if (!waiting || !relation?.active || relation.blocked) throw new NotFoundException();
      return this.befriend(userId, senderId, tx);
    });
    await this.tell([userId, senderId], true);
    await this.notifications.announce(created);
  }

  /** Declines a request, or withdraws one's own. The other side is not told which. */
  async dismiss(userId: string, requestId: string): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    const request = await this.prisma.friendRequest.findFirst({
      where: { id: requestId, OR: [{ senderId: userId }, { receiverId: userId }] },
    });
    if (!request) throw new NotFoundException();
    const { senderId, receiverId } = request;
    await this.together(senderId, receiverId, (tx) => this.endRequests(senderId, receiverId, tx));
    await this.tell([senderId, receiverId], false);
  }

  async remove(userId: string, otherId: string): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    const { count } = await this.prisma.friendship.deleteMany({ where: pair(userId, otherId) });
    if (count > 0) await this.tell([userId, otherId], true);
  }

  /** Ends the friendship as well. The other person only hears of what they lose by it. */
  async block(userId: string, otherId: string): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    const relation = (await this.policy.between(userId, [otherId])).get(otherId);
    if (!relation || !(await this.isKnown(userId, otherId, relation)))
      throw new NotFoundException();
    const noticed = await this.together(userId, otherId, async (tx) => {
      if ((await tx.blockedUser.count({ where: { blockerId: userId } })) >= MAX_BLOCKED) {
        throw limit(`You can block ${MAX_BLOCKED} people`);
      }
      await tx.blockedUser.createMany({
        data: [{ blockerId: userId, blockedId: otherId }],
        skipDuplicates: true,
      });
      const friendship = await tx.friendship.deleteMany({ where: pair(userId, otherId) });
      const requests = await this.endRequests(userId, otherId, tx);
      await this.notifications.withdraw({ userId, actorId: otherId }, tx);
      return friendship.count + requests > 0;
    });
    // An event without a reason would say what happened.
    if (noticed) await this.tell([userId, otherId], true);
    else await this.tell([userId], true, otherId);
  }

  async unblock(userId: string, otherId: string): Promise<void> {
    await this.throttle.pace(CHANGE, userId);
    const { count } = await this.prisma.blockedUser.deleteMany({
      where: { blockerId: userId, blockedId: otherId },
    });
    if (count > 0) await this.tell([userId], true, otherId);
  }

  /** Whether somebody can know that this person exists. */
  private async isKnown(
    userId: string,
    otherId: string,
    relation: Relationship | undefined,
  ): Promise<boolean> {
    if (!relation) return false;
    return (
      relation.friend ||
      relation.sharesServer ||
      relation.blockedByViewer ||
      this.policy.allows(relation, 'profileVisibleTo') ||
      (await this.prisma.friendRequest.findFirst({ where: betweenThem(userId, otherId) })) !==
        null ||
      (await this.policy.contactsOf(userId)).has(otherId)
    );
  }

  /** 404 for somebody the person has nothing to do with, unless their profile is for everybody. */
  async look(userId: string, otherId: string): Promise<User> {
    await this.throttle.pace(LOOK_UP, userId);
    const [user, relations, request] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: otherId },
        select: { ...PERSON, status: true, profile: true },
      }),
      this.policy.between(userId, [otherId]),
      this.prisma.friendRequest.findFirst({ where: betweenThem(userId, otherId) }),
    ]);
    if (!user?.profile || user.status === 'DELETED') throw new NotFoundException();
    const self = otherId === userId;
    const relation = relations.get(otherId);
    const open = self || this.policy.allows(relation, 'profileVisibleTo');
    if (!self && !(await this.isKnown(userId, otherId, relation))) throw new NotFoundException();
    const presence = self
      ? await this.presence.own(userId)
      : ((await this.presence.seen(relations)).get(otherId) ?? 'OFFLINE');
    let state: User['relation'] = 'NONE';
    if (self) state = 'SELF';
    else if (relation?.blockedByViewer) state = 'BLOCKED';
    else if (relation?.friend) state = 'FRIEND';
    else if (request) state = request.senderId === userId ? 'REQUESTED' : 'WAITING';
    return {
      ...presentPerson(user),
      presence,
      customStatus: open ? user.profile.customStatus : null,
      bio: open ? user.profile.bio : null,
      relation: state,
      requestId: request?.id ?? null,
      canRequest: state === 'NONE' && this.policy.allows(relation, 'friendRequestsFrom'),
      canMessage: !self && (await this.conversations.canReach(userId, otherId, relation)),
    };
  }

  /**
   * People somebody already has something to do with, by the beginning of a name. Those who
   * blocked them stay in: somebody missing here but not elsewhere would tell of the block.
   */
  async search(userId: string, q: string): Promise<Person[]> {
    await this.throttle.pace(LOOK_UP, userId);
    const start = `${q.toLowerCase().replaceAll(/[\\%_]/g, '\\$&')}%`;
    const blocked = await this.policy.blockedBy(userId);
    const friendsAndPartners = [...(await this.policy.contactsOf(userId))];
    const found = await withTimeLimit(
      this.prisma,
      SEARCH_MS,
      (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT u."id" FROM "users" AS u
      WHERE u."status" = 'ACTIVE' AND u."id" <> ${userId}::uuid
        -- Apart, so that each can use its index.
        AND u."id" IN (
          SELECT "id" FROM "users" WHERE lower("username") LIKE ${start}
          UNION SELECT "userId" FROM "user_profiles" WHERE lower("displayName") LIKE ${start}
        )
        AND (
          u."id" = ANY(${friendsAndPartners}::uuid[])
          OR EXISTS (
            SELECT 1 FROM "server_members" AS mine
            JOIN "server_members" AS theirs ON theirs."serverId" = mine."serverId"
            WHERE mine."userId" = ${userId}::uuid AND theirs."userId" = u."id"
          )
        )
        AND NOT u."id" = ANY(${blocked}::uuid[])
      ORDER BY u."username" LIMIT ${MAX_FOUND}`,
    );
    if (!found) {
      throw new ApiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        ErrorCode.LIMIT_REACHED,
        'That search took too long. Write more of the name.',
      );
    }
    const people = await this.prisma.user.findMany({
      where: { id: { in: found.map(({ id }) => id) } },
      select: PERSON,
      orderBy: { username: 'asc' },
    });
    return people.map((person) => presentPerson(person));
  }

  settings(userId: string): Promise<Settings> {
    return this.policy.settingsOf(userId);
  }

  async changeSettings(
    userId: string,
    { onboarded, ...changes }: z.output<typeof updateSettingsSchema>,
  ): Promise<Settings> {
    await this.throttle.pace(CHANGE, userId);
    const data = {
      ...withoutUndefined(changes),
      ...(onboarded !== undefined && { onboardingCompletedAt: onboarded ? new Date() : null }),
    };
    const before = await this.settings(userId);
    const audience = (['presenceVisibleTo', 'profileVisibleTo'] as const).some(
      (name) => changes[name] !== undefined && changes[name] !== before[name],
    );
    if (audience) await this.throttle.pace(AUDIENCE, userId);
    await this.prisma.userSettings.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    this.realtime.toUsers([userId], 'settings:changed', {});
    if (audience) {
      // They may see more now, or less. What they had is read again.
      const contacts = await this.policy.contactsOf(userId);
      const relations = await this.policy.between(userId, contacts);
      const open = [...relations].filter(([, { blocked }]) => !blocked).map(([id]) => id);
      if (open.length > 0) this.realtime.toUsers(open, 'friends:changed', {});
    }
    if (changes.chosenPresence) await this.presence.announce(userId);
    return this.settings(userId);
  }

  /** Everything between two people happens one after another, in whichever order they are named. */
  private together<Result>(
    a: string,
    b: string,
    run: (tx: Db) => Promise<Result>,
  ): Promise<Result> {
    return this.prisma.$transaction(async (tx) => {
      for (const id of [a, b].sort()) await lockUser(id, tx);
      return run(tx);
    });
  }

  private async befriend(userId: string, otherId: string, tx: Db) {
    for (const id of [userId, otherId]) {
      if ((await this.policy.friendIds(id, tx)).length >= MAX_FRIENDS) {
        throw limit('One of you has too many friends already');
      }
    }
    await this.endRequests(userId, otherId, tx);
    await tx.friendship.create({ data: pair(userId, otherId) });
    return this.notifications.create(
      [{ type: 'FRIEND_ACCEPTED', userId: otherId, actorId: userId }],
      tx,
    );
  }

  /** Returns how many there were. */
  private async endRequests(a: string, b: string, tx: Db): Promise<number> {
    const { OR: either } = betweenThem(a, b);
    const { count } = await tx.friendRequest.deleteMany({ where: { OR: either } });
    await this.notifications.withdraw(
      {
        type: 'FRIEND_REQUEST',
        OR: either.map(({ senderId, receiverId }) => ({ actorId: senderId, userId: receiverId })),
      },
      tx,
    );
    return count;
  }

  /** `contact` if it changes whether they can write to each other. */
  private async tell(
    userIds: [string, string] | [string],
    contact: boolean,
    otherId = userIds[1],
  ): Promise<void> {
    this.realtime.toUsers(userIds, 'friends:changed', {});
    this.realtime.toUsers(userIds, 'notifications:changed', {});
    if (contact && otherId) await this.conversations.announceDirect(userIds, otherId);
  }
}

function betweenThem(a: string, b: string) {
  return {
    OR: [
      { senderId: a, receiverId: b },
      { senderId: b, receiverId: a },
    ],
  };
}

function pair(a: string, b: string): { userAId: string; userBId: string } {
  return a < b ? { userAId: a, userBId: b } : { userAId: b, userBId: a };
}

/** The same whether nobody has this name, they take no requests, or there is a block. */
function nobody(): ApiError {
  return new ApiError(
    HttpStatus.NOT_FOUND,
    ErrorCode.NOT_FOUND,
    'Nobody with this name takes friend requests from you.',
  );
}

function limit(message: string): ApiError {
  return new ApiError(HttpStatus.CONFLICT, ErrorCode.LIMIT_REACHED, message);
}
