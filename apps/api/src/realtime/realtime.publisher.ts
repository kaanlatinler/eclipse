import { Injectable } from '@nestjs/common';
import type { ServerEvent, ServerEventData } from '@eclipse/shared';

export type Room = `channel:${string}` | `server:${string}` | `user:${string}`;

export interface ServerChange {
  serverId: string;
  /** People who were not members before, and so are not listening yet. */
  joined: readonly string[];
  /** Whether it can change who sees what. */
  access: boolean;
}

/** What the live connections can do. The gateway provides it once it is running. */
export interface RealtimeConnections {
  emit(rooms: Room[], event: ServerEvent, data: unknown): void;
  /** Works out again who may listen to what in a server, and then tells its members. */
  serverChanged(change: ServerChange): Promise<void>;
  /** Hangs up on every device whose session has ended. */
  sessionsChanged(userId: string): Promise<void>;
}

/** Hears about every change that can end somebody's access. Must not throw. */
export interface AccessListener {
  serverChanged(serverId: string): Promise<void>;
  conversationChanged(conversationId: string): Promise<void>;
  sessionsChanged(userId: string): Promise<void>;
}

/**
 * How the rest of the application reaches connected clients. Call it only after the transaction
 * has committed: it announces what is stored, and never something that may still be undone.
 */
@Injectable()
export class RealtimePublisher {
  private connections?: RealtimeConnections;
  private readonly listeners: AccessListener[] = [];

  connect(connections: RealtimeConnections): void {
    this.connections = connections;
  }

  onAccessChange(listener: AccessListener): void {
    this.listeners.push(listener);
  }

  toChannel<Event extends ServerEvent>(
    channelId: string,
    event: Event,
    data: ServerEventData<Event>,
  ): void {
    this.connections?.emit([`channel:${channelId}`], event, data);
  }

  /** Every device of each of these people. */
  toUsers<Event extends ServerEvent>(
    userIds: Iterable<string>,
    event: Event,
    data: ServerEventData<Event>,
  ): void {
    const rooms = Array.from(userIds, (userId): Room => `user:${userId}`);
    // Without a room it would go to everybody.
    if (rooms.length > 0) this.connections?.emit(rooms, event, data);
  }

  async serverChanged(
    serverId: string,
    { joined = [], access = true }: Partial<Omit<ServerChange, 'serverId'>> = {},
  ): Promise<void> {
    await Promise.all([
      this.connections?.serverChanged({ serverId, joined, access }),
      ...(access ? this.listeners.map((listener) => listener.serverChanged(serverId)) : []),
    ]);
  }

  /** Its members, or whether the two in it may have contact. */
  async conversationChanged(userIds: Iterable<string>, conversationId: string): Promise<void> {
    this.toUsers(userIds, 'conversation:changed', { conversationId });
    await Promise.all(
      this.listeners.map((listener) => listener.conversationChanged(conversationId)),
    );
  }

  async sessionsChanged(userId: string): Promise<void> {
    await Promise.all([
      this.connections?.sessionsChanged(userId),
      ...this.listeners.map((listener) => listener.sessionsChanged(userId)),
    ]);
  }
}
