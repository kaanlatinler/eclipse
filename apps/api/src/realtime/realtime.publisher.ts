import { Injectable } from '@nestjs/common';
import type { ServerEvent, ServerEventData } from '@eclipse/shared';

export type Room = `channel:${string}` | `server:${string}` | `user:${string}`;

/** What the live connections can do. The gateway provides it once it is running. */
export interface RealtimeConnections {
  emit(room: Room, event: ServerEvent, data: unknown): void;
  /** Works out again who may listen to what in a server, and then tells its members. */
  serverChanged(serverId: string, joined: readonly string[]): Promise<void>;
  /** Hangs up on every device whose session has ended. */
  sessionsChanged(userId: string): Promise<void>;
}

/**
 * How the rest of the application reaches connected clients. Call it only after the transaction
 * has committed: it announces what is stored, and never something that may still be undone.
 */
@Injectable()
export class RealtimePublisher {
  private connections?: RealtimeConnections;

  connect(connections: RealtimeConnections): void {
    this.connections = connections;
  }

  toChannel<Event extends ServerEvent>(
    channelId: string,
    event: Event,
    data: ServerEventData<Event>,
  ): void {
    this.connections?.emit(`channel:${channelId}`, event, data);
  }

  toUser<Event extends ServerEvent>(
    userId: string,
    event: Event,
    data: ServerEventData<Event>,
  ): void {
    this.connections?.emit(`user:${userId}`, event, data);
  }

  /** `joined` names people who were not members before, and so are not listening yet. */
  async serverChanged(serverId: string, joined: readonly string[] = []): Promise<void> {
    await this.connections?.serverChanged(serverId, joined);
  }

  async sessionsChanged(userId: string): Promise<void> {
    await this.connections?.sessionsChanged(userId);
  }
}
