import { setTimeout as sleep } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type ServerEvent, type ServerEventData, serverEvents } from '@eclipse/shared';
import { io, type Socket } from 'socket.io-client';
import type { Person } from './person.js';

type Options = Parameters<typeof io>[1];

/** A live connection that remembers what it received. */
export class Listener {
  readonly events: { name: string; data: unknown }[] = [];
  readonly socket: Socket;

  constructor(app: NestExpressApplication, token: string | undefined, options: Options = {}) {
    const { port } = app.getHttpServer().address() as { port: number };
    this.socket = io(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      auth: { token },
      ...options,
    });
    this.socket.onAny((name: string, data: unknown) => this.events.push({ name, data }));
  }

  static async of(app: NestExpressApplication, person: Person): Promise<Listener> {
    const listener = new Listener(app, person.tokens?.accessToken);
    await listener.next('ready');
    return listener;
  }

  /** Everything but the presence of people, which comes at any time. */
  get news(): string[] {
    return this.events.map(({ name }) => name).filter((name) => name !== 'presence:changed');
  }

  all<Event extends ServerEvent>(name: Event): ServerEventData<Event>[] {
    return this.events
      .filter((event) => event.name === name)
      .map(({ data }) => serverEvents[name].parse(data) as ServerEventData<Event>);
  }

  /** Waits for an event of this kind that has not been taken before. */
  async next<Event extends ServerEvent>(name: Event): Promise<ServerEventData<Event>> {
    await until(() => this.events.some((event) => event.name === name), `no ${name} arrived`);
    const index = this.events.findIndex((event) => event.name === name);
    const [event] = this.events.splice(index, 1);
    return serverEvents[name].parse(event?.data) as ServerEventData<Event>;
  }

  async closed(): Promise<void> {
    await until(() => !this.socket.connected, 'the connection is still open');
  }
}

export async function until(
  condition: () => boolean | Promise<boolean>,
  problem = 'it did not happen',
): Promise<void> {
  for (let attempt = 0; attempt < 250; attempt++) {
    if (await condition()) return;
    await sleep(20);
  }
  throw new Error(`Waited 5 seconds: ${problem}`);
}
