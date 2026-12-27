import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Presence, Settings } from '@eclipse/shared';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { RedisService } from '../redis/redis.service.js';
import { type Relationship, SocialPolicy } from '../social/social-policy.service.js';

const BEAT_MS = 30_000;
/** A connection counts for this long after its last beat, so a crash does not leave ghosts. */
const ALIVE_MS = 75_000;
/** Somebody who reconnects this fast was never away. */
const GRACE_MS = 5_000;

const connections = (userId: string) => `presence:connected:${userId}`;
const active = (userId: string) => `presence:active:${userId}`;
const shown = (userId: string) => `presence:shown:${userId}`;

/**
 * Who is there. Redis holds each connection until it expires, and what the person chose comes
 * from their settings. Others only ever get the combination, and only if they may see it.
 */
@Injectable()
export class PresenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PresenceService.name);
  /** The connections of this instance. */
  private readonly local = new Map<string, { userId: string; idle: boolean }>();
  private readonly leaving = new Map<string, NodeJS.Timeout>();
  private timer?: NodeJS.Timeout;
  private stopping = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly policy: SocialPolicy,
    private readonly realtime: RealtimePublisher,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.beat([...this.local]).catch((error: unknown) => {
        this.logFailure(error);
      });
    }, BEAT_MS).unref();
  }

  onModuleDestroy(): void {
    this.stopping = true;
    clearInterval(this.timer);
    for (const timer of this.leaving.values()) clearTimeout(timer);
  }

  async connected(userId: string, connectionId: string): Promise<void> {
    const connection = { userId, idle: false };
    this.local.set(connectionId, connection);
    await this.beat([[connectionId, connection]]);
    await this.announce(userId);
  }

  async setIdle(connectionId: string, idle: boolean): Promise<void> {
    const connection = this.local.get(connectionId);
    if (!connection || connection.idle === idle) return;
    connection.idle = idle;
    await this.beat([[connectionId, connection]]);
    await this.announce(connection.userId);
  }

  async disconnected(connectionId: string): Promise<void> {
    const connection = this.local.get(connectionId);
    if (!connection) return;
    const { userId } = connection;
    this.local.delete(connectionId);
    clearTimeout(this.leaving.get(userId));
    if (!this.stopping)
      this.leaving.set(
        userId,
        setTimeout(() => {
          this.leaving.delete(userId);
          this.announce(userId).catch((error: unknown) => {
            this.logFailure(error);
          });
        }, GRACE_MS).unref(),
      );
    const { client } = this.redis;
    await client.zrem(connections(userId), connectionId);
    await client.zrem(active(userId), connectionId);
  }

  /** How these people appear to the one whose relationships these are. */
  async seen(relationships: ReadonlyMap<string, Relationship>): Promise<Map<string, Presence>> {
    const visible = [...relationships].filter(([, relationship]) =>
      this.policy.allows(relationship, 'presenceVisibleTo'),
    );
    const states = await this.states(visible.map(([id]) => id));
    const result = new Map<string, Presence>(
      Array.from(relationships.keys(), (id) => [id, 'OFFLINE']),
    );
    for (const [id, { settings }] of visible) {
      result.set(id, combine(states.get(id) ?? 'OFFLINE', settings.chosenPresence));
    }
    return result;
  }

  /** How somebody appears to those who may see it. */
  async own(userId: string, db?: Prisma.TransactionClient): Promise<Presence> {
    const { chosenPresence } = await this.policy.settingsOf(userId, db);
    const states = await this.states([userId]);
    return combine(states.get(userId) ?? 'OFFLINE', chosenPresence);
  }

  /**
   * Tells friends and conversation partners, if there is something new to tell. One at a time for
   * each person: otherwise what was true a moment ago could go out last.
   */
  async announce(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 3))`;
      // Everything on this one connection. Waiting for a second one could wait forever.
      const presence = await this.own(userId, tx);
      const before = await this.redis.client.set(
        shown(userId),
        presence,
        'EX',
        24 * 60 * 60,
        'GET',
      );
      if ((before ?? 'OFFLINE') === presence) return;
      const own = await this.policy.settingsOf(userId, tx);
      const contacts = await this.policy.contactsOf(userId, tx);
      const relationships = await this.policy.between(userId, contacts, tx);
      const watchers = [...relationships]
        .filter(([, relation]) => this.policy.allowsBack(relation, 'presenceVisibleTo', own))
        .map(([id]) => id);
      this.realtime.toUsers([userId, ...watchers], 'presence:changed', { userId, presence });
    });
  }

  private async beat(entries: [string, { userId: string; idle: boolean }][]): Promise<void> {
    if (entries.length === 0) return;
    const now = Date.now();
    const until = now + ALIVE_MS;
    const pipeline = this.redis.client.pipeline();
    for (const [connectionId, { userId, idle }] of entries) {
      for (const [key, present] of [
        [connections(userId), true],
        [active(userId), !idle],
      ] as const) {
        if (present) pipeline.zadd(key, until, connectionId);
        else pipeline.zrem(key, connectionId);
        pipeline.zremrangebyscore(key, 0, now);
        pipeline.pexpire(key, ALIVE_MS);
      }
    }
    await run(pipeline);
  }

  private async states(userIds: string[]): Promise<Map<string, 'ACTIVE' | 'IDLE'>> {
    if (userIds.length === 0) return new Map();
    const now = Date.now();
    const pipeline = this.redis.client.pipeline();
    for (const userId of userIds) {
      pipeline.zcount(connections(userId), now, '+inf').zcount(active(userId), now, '+inf');
    }
    const counts = await run(pipeline);
    return new Map(
      userIds.flatMap((userId, index) => {
        if (Number(counts[index * 2]) === 0) return [];
        return [[userId, Number(counts[index * 2 + 1]) > 0 ? 'ACTIVE' : 'IDLE'] as const];
      }),
    );
  }

  private logFailure(error: unknown): void {
    this.logger.error('Presence failed', error instanceof Error ? error.stack : String(error));
  }
}

function combine(
  state: 'ACTIVE' | 'IDLE' | 'OFFLINE',
  chosen: Settings['chosenPresence'],
): Presence {
  if (state === 'OFFLINE' || chosen === 'INVISIBLE') return 'OFFLINE';
  if (chosen === 'ONLINE') return state === 'IDLE' ? 'IDLE' : 'ONLINE';
  return chosen;
}

async function run(pipeline: ReturnType<RedisService['client']['pipeline']>): Promise<unknown[]> {
  const results = (await pipeline.exec()) ?? [];
  return results.map(([error, value]) => {
    if (error) throw error;
    return value;
  });
}
