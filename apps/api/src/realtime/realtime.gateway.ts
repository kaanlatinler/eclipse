import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  type ackSchema,
  clientEvents,
  idSchema,
  type ServerEvent,
  serverEvents,
  SOCKET_BUSY,
  SOCKET_UNAUTHENTICATED,
} from '@eclipse/shared';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import { type DefaultEventsMap, Server, type Socket } from 'socket.io';
import { z } from 'zod';
import { AccessTokenService, type VerifiedAuth } from '../auth/access-token.service.js';
import { SessionService } from '../auth/session.service.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { ApiError } from '../http/api-error.js';
import { PermissionService } from '../permissions/permission.service.js';
import { PresenceService } from '../presence/presence.service.js';
import { RedisService } from '../redis/redis.service.js';
import { ThrottleService } from '../throttle/throttle.service.js';
import {
  type RealtimeConnections,
  RealtimePublisher,
  type Room,
  type ServerChange,
} from './realtime.publisher.js';
import { Turns } from './turns.js';

const MAX_CONNECTIONS_PER_USER = 20;
/** People whose rooms are worked out together after a change. */
const BATCH = 200;
/** How often the members of a server are told that something changed. */
const ANNOUNCE_MS = 1_000;
const CONNECT = { name: 'socket-connect', burst: 60, everyMs: 1_000 };
const IDLE = { name: 'socket-idle', burst: 10, everyMs: 5_000 };
const RENEW = { name: 'socket-renew', burst: 10, everyMs: 10_000 };

interface SocketData {
  auth: VerifiedAuth;
  expiry?: NodeJS.Timeout;
  renewing: boolean;
  /** The channel rooms this socket is in, by server. */
  channels: Map<string, Set<string>>;
}
type Client = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;
type Ack = z.infer<typeof ackSchema>;

const handshakeSchema = z.object({ token: z.string().max(2048) });
const serverSignal = z.object({
  serverId: idSchema,
  joined: z.array(idSchema),
  access: z.boolean(),
});

/**
 * The Socket.IO server. It only sends: everything a person does goes through the HTTP API. The
 * server alone puts sockets into rooms, and a room holds exactly the people who may see what is
 * sent there. Each instance looks after its own sockets, and Redis connects the instances.
 */
@Injectable()
export class RealtimeGateway
  implements RealtimeConnections, OnModuleInit, OnApplicationShutdown, OnModuleDestroy
{
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly turns = new Turns();
  private readonly io: Server;
  private subscriber?: Redis;
  private sender?: Redis;
  /** Connections by person, also those that are still being set up. */
  private readonly taken = new Map<string, number>();
  private readonly used = new WeakSet<Client['conn']>();
  /** Servers whose members were just told. True if there is more to tell since. */
  private readonly announced = new Map<string, boolean>();
  private restart: NodeJS.Timeout | undefined;
  /** Presence that is still being told of ended connections. */
  private readonly departures = new Set<Promise<void>>();

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly http: HttpAdapterHost,
    private readonly redis: RedisService,
    private readonly accessTokens: AccessTokenService,
    private readonly sessions: SessionService,
    private readonly permissions: PermissionService,
    private readonly publisher: RealtimePublisher,
    private readonly throttle: ThrottleService,
    private readonly presence: PresenceService,
  ) {
    this.io = new Server({
      // WebSocket only, so that a client never has to come back to the same instance.
      transports: ['websocket'],
      serveClient: false,
      maxHttpBufferSize: 16 * 1024,
      connectTimeout: 10_000,
      allowRequest: ({ headers: { origin } }, answer) => {
        answer(null, origin === undefined || this.env.ALLOWED_ORIGINS.includes(origin));
      },
    });
  }

  async onModuleInit(): Promise<void> {
    const subscriber = this.redis.client.duplicate({ maxRetriesPerRequest: null });
    this.subscriber = subscriber;
    subscriber.on('error', (error: Error) => {
      this.logger.error(`Redis subscription: ${error.message}`);
    });
    await subscriber.connect();
    subscriber.on('ready', () => {
      // Signals from other instances were missed, and with them perhaps that somebody lost
      // access. Starting over is the only state known to be right.
      this.logger.warn('Redis subscription was interrupted, reconnecting all clients');
      this.io.local.disconnectSockets(true);
    });

    this.sender = await this.createSender();
    this.io.adapter(createAdapter(this.sender, subscriber));
    this.io.use((socket, next) => {
      this.authenticate(socket as Client).then(
        (problem) => {
          next(problem ? new Error(problem) : undefined);
        },
        (error: unknown) => {
          // Too fast is nothing to log.
          if (!(error instanceof ApiError)) this.logFailure('Authentication', error);
          next(new Error(SOCKET_BUSY));
        },
      );
    });
    this.io.on('connection', (socket) => {
      this.open(socket as Client).catch((error: unknown) => {
        this.logFailure('Opening a connection', error);
        socket.disconnect(true);
      });
    });
    this.io.on('server:changed', (signal: unknown) => {
      void this.applyChange(serverSignal.parse(signal));
    });
    this.io.on('clients:restart', () => {
      this.logger.warn('Signals of another instance were lost, reconnecting all clients');
      this.io.local.disconnectSockets(true);
    });
    this.io.on('sessions:changed', (userId: unknown) => {
      void this.checkSessions(idSchema.parse(userId));
    });
    this.io.attach(this.http.httpAdapter.getHttpServer() as Parameters<Server['attach']>[0]);
    this.publisher.connect(this);
  }

  async onModuleDestroy(): Promise<void> {
    this.io.local.disconnectSockets(true);
    this.io.engine.close();
    clearTimeout(this.restart);
    // Otherwise people would seem to be there until their connections expire.
    await Promise.all(this.departures);
  }

  /** Last, because others still finish what they were telling people on other instances. */
  onApplicationShutdown(): void {
    this.subscriber?.disconnect();
    this.sender?.disconnect();
  }

  emit(rooms: Room[], event: ServerEvent, data: unknown): void {
    if (rooms.length === 0) throw new Error('An event needs somebody to go to');
    // Drops whatever the contract does not name, such as one person's own reactions.
    this.io.to(rooms).emit(event, serverEvents[event].parse(data));
  }

  async serverChanged(change: ServerChange): Promise<void> {
    this.io.serverSideEmit('server:changed', change);
    await this.applyChange(change);
  }

  async sessionsChanged(userId: string): Promise<void> {
    this.io.serverSideEmit('sessions:changed', userId);
    await this.checkSessions(userId);
  }

  /**
   * The Redis client that the adapter sends with. The adapter does not look at the result, but it
   * matters: another instance may have missed that somebody lost access. So once Redis is back,
   * the others start over with all their clients.
   */
  private async createSender(): Promise<Redis> {
    const sender = this.redis.client.duplicate();
    sender.on('error', (error: Error) => {
      this.logger.error(`Redis publishing: ${error.message}`);
    });
    const publish = sender.publish.bind(sender);
    sender.publish = async (channel: string | Buffer, message: string | Buffer) => {
      try {
        return await publish(channel, message);
      } catch (error) {
        this.logFailure('Reaching the other instances', error);
        this.restart ??= setTimeout(() => {
          this.restart = undefined;
          this.io.serverSideEmit('clients:restart');
        }, 1_000).unref();
        return 0;
      }
    };
    await sender.connect();
    return sender;
  }

  /** Returns why the connection is refused, or null. */
  private async authenticate(socket: Client): Promise<string | null> {
    const { conn } = socket;
    // One transport could otherwise carry any number of sockets.
    if (this.used.has(conn)) {
      conn.close();
      return SOCKET_BUSY;
    }
    this.used.add(conn);
    const handshake = handshakeSchema.safeParse(socket.handshake.auth);
    const auth = handshake.success && (await this.accessTokens.verify(handshake.data.token));
    if (!auth) return SOCKET_UNAUTHENTICATED;
    // Taken before anything is waited for, so that parallel attempts are counted too.
    if (!this.takePlace(auth.userId, conn)) return SOCKET_BUSY;
    await this.throttle.pace(CONNECT, auth.userId);
    if (!(await this.sessions.isLive(auth))) return SOCKET_UNAUTHENTICATED;
    socket.data = { auth, channels: new Map(), renewing: false };
    return null;
  }

  private takePlace(userId: string, conn: Client['conn']): boolean {
    const taken = this.taken.get(userId) ?? 0;
    if (conn.readyState !== 'open' || taken >= MAX_CONNECTIONS_PER_USER) return false;
    this.taken.set(userId, taken + 1);
    conn.once('close', () => {
      const left = (this.taken.get(userId) ?? 1) - 1;
      if (left > 0) this.taken.set(userId, left);
      else this.taken.delete(userId);
    });
    return true;
  }

  private async open(socket: Client): Promise<void> {
    const { auth } = socket.data;
    this.hangUpAtExpiry(socket);
    socket.on('disconnect', () => {
      clearTimeout(socket.data.expiry);
      // Without its socket the transport would stay open for nothing.
      socket.conn.close();
      const departure = this.presence
        .disconnected(socket.id)
        .catch((error: unknown) => {
          this.logFailure('Presence', error);
        })
        .finally(() => this.departures.delete(departure));
      this.departures.add(departure);
    });
    socket.on('session:refresh', (data: unknown, answer: unknown) => {
      this.renew(socket, data).then(
        (ok) => {
          if (typeof answer === 'function') (answer as (ack: Ack) => void)({ ok });
        },
        (error: unknown) => {
          this.logFailure('Renewing a connection', error);
          socket.disconnect(true);
        },
      );
    });

    socket.on('presence:idle', (data: unknown) => {
      const request = clientEvents['presence:idle'].safeParse(data);
      if (!request.success) return;
      this.setIdle(socket, request.data.idle).catch((error: unknown) => {
        // Too often is nothing to log.
        if (!(error instanceof ApiError)) this.logFailure('Presence', error);
      });
    });

    await this.turns.take([auth.userId], async () => {
      if (socket.disconnected) return;
      await socket.join(`user:${auth.userId}`);
      // Again, now that the end of the session would reach this socket.
      if (!(await this.sessions.isLive(auth))) {
        socket.disconnect(true);
        return;
      }
      await this.setAllRooms(socket);
      await this.presence.connected(auth.userId, socket.id);
      // The connection may have ended meanwhile, before presence knew it.
      if (!socket.connected) await this.presence.disconnected(socket.id);
      socket.emit('ready' satisfies ServerEvent, {});
    });
  }

  private async setIdle(socket: Client, idle: boolean): Promise<void> {
    await this.throttle.pace(IDLE, socket.data.auth.userId);
    await this.presence.setIdle(socket.id, idle);
  }

  private async renew(socket: Client, data: unknown): Promise<boolean> {
    const request = clientEvents['session:refresh'].safeParse(data);
    if (socket.data.renewing) return false;
    socket.data.renewing = true;
    try {
      await this.throttle.pace(RENEW, socket.data.auth.sessionId);
      return await this.extend(socket, request);
    } catch (error) {
      if (error instanceof ApiError) return false;
      throw error;
    } finally {
      socket.data.renewing = false;
    }
  }

  private async extend(
    socket: Client,
    request: z.ZodSafeParseResult<{ token: string }>,
  ): Promise<boolean> {
    const auth = request.success && (await this.accessTokens.verify(request.data.token));
    if (
      !auth ||
      auth.userId !== socket.data.auth.userId ||
      auth.sessionId !== socket.data.auth.sessionId ||
      !(await this.sessions.isLive(auth))
    ) {
      return false;
    }
    socket.data.auth = auth;
    this.hangUpAtExpiry(socket);
    // Every few minutes from scratch, so that no mistake or lost signal lasts longer than that.
    await this.turns.take([auth.userId], () => this.setAllRooms(socket));
    return true;
  }

  private hangUpAtExpiry(socket: Client): void {
    clearTimeout(socket.data.expiry);
    if (socket.disconnected) return;
    socket.data.expiry = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.auth.expiresAt.getTime() - Date.now()),
    ).unref();
  }

  private async applyChange({ serverId, joined, access }: ServerChange): Promise<void> {
    if (access) await this.updateRooms(serverId, joined);
    this.announce(serverId);
  }

  /** At once, but then not again for a moment: every member answers by reading the server. */
  private announce(serverId: string): void {
    if (this.announced.has(serverId)) {
      this.announced.set(serverId, true);
      return;
    }
    this.announced.set(serverId, false);
    this.io.local
      .to(`server:${serverId}`)
      .emit('server:changed' satisfies ServerEvent, { serverId });
    setTimeout(() => {
      const more = this.announced.get(serverId);
      this.announced.delete(serverId);
      if (more) this.announce(serverId);
    }, ANNOUNCE_MS).unref();
  }

  /** For the sockets on this instance. If it cannot find out who may listen, nobody does. */
  private async updateRooms(serverId: string, joined: readonly string[]): Promise<void> {
    const room = `server:${serverId}`;
    // Somebody who is connecting right now may have read their access before the change.
    const people = new Set([...this.turns.busy, ...joined]);
    for (const socket of this.socketsIn(room)) people.add(socket.data.auth.userId);
    const connected = [...people].filter((userId) => this.socketsOf(userId).length > 0);

    for (let start = 0; start < connected.length; start += BATCH) {
      const batch = connected.slice(start, start + BATCH);
      await this.turns
        .take(batch, async () => {
          const visible = await this.permissions.visibleTo(serverId, batch);
          for (const userId of batch) {
            for (const socket of this.socketsOf(userId)) {
              const removed = socket.rooms.has(room) && !visible.has(userId);
              await this.setRooms(socket, serverId, visible.get(userId) ?? null);
              // They no longer hear what the members are told.
              if (removed) socket.emit('server:changed' satisfies ServerEvent, { serverId });
            }
          }
        })
        .catch((error: unknown) => {
          this.logFailure('Updating rooms', error);
          for (const userId of batch) {
            for (const socket of this.socketsOf(userId)) socket.disconnect(true);
          }
        });
    }
  }

  private async setAllRooms(socket: Client): Promise<void> {
    const servers = await this.permissions.forEveryServer(socket.data.auth.userId);
    const visible = new Map(
      servers.map(({ access, channels }) => [
        access.serverId,
        channels.map(({ channel }) => channel.id),
      ]),
    );
    for (const serverId of new Set([...socket.data.channels.keys(), ...visible.keys()])) {
      await this.setRooms(socket, serverId, visible.get(serverId) ?? null);
    }
  }

  /** `channelIds` is null for somebody who is not a member. */
  private async setRooms(
    socket: Client,
    serverId: string,
    channelIds: readonly string[] | null,
  ): Promise<void> {
    // Joining after it left everything would keep its rooms forever.
    if (socket.disconnected) return;
    const { channels } = socket.data;
    const wanted = new Set(channelIds);
    for (const id of channels.get(serverId) ?? []) {
      if (!wanted.has(id)) await socket.leave(`channel:${id}`);
    }
    if (channelIds === null) {
      channels.delete(serverId);
      await socket.leave(`server:${serverId}`);
      return;
    }
    channels.set(serverId, wanted);
    await socket.join([`server:${serverId}`, ...[...wanted].map((id) => `channel:${id}`)]);
  }

  private async checkSessions(userId: string): Promise<void> {
    for (const socket of this.socketsOf(userId)) {
      const live = await this.sessions.isLive(socket.data.auth).catch((error: unknown) => {
        this.logFailure('Checking a session', error);
        return false;
      });
      if (!live) socket.disconnect(true);
    }
  }

  private socketsOf(userId: string): Client[] {
    return this.socketsIn(`user:${userId}`);
  }

  private socketsIn(room: string): Client[] {
    const { sockets, adapter } = this.io.of('/');
    return [...(adapter.rooms.get(room) ?? [])]
      .map((id) => sockets.get(id) as Client | undefined)
      .filter((socket) => socket !== undefined);
  }

  private logFailure(what: string, error: unknown): void {
    this.logger.error(`${what} failed`, error instanceof Error ? error.stack : String(error));
  }
}
