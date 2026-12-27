import {
  Inject,
  Injectable,
  Logger,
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
import { PermissionService } from '../permissions/permission.service.js';
import { RedisService } from '../redis/redis.service.js';
import { type RealtimeConnections, RealtimePublisher, type Room } from './realtime.publisher.js';
import { Turns } from './turns.js';

const MAX_CONNECTIONS_PER_USER = 20;
/** People whose rooms are worked out together after a change. */
const BATCH = 200;

interface SocketData {
  auth: VerifiedAuth;
  expiry?: NodeJS.Timeout;
  /** The channel rooms this socket is in, by server. */
  channels: Map<string, Set<string>>;
}
type Client = Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, SocketData>;
type Ack = z.infer<typeof ackSchema>;

const handshakeSchema = z.object({ token: z.string().max(2048) });
const serverSignal = z.object({ serverId: idSchema, joined: z.array(idSchema) });

/**
 * The Socket.IO server. It only sends: everything a person does goes through the HTTP API. The
 * server alone puts sockets into rooms, and a room holds exactly the people who may see what is
 * sent there. Each instance looks after its own sockets, and Redis connects the instances.
 */
@Injectable()
export class RealtimeGateway implements RealtimeConnections, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly turns = new Turns();
  private readonly io: Server;
  private subscriber?: Redis;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly http: HttpAdapterHost,
    private readonly redis: RedisService,
    private readonly accessTokens: AccessTokenService,
    private readonly sessions: SessionService,
    private readonly permissions: PermissionService,
    private readonly publisher: RealtimePublisher,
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

    this.io.adapter(createAdapter(this.redis.client, subscriber));
    this.io.use((socket, next) => {
      this.authenticate(socket as Client).then(
        (accepted) => {
          next(accepted ? undefined : new Error(SOCKET_UNAUTHENTICATED));
        },
        (error: unknown) => {
          this.logFailure('Authentication', error);
          next(new Error('UNAVAILABLE'));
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
      const { serverId, joined } = serverSignal.parse(signal);
      void this.updateRooms(serverId, joined);
    });
    this.io.on('sessions:changed', (userId: unknown) => {
      void this.checkSessions(idSchema.parse(userId));
    });
    this.io.attach(this.http.httpAdapter.getHttpServer() as Parameters<Server['attach']>[0]);
    this.publisher.connect(this);
  }

  onModuleDestroy(): void {
    this.io.local.disconnectSockets(true);
    this.io.engine.close();
    this.subscriber?.disconnect();
  }

  emit(room: Room, event: ServerEvent, data: unknown): void {
    // Drops whatever the contract does not name, such as one person's own reactions.
    this.io.to(room).emit(event, serverEvents[event].parse(data));
  }

  async serverChanged(serverId: string, joined: readonly string[]): Promise<void> {
    this.io.serverSideEmit('server:changed', { serverId, joined });
    await this.updateRooms(serverId, joined);
  }

  async sessionsChanged(userId: string): Promise<void> {
    this.io.serverSideEmit('sessions:changed', userId);
    await this.checkSessions(userId);
  }

  private async authenticate(socket: Client): Promise<boolean> {
    const handshake = handshakeSchema.safeParse(socket.handshake.auth);
    const auth = handshake.success && (await this.accessTokens.verify(handshake.data.token));
    if (!auth || !(await this.sessions.isLive(auth))) return false;
    if (this.socketsOf(auth.userId).length >= MAX_CONNECTIONS_PER_USER) return false;
    socket.data = { auth, channels: new Map() };
    return true;
  }

  private async open(socket: Client): Promise<void> {
    const { auth } = socket.data;
    this.hangUpAtExpiry(socket);
    socket.on('disconnect', () => {
      clearTimeout(socket.data.expiry);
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

    await this.turns.take([auth.userId], async () => {
      if (socket.disconnected) return;
      await socket.join(`user:${auth.userId}`);
      // Again, now that the end of the session would reach this socket.
      if (!(await this.sessions.isLive(auth))) {
        socket.disconnect(true);
        return;
      }
      for (const { access, channels } of await this.permissions.forEveryServer(auth.userId)) {
        await this.setRooms(
          socket,
          access.serverId,
          channels.map(({ channel }) => channel.id),
        );
      }
      socket.emit('ready' satisfies ServerEvent, {});
    });
  }

  private async renew(socket: Client, data: unknown): Promise<boolean> {
    const request = clientEvents['session:refresh'].safeParse(data);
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
              const concerned = socket.rooms.has(room) || visible.has(userId);
              await this.setRooms(socket, serverId, visible.get(userId) ?? null);
              if (concerned) socket.emit('server:changed' satisfies ServerEvent, { serverId });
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
