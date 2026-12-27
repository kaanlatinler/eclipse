import { Injectable } from '@nestjs/common';
import type { Settings } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { settingsOf } from './settings.js';

type Db = Prisma.TransactionClient;
/** The settings that name an audience. */
export type Privacy =
  'friendRequestsFrom' | 'directMessagesFrom' | 'presenceVisibleTo' | 'profileVisibleTo';

/** What is between the person asking and somebody else. */
export interface Relationship {
  /** Not deactivated, suspended or deleted. */
  active: boolean;
  friend: boolean;
  /** Either has blocked the other. Only the one who did may be told. */
  blocked: boolean;
  blockedByViewer: boolean;
  sharesServer: boolean;
  /** Of the other person. */
  settings: Settings;
}

/**
 * The only place that answers "may these two have contact". A block goes before everything, in
 * both directions. After that the other person's own choice counts.
 */
@Injectable()
export class SocialPolicy {
  constructor(private readonly prisma: PrismaService) {}

  /** IDs that do not exist are left out. */
  async between(
    viewerId: string,
    userIds: Iterable<string>,
    db: Db = this.prisma,
  ): Promise<Map<string, Relationship>> {
    const ids = [...new Set(userIds)].filter((id) => id !== viewerId);
    if (ids.length === 0) return new Map();
    const others = { in: ids };
    const [users, friendships, blocks, neighbours] = await Promise.all([
      db.user.findMany({
        where: { id: others },
        select: { id: true, status: true, settings: true },
      }),
      db.friendship.findMany({
        where: {
          OR: [
            { userAId: viewerId, userBId: others },
            { userBId: viewerId, userAId: others },
          ],
        },
      }),
      db.blockedUser.findMany({
        where: {
          OR: [
            { blockerId: viewerId, blockedId: others },
            { blockedId: viewerId, blockerId: others },
          ],
        },
      }),
      db.serverMember.findMany({
        where: { userId: others, server: { members: { some: { userId: viewerId } } } },
        select: { userId: true },
        distinct: ['userId'],
      }),
    ]);
    const friends = new Set(
      friendships.map(({ userAId, userBId }) => (userAId === viewerId ? userBId : userAId)),
    );
    const blocked = new Set(blocks.flatMap(({ blockerId, blockedId }) => [blockerId, blockedId]));
    const own = new Set(
      blocks.filter(({ blockerId }) => blockerId === viewerId).map(({ blockedId }) => blockedId),
    );
    const near = new Set(neighbours.map(({ userId }) => userId));
    return new Map(
      users.map(({ id, status, settings }) => [
        id,
        {
          active: status === 'ACTIVE',
          friend: friends.has(id),
          blocked: blocked.has(id),
          blockedByViewer: own.has(id),
          sharesServer: near.has(id),
          settings: settingsOf(settings),
        },
      ]),
    );
  }

  /** Whether the other person lets the one asking do this. */
  allows(relationship: Relationship | undefined, what: Privacy): boolean {
    return relationship !== undefined && isIn(relationship, relationship.settings[what]);
  }

  /** The other way around: whether the one asking, with these settings, lets the other do it. */
  allowsBack(relationship: Relationship, what: Privacy, own: Settings): boolean {
    return isIn(relationship, own[what]);
  }

  async friendIds(userId: string, db: Db = this.prisma): Promise<string[]> {
    const rows = await db.friendship.findMany({
      where: { OR: [{ userAId: userId }, { userBId: userId }] },
    });
    return rows.map(({ userAId, userBId }) => (userAId === userId ? userBId : userAId));
  }

  /** The people somebody has blocked. Only that person may be told. */
  async blockedBy(userId: string, db: Db = this.prisma): Promise<string[]> {
    const rows = await db.blockedUser.findMany({ where: { blockerId: userId } });
    return rows.map(({ blockedId }) => blockedId);
  }

  async blockersOf(userId: string, db: Db = this.prisma): Promise<string[]> {
    const rows = await db.blockedUser.findMany({ where: { blockedId: userId } });
    return rows.map(({ blockerId }) => blockerId);
  }

  /** Whether anybody of the one list and anybody of the other have blocked each other. */
  async anyBlock(some: string[], others: string[], db: Db = this.prisma): Promise<boolean> {
    const found = await db.blockedUser.findFirst({
      where: {
        OR: [
          { blockerId: { in: some }, blockedId: { in: others } },
          { blockedId: { in: some }, blockerId: { in: others } },
        ],
      },
    });
    return found !== null;
  }

  /** The people whose lists somebody is in: friends, and whoever shares a conversation. */
  async contactsOf(userId: string, db: Db = this.prisma): Promise<Set<string>> {
    const [friends, partners] = await Promise.all([
      this.friendIds(userId, db),
      db.directConversationMember.findMany({
        where: {
          leftAt: null,
          conversation: { members: { some: { userId, leftAt: null } } },
        },
        select: { userId: true },
        distinct: ['userId'],
      }),
    ]);
    const all = new Set([...friends, ...partners.map((partner) => partner.userId)]);
    all.delete(userId);
    return all;
  }

  async settingsOf(userId: string, db: Db = this.prisma): Promise<Settings> {
    return settingsOf(await db.userSettings.findUnique({ where: { userId } }));
  }
}

function isIn(
  { active, blocked, friend, sharesServer }: Relationship,
  audience: Settings[Privacy],
): boolean {
  if (!active || blocked) return false;
  switch (audience) {
    case 'EVERYONE':
      return true;
    case 'SHARED_SERVERS':
      return friend || sharesServer;
    case 'FRIENDS':
      return friend;
    case 'NOBODY':
      return false;
  }
}

/** Names the one conversation that two people can have. */
export function directKey(a: string, b: string): string {
  return [a, b].sort().join(':');
}
