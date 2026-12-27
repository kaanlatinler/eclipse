import { createHash, randomUUID } from 'node:crypto';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type Attachment,
  attachmentSchema,
  type Channel,
  type Message,
  type MessagePage,
  messagePageSchema,
  messageSchema,
  searchResultSchema,
  serverEvents,
  SOCKET_BUSY,
  type UnreadPlace,
  unreadSchema,
  uploadSchema,
} from '@eclipse/shared';
import type { Redis } from 'ioredis';
import type { Response } from 'supertest';
import { AccessTokenService } from '../src/auth/access-token.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { FilesCleanupService } from '../src/files/files-cleanup.service.js';
import { RemovalService } from '../src/removal/removal.service.js';
import { StorageService } from '../src/files/storage.service.js';
import { LinkPreviewsService } from '../src/messaging/link-previews.service.js';
import { RealtimeGateway } from '../src/realtime/realtime.gateway.js';
import { createTestApp } from './create-test-app.js';
import { Listener, until } from './listener.js';
import { idOf, PASSWORD, Person } from './person.js';
import { createServer } from './server-setup.js';

const codeOf = (response: Response) => (response.body as { error: { code: string } }).error.code;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('messaging', () => {
  let app: NestExpressApplication;
  /** A second instance of the API, to show that nothing depends on being on the same one. */
  let other: NestExpressApplication;
  let prisma: PrismaService;
  const listeners: Listener[] = [];
  const join = () => new Person(app).join();
  const listen = async (person: Person, on = app) => {
    const listener = await Listener.of(on, person);
    listeners.push(listener);
    return listener;
  };

  beforeAll(async () => {
    app = await createTestApp();
    other = await createTestApp();
    await app.listen(0, '127.0.0.1');
    await other.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });
  afterEach(() => {
    for (const { socket } of listeners.splice(0)) socket.disconnect();
  });
  afterAll(async () => {
    await app.close();
    await other.close();
  });

  const send = (who: Person, channel: Channel, body: object | string) =>
    who.send('post', `/places/${channel.id}/messages`, {
      clientNonce: randomUUID(),
      ...(typeof body === 'string' ? { content: body } : body),
    });
  const say = async (who: Person, channel: Channel, body: object | string): Promise<Message> =>
    messageSchema.parse((await send(who, channel, body).expect(201)).body);
  const page = async (who: Person, channel: Channel, query = ''): Promise<MessagePage> =>
    messagePageSchema.parse(
      (await who.send('get', `/places/${channel.id}/messages${query}`).expect(200)).body,
    );
  const unread = async (who: Person): Promise<UnreadPlace[]> =>
    unreadSchema.parse((await who.send('get', '/unread').expect(200)).body).places;

  /** A server with two members and a text channel. */
  async function setup() {
    const server = await createServer(app);
    const kaan = await server.addMember();
    const mira = await server.addMember();
    const room = await server.addChannel({ name: 'room' });
    return { ...server, kaan, mira, room };
  }
  /** A channel that only the owner sees. */
  async function hidden(server: Awaited<ReturnType<typeof setup>>) {
    const channel = await server.addChannel({ name: 'secret' });
    await server
      .setOverrides(channel, [
        { roleId: server.memberRole.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
      ])
      .expect(200);
    return channel;
  }

  describe('live connection', () => {
    it('needs a valid token, a live session and an allowed origin', async () => {
      const kaan = await join();
      const refused = async (token: string | undefined, options = {}) => {
        const listener = new Listener(app, token, options);
        const failure = new Promise<string>((done) => {
          listener.socket.on('connect_error', ({ message }) => {
            done(message);
          });
        });
        const message = await failure;
        expect(listener.news).toEqual([]);
        return message;
      };
      expect(await refused(undefined)).toBe('UNAUTHENTICATED');
      expect(await refused('nonsense')).toBe('UNAUTHENTICATED');
      expect(await refused(kaan.tokens?.refreshToken)).toBe('UNAUTHENTICATED');
      const token = kaan.tokens?.accessToken;
      await refused(token, { extraHeaders: { Origin: 'https://evil.example' } });
      await kaan.send('post', '/auth/logout').expect(204);
      expect(await refused(token)).toBe('UNAUTHENTICATED');
    });

    it('ends with the session, on every instance', async () => {
      const kaan = await join();
      const first = await listen(kaan);
      const phone = new Person(app);
      Object.assign(phone, { email: kaan.email });
      await phone.signIn();
      const second = await listen(phone, other);

      await kaan.send('delete', '/auth/sessions').expect(204);
      await second.closed();
      expect(first.socket.connected).toBe(true);
      const body = { currentPassword: PASSWORD };
      await kaan.send('post', '/auth/deactivate', body).expect(204);
      await first.closed();
    });

    it('lasts as long as its token, and only the same session can extend it', async () => {
      const [kaan, mira] = [await join(), await join()];
      const listener = await listen(kaan);
      const renew = async (token: unknown) =>
        ((await listener.socket.emitWithAck('session:refresh', { token })) as { ok: boolean }).ok;
      expect(await renew(kaan.tokens?.accessToken)).toBe(true);
      expect(await renew(mira.tokens?.accessToken)).toBe(false);
      expect(await renew({ $gt: '' })).toBe(false);

      const tokens = app.get(AccessTokenService);
      const verify = tokens.verify.bind(tokens);
      tokens.verify = async (token) => {
        const auth = await verify(token);
        return auth && { ...auth, expiresAt: new Date(Date.now() + 100) };
      };
      try {
        expect(await renew(kaan.tokens?.accessToken)).toBe(true);
      } finally {
        tokens.verify = verify;
      }
      await listener.closed();
    });

    it('limits connections, however they are opened', async () => {
      const kaan = await join();
      const token = kaan.tokens?.accessToken;
      const many = Array.from({ length: 30 }, () => new Listener(app, token));
      listeners.push(...many);
      const states = await Promise.all(
        many.map(
          ({ socket }) =>
            new Promise<string>((done) => {
              socket.once('connect', () => {
                done('connected');
              });
              socket.once('connect_error', ({ message }) => {
                done(message);
              });
            }),
        ),
      );
      expect(states.filter((state) => state === 'connected')).toHaveLength(20);
      expect(states.filter((state) => state === SOCKET_BUSY)).toHaveLength(10);

      // Places become free again.
      for (const { socket } of many) socket.disconnect();
      await until(async () => {
        const next = new Listener(app, token);
        listeners.push(next);
        return new Promise<boolean>((done) => {
          next.socket.once('connect', () => {
            done(true);
          });
          next.socket.once('connect_error', () => {
            done(false);
          });
        });
      });
    });

    it('allows one socket per transport, and ends the transport with it', async () => {
      const kaan = await join();
      const { port } = app.getHttpServer().address() as AddressInfo;
      const raw = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
      const received: string[] = [];
      raw.addEventListener('message', ({ data }) => received.push(String(data)));
      await until(() => received.length > 0);
      for (let i = 0; i < 50; i++)
        raw.send(`40${JSON.stringify(kaan.tokens && { token: kaan.tokens.accessToken })}`);
      await until(() => raw.readyState === WebSocket.CLOSED);
      expect(received.filter((packet) => packet.startsWith('40')).length).toBeLessThan(2);
    });

    it('survives losing Redis, and then lets nobody keep what they lost', async () => {
      const { owner, kaan, path } = await setup();
      const listener = await listen(kaan, other);
      const { sender } = app.get<unknown, { sender: Redis }>(RealtimeGateway);
      sender.disconnect();
      await owner.send('delete', `${path}/members/${idOf(kaan)}`).expect(204);
      await sender.connect();
      await listener.closed();
    });

    it('works out the rooms again whenever it is extended', async () => {
      const { owner, kaan, id, room } = await setup();
      const listener = await listen(kaan);
      // Behind the back of the application, like a signal that got lost.
      await prisma.serverMember.delete({
        where: { serverId_userId: { serverId: id, userId: idOf(kaan) } },
      });
      await listener.socket.emitWithAck('session:refresh', { token: kaan.tokens?.accessToken });
      await say(owner, room, 'private');
      await listener.socket.emitWithAck('session:refresh', {});
      expect(listener.all('message:created')).toEqual([]);
    });

    it('is not flooded by somebody who changes something again and again', async () => {
      const { kaan, mira, path } = await setup();
      const listener = await listen(mira);
      const before = Date.now();
      const answers = await Promise.all(
        Array.from({ length: 100 }, (_, i) =>
          kaan.send('patch', `${path}/members/${idOf(kaan)}`, { nickname: `K${i}` }),
        ),
      );
      const counts = Map.groupBy(answers, ({ status }) => status);
      expect([...counts.keys()].sort()).toEqual([204, 429]);
      const seconds = (Date.now() - before) / 1000;
      expect(listener.all('server:changed').length).toBeLessThanOrEqual(seconds + 2);
    });

    it('ignores every other event, so nobody can ask for a room', async () => {
      const server = await setup();
      const outsider = await join();
      const listener = await listen(outsider);
      for (const name of ['join', 'subscribe', 'message:created', 'server:changed']) {
        listener.socket.emit(name, `channel:${server.room.id}`, { serverId: server.id });
      }
      await listener.socket.emitWithAck('session:refresh', {});
      await say(server.owner, server.room, 'private');
      await say(server.owner, server.room, 'still private');
      expect(listener.news).toEqual([]);
    });
  });

  describe('sending', () => {
    it('reaches the members who can see the channel, on every instance', async () => {
      const server = await setup();
      const { owner, kaan, mira, room } = server;
      const [near, far, outside] = await Promise.all([
        listen(kaan),
        listen(mira, other),
        listen(await join()),
      ]);
      const message = await say(owner, room, 'Merhaba **dünya** <b>x</b>');
      expect(message).toMatchObject({
        placeId: room.id,
        content: 'Merhaba **dünya** <b>x</b>',
        author: { id: idOf(owner), username: owner.username },
        editedAt: null,
        reactions: [],
      });
      const shared = serverEvents['message:created'].parse(message);
      expect(shared).not.toHaveProperty('reactions');
      expect(await near.next('message:created')).toEqual(shared);
      expect(await far.next('message:created')).toEqual(shared);

      const secret = await hidden(server);
      await say(owner, secret, 'only for me');
      await say(owner, room, 'for all');
      expect((await near.next('message:created')).content).toBe('for all');
      expect((await far.next('message:created')).content).toBe('for all');
      expect(outside.news).toEqual([]);
    });

    it('stops the moment somebody loses access, and starts when they gain it', async () => {
      const server = await setup();
      const { owner, path, kaan, mira, room, memberRole, setOverrides } = server;
      const [a, b] = [await listen(kaan), await listen(mira, other)];
      const hide = (effect: 'DENY' | null) =>
        setOverrides(room, [{ roleId: memberRole.id, permission: 'VIEW_CHANNEL', effect }]).expect(
          200,
        );

      await hide('DENY');
      await Promise.all([a.next('server:changed'), b.next('server:changed')]);
      await say(owner, room, 'hidden');
      await hide(null);
      await Promise.all([a.next('server:changed'), b.next('server:changed')]);
      await say(owner, room, 'back');
      expect((await a.next('message:created')).content).toBe('back');
      expect((await b.next('message:created')).content).toBe('back');

      await owner.send('delete', `${path}/members/${idOf(mira)}`).expect(204);
      await b.next('server:changed');
      await say(owner, room, 'without Mira');
      expect((await a.next('message:created')).content).toBe('without Mira');
      // That they were removed, and nothing that was said since.
      expect(b.news).toEqual(['notification:created']);

      const newcomer = await join();
      const c = await listen(newcomer, other);
      await server.addMember(newcomer);
      await c.next('server:changed');
      await say(owner, room, 'welcome');
      expect((await c.next('message:created')).content).toBe('welcome');

      await owner.send('delete', `/channels/${room.id}`).expect(204);
      await owner.send('post', `${path}/delete`, { currentPassword: PASSWORD }).expect(204);
      await a.next('server:changed');
    });

    it('stores a repeated message once, also when both arrive together', async () => {
      const { owner, room, kaan } = await setup();
      const listener = await listen(kaan);
      const body = { clientNonce: randomUUID(), content: 'once' };
      const answers = await Promise.all([1, 2, 3, 4].map(() => send(owner, room, body)));
      expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([201]));
      expect(new Set(answers.map((answer) => (answer.body as Message).id)).size).toBe(1);
      expect((await page(owner, room)).items).toHaveLength(1);
      await say(owner, room, 'after');
      await listener.next('message:created');
      expect((await listener.next('message:created')).content).toBe('after');

      // Somebody else's nonce means nothing to me.
      expect((await say(kaan, room, body)).author.id).toBe(idOf(kaan));
    });

    it('refuses somebody who lost access while the message waited', async () => {
      const { owner, kaan, room, path } = await setup();
      const waiting = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${room.id}, 1))`;
        const answer = send(kaan, room, 'too late').then((response) => response);
        await until(async () => {
          const [locks] = await prisma.$queryRaw<{ count: bigint }[]>`
            SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
          return Number(locks?.count) > 0;
        });
        await owner.send('delete', `${path}/members/${idOf(kaan)}`).expect(204);
        return { answer };
      });
      expect((await waiting.answer).status).toBe(404);
      expect((await page(owner, room)).items).toEqual([]);
    });

    it('refuses what is empty, too long or cannot be shown', async () => {
      const { owner, room } = await setup();
      for (const content of ['', ' \n ', 'x'.repeat(4001), 'a\0b', 'a\u0007b']) {
        await send(owner, room, content).expect(400);
      }
      await send(owner, room, { clientNonce: 'x', content: 'a' }).expect(400);
      expect((await say(owner, room, ' a\r\nb\t ')).content).toBe('a\nb');
    });

    it('follows the permissions of the channel', async () => {
      const server = await setup();
      const { owner, kaan, room, memberRole, setOverrides, addChannel, view } = server;
      await setOverrides(room, [
        { roleId: memberRole.id, permission: 'SEND_MESSAGES', effect: 'DENY' },
      ]).expect(200);
      const message = await say(owner, room, 'read only');
      await send(kaan, room, 'no').expect(403);
      await kaan.send('post', `/places/${room.id}/typing`).expect(403);
      await kaan
        .send('put', `/messages/${message.id}/reactions/${encodeURIComponent('👍')}`)
        .expect(403);
      await kaan.send('patch', `/messages/${message.id}`, { content: 'mine' }).expect(403);
      await kaan.send('delete', `/messages/${message.id}`).expect(403);
      await kaan.send('put', `/messages/${message.id}/pin`).expect(403);

      const news = await addChannel({ type: 'ANNOUNCEMENT', name: 'news' });
      await send(kaan, news, 'no').expect(403);
      await say(owner, news, 'hello');
      const voice = (await view()).channels.find(({ type }) => type === 'VOICE') as Channel;
      await send(owner, voice, 'no').expect(403);
    });

    it('slows somebody down who floods', async () => {
      const { kaan, room } = await setup();
      const statuses: number[] = [];
      for (let i = 0; i < 14; i++) statuses.push((await send(kaan, room, `${i}`)).status);
      expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
      expect(statuses).toContain(429);
    });
  });

  it('tells outsiders nothing', async () => {
    const server = await setup();
    const { owner, kaan } = server;
    const secret = await hidden(server);
    const message = await say(owner, secret, 'secret');
    const outsider = await join();
    const heart = encodeURIComponent('❤️');
    for (const who of [kaan, outsider]) {
      const calls: [Parameters<Person['send']>[0], string, object?][] = [
        ['get', `/places/${secret.id}/messages`],
        ['post', `/places/${secret.id}/messages`, { clientNonce: randomUUID(), content: 'x' }],
        ['get', `/places/${secret.id}/pins`],
        ['put', `/places/${secret.id}/read`, { messageId: message.id }],
        ['post', `/places/${secret.id}/typing`],
        ['get', `/servers/${server.id}/search?q=secret&channelId=${secret.id}`],
        ['patch', `/messages/${message.id}`, { content: 'x' }],
        ['delete', `/messages/${message.id}`],
        ['put', `/messages/${message.id}/reactions/${heart}`],
        ['delete', `/messages/${message.id}/reactions/${heart}`],
        ['put', `/messages/${message.id}/pin`],
        ['delete', `/messages/${message.id}/pin`],
      ];
      for (const [method, path, body] of calls) {
        const { status } = await who.send(method, path, body);
        expect([method, path, status]).toEqual([method, path, 404]);
      }
    }
    await outsider.send('get', `/servers/${server.id}/search?q=secret`).expect(404);
    expect(await unread(kaan)).toEqual([]);
    expect((await page(owner, secret)).items.map(({ content }) => content)).toEqual(['secret']);
  });

  it('pages through history in both directions', async () => {
    const { owner, room } = await setup();
    const channelId = room.id;
    await prisma.message.createMany({
      data: Array.from({ length: 25 }, (_, i) => ({
        scope: 'CHANNEL' as const,
        channelId,
        authorId: idOf(owner),
        clientNonce: randomUUID(),
        content: `${i}`,
      })),
    });
    const numbers = ({ items }: MessagePage) => items.map(({ content }) => Number(content));
    const range = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => from + i);

    const last = await page(owner, room, '?limit=10');
    expect(numbers(last)).toEqual(range(15, 25));
    expect(last.newer).toBeNull();
    const middle = await page(owner, room, `?limit=10&before=${last.older}`);
    expect(numbers(middle)).toEqual(range(5, 15));
    const first = await page(owner, room, `?limit=10&before=${middle.older}`);
    expect(numbers(first)).toEqual(range(0, 5));
    expect(first.older).toBeNull();
    const again = await page(owner, room, `?limit=10&after=${first.newer}`);
    expect(numbers(again)).toEqual(range(5, 15));
    const around = await page(owner, room, `?limit=6&around=${middle.items[5]?.id}`);
    expect(numbers(around)).toEqual(range(8, 14));
    expect(around.older).toBe(around.items[0]?.id);
    await owner
      .send('get', `/places/${channelId}/messages?before=${last.older}&after=${last.older}`)
      .expect(400);
  });

  it('edits and deletes, and leaves nothing of a deleted message behind', async () => {
    const server = await setup();
    const { owner, id, kaan, mira, room } = server;
    const listener = await listen(mira);
    const message = await say(kaan, room, `first @${mira.username}`);
    const answer = await say(mira, room, { content: 'reply', replyToId: message.id });
    expect(answer.replyTo).toMatchObject({ id: message.id, content: message.content });

    const edited = await kaan
      .send('patch', `/messages/${message.id}`, { content: 'second' })
      .expect(200);
    expect(edited.body).toMatchObject({ content: 'second', mentions: [] });
    expect((edited.body as Message).editedAt).not.toBeNull();
    expect(await listener.next('message:updated')).toMatchObject({ content: 'second' });
    await owner.send('patch', `/messages/${message.id}`, { content: 'mine' }).expect(403);
    await kaan.send('patch', `/messages/${message.id}`, { content: ' ' }).expect(400);

    await owner.send('put', `/messages/${message.id}/pin`).expect(204);
    await owner.send('delete', `/messages/${message.id}`).expect(204);
    expect(await listener.next('message:deleted')).toEqual({
      placeId: room.id,
      messageId: message.id,
    });
    const { items } = await page(mira, room);
    expect(items.map(({ content }) => content)).toEqual(['reply']);
    expect(items[0]?.replyTo).toEqual({ id: message.id, author: null, content: '' });
    const stored = await prisma.message.findUniqueOrThrow({
      where: { id: message.id },
      include: { pin: true, mentions: true },
    });
    expect(stored).toMatchObject({ content: '', pin: null, mentions: [] });
    const log = await prisma.moderationLog.findFirstOrThrow({
      where: { serverId: id, action: 'MESSAGE_REMOVED' },
    });
    expect(log).toMatchObject({ actorId: idOf(owner), targetUserId: idOf(kaan), details: null });

    await kaan.send('delete', `/messages/${message.id}`).expect(404);
    await kaan.send('patch', `/messages/${message.id}`, { content: 'x' }).expect(404);
    expect(codeOf(await send(mira, room, { content: 'x', replyToId: message.id }))).toBe(
      'OUT_OF_DATE',
    );
    // An answer cannot quote what is said in another channel.
    const secret = await say(owner, await hidden(server), 'secret');
    await send(mira, room, { content: 'x', replyToId: secret.id }).expect(409);
  });

  it('counts reactions, and shows each person their own', async () => {
    const { kaan, mira, room } = await setup();
    const message = await say(kaan, room, 'react');
    const listener = await listen(mira);
    const react = (who: Person, emoji: string, method: 'put' | 'delete' = 'put') =>
      who.send(method, `/messages/${message.id}/reactions/${encodeURIComponent(emoji)}`);
    await react(kaan, '👍🏽').expect(204);
    await react(kaan, '👍🏽').expect(204);
    await react(mira, '👍🏽').expect(204);
    await react(mira, '🇹🇷').expect(204);
    await react(mira, '🇹🇷', 'delete').expect(204);
    for (const wrong of ['a', '👍👍', '1', '<b>', ' ']) await react(mira, wrong).expect(400);
    const [seen] = (await page(kaan, room)).items;
    expect(seen?.reactions).toEqual([{ emoji: '👍🏽', count: 2, mine: true }]);
    expect(listener.all('reaction:added')).toHaveLength(3);
    expect(await listener.next('reaction:removed')).toMatchObject({ emoji: '🇹🇷' });
  });

  it('pins, for those who may', async () => {
    const { owner, kaan, room } = await setup();
    const [a, b] = [await say(kaan, room, 'a'), await say(kaan, room, 'b')];
    for (const { id } of [a, b, a]) await owner.send('put', `/messages/${id}/pin`).expect(204);
    const pins = async () =>
      (
        (await kaan.send('get', `/places/${room.id}/pins`).expect(200)).body as {
          messages: Message[];
        }
      ).messages.map(({ content }) => content);
    expect(await pins()).toEqual(['b', 'a']);
    await owner.send('delete', `/messages/${b.id}/pin`).expect(204);
    expect(await pins()).toEqual(['a']);
    expect((await page(kaan, room)).items.map(({ pinned }) => pinned)).toEqual([true, false]);
  });

  it('knows what is unread and who was meant', async () => {
    const server = await setup();
    const { owner, kaan, mira, room, addMember } = server;
    await say(owner, room, 'plain');
    const mention = await say(
      owner,
      room,
      `hi @${kaan.username.toUpperCase()}. mail me@${mira.username} @nobody`,
    );
    expect(mention.mentions.map(({ id }) => id)).toEqual([idOf(kaan)]);
    expect((await say(kaan, room, '@everyone')).mentionsEveryone).toBe(false);
    expect((await say(owner, room, '@everyone')).mentionsEveryone).toBe(true);
    const entry = {
      serverId: server.id,
      placeId: room.id,
      readUpTo: expect.any(String) as string,
    };
    expect(await unread(kaan)).toEqual([{ ...entry, mentions: 2 }]);
    expect(await unread(mira)).toEqual([{ ...entry, mentions: 1 }]);
    // History from before somebody joined is not new to them.
    expect(await unread(await addMember())).toEqual([]);

    const listener = await listen(kaan);
    const [first, , , last] = (await page(kaan, room)).items;
    const read = (messageId = '') =>
      kaan.send('put', `/places/${room.id}/read`, { messageId }).expect(204);
    await read(last?.id);
    await read(first?.id);
    expect(await unread(kaan)).toEqual([]);
    expect(listener.all('read:updated')).toEqual([{ placeId: room.id, messageId: last?.id }]);
    await kaan.send('put', `/places/${room.id}/read`, { messageId: randomUUID() }).expect(404);

    // Somebody who cannot see the channel is not named, or they would learn of it.
    const secret = await hidden(server);
    expect((await say(owner, secret, `@${kaan.username}`)).mentions).toEqual([]);
  });

  it('shows who is typing by the name they have here', async () => {
    const { path, kaan, mira, room } = await setup();
    const listener = await listen(mira);
    await kaan.send('patch', `${path}/members/${idOf(kaan)}`, { nickname: 'Captain' }).expect(204);
    await kaan.send('post', `/places/${room.id}/typing`).expect(204);
    expect(await listener.next('typing:started')).toEqual({
      placeId: room.id,
      userId: idOf(kaan),
      name: 'Captain',
    });
    expect((await say(kaan, room, 'x')).author.name).toBe('Captain');
  });

  it('searches only what the person can see', async () => {
    const server = await setup();
    const { owner, kaan, room, path } = server;
    const secret = await hidden(server);
    await say(owner, secret, 'the eclipse begins at noon');
    const visible = await say(owner, room, 'An Eclipse is coming');
    const deleted = await say(owner, room, 'eclipse deleted');
    await owner.send('delete', `/messages/${deleted.id}`).expect(204);
    const search = async (who: Person, query: string) =>
      searchResultSchema.parse((await who.send('get', `${path}/search?${query}`).expect(200)).body)
        .items;
    expect((await search(kaan, 'q=eclipse')).map(({ id }) => id)).toEqual([visible.id]);
    expect(await search(owner, 'q=eclipse')).toHaveLength(2);
    expect(await search(owner, `q=eclipse&channelId=${secret.id}`)).toHaveLength(1);
    expect(await search(owner, `q=${encodeURIComponent(`') | !( & :* "`)}`)).toEqual([]);
    // Everything without a word would be almost everything.
    expect(await search(owner, 'q=-nothing')).toEqual([]);
    await kaan.send('get', `${path}/search?q=a`).expect(400);
  });

  it('runs two searches of one person at a time', async () => {
    const { owner, kaan, room, path } = await setup();
    await say(owner, room, 'eclipse');
    const search = (who: Person) => who.send('get', `${path}/search?q=eclipse`);
    await prisma.$transaction(async (tx) => {
      for (const slot of [8, 9]) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${idOf(kaan)}, ${slot}::int))`;
      }
      await search(kaan).expect(429);
      await search(owner).expect(200);
    });
    await search(kaan).expect(200);
  });

  describe('files', () => {
    const declare = (who: Person, name: string, size: number) =>
      who.send('post', '/files', { name, size });
    const put = async (who: Person, name: string, content: Buffer | string) => {
      const answer = await declare(who, name, Buffer.byteLength(content)).expect(201);
      const upload = uploadSchema.parse(answer.body);
      const store = (body: Buffer | string, headers = upload.headers) =>
        fetch(upload.url, { method: 'PUT', body: new Uint8Array(Buffer.from(body)), headers });
      expect((await store(content)).status).toBe(200);
      return { ...upload, store };
    };
    const complete = (who: Person, id: string) => who.send('post', `/files/${id}/complete`);
    const upload = async (who: Person, name = 'dot.png', content: Buffer | string = PNG) => {
      const { id } = await put(who, name, content);
      return attachmentSchema.parse((await complete(who, id).expect(200)).body);
    };
    const urlOf = async (who: Person, file: Attachment) =>
      ((await who.send('get', `/files/${file.id}/url`).expect(200)).body as { url: string }).url;

    it('sends a file to those who can see the message, as a download', async () => {
      const server = await setup();
      const { owner, kaan, room } = server;
      const file = await upload(owner, 'gün “batımı”.png');
      // Not even the owner can fetch it before it is part of a message.
      await owner.send('get', `/files/${file.id}/url`).expect(404);
      const message = await say(owner, room, { attachmentIds: [file.id] });
      expect(message).toMatchObject({ content: '', attachments: [file] });

      const response = await fetch(await urlOf(kaan, file));
      expect(Buffer.from(await response.arrayBuffer()).equals(PNG)).toBe(true);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(response.headers.get('content-disposition')).toMatch(/^attachment; .*g%C3%BCn/);
      await (await join()).send('get', `/files/${file.id}/url`).expect(404);

      const secret = await say(owner, await hidden(server), {
        attachmentIds: [(await upload(owner)).id],
      });
      const [inside] = secret.attachments;
      await kaan.send('get', `/files/${inside?.id}/url`).expect(404);

      const url = await urlOf(kaan, file);
      await owner.send('delete', `/messages/${message.id}`).expect(204);
      expect((await fetch(url)).status).toBe(404);
      await complete(owner, file.id).expect(404);
    });

    it('refuses other types, sizes and disguises', async () => {
      const kaan = await join();
      const names = [
        'run.exe',
        'page.html',
        'x.svg',
        'x.png.js',
        'png',
        '../a.png',
        'a\u202egnp.png',
      ];
      for (const name of names) await declare(kaan, name, 5).expect(400);
      expect(codeOf(await declare(kaan, 'a.png', 26 * 1024 * 1024).expect(413))).toBe(
        'FILE_TOO_LARGE',
      );
      const { id } = await put(kaan, 'fake.png', '<script>alert(1)</script>');
      expect(codeOf(await complete(kaan, id).expect(422))).toBe('FILE_REJECTED');
      await complete(kaan, id).expect(404);

      const missing = uploadSchema.parse((await declare(kaan, 'a.png', 5).expect(201)).body);
      expect(codeOf(await complete(kaan, missing.id).expect(422))).toBe('FILE_REJECTED');
    });

    it('keeps what was checked, even if the upload URL is used again', async () => {
      const { kaan, room } = await setup();
      const { id, store } = await put(kaan, 'dot.png', PNG);
      const file = attachmentSchema.parse((await complete(kaan, id).expect(200)).body);
      const evil = Buffer.alloc(PNG.length, 'x');
      expect((await store(evil)).status).toBe(200);
      await complete(kaan, id).expect(200);
      await say(kaan, room, { attachmentIds: [id] });
      const response = await fetch(await urlOf(kaan, file));
      expect(Buffer.from(await response.arrayBuffer()).equals(PNG)).toBe(true);
    });

    it('attaches only own, finished files, and each of them once', async () => {
      const { kaan, mira, room, memberRole, setOverrides } = await setup();
      const file = await upload(kaan);
      await complete(mira, file.id).expect(404);
      await mira.send('delete', `/files/${file.id}`).expect(404);
      await send(mira, room, { attachmentIds: [file.id] }).expect(422);
      const pending = uploadSchema.parse((await declare(kaan, 'a.png', 5).expect(201)).body);
      await send(kaan, room, { attachmentIds: [pending.id] }).expect(422);

      const both = await Promise.all([
        send(kaan, room, { attachmentIds: [file.id] }),
        send(kaan, room, { attachmentIds: [file.id] }),
      ]);
      expect(both.map(({ status }) => status).sort()).toEqual([201, 422]);
      await kaan.send('delete', `/files/${file.id}`).expect(404);

      const unsent = await upload(kaan);
      await setOverrides(room, [
        { roleId: memberRole.id, permission: 'ATTACH_FILES', effect: 'DENY' },
      ]).expect(200);
      await send(kaan, room, { attachmentIds: [unsent.id] }).expect(403);
      await kaan.send('delete', `/files/${unsent.id}`).expect(204);
    });

    it('stops at the quota', async () => {
      const kaan = await join();
      await prisma.storedFile.create({
        data: {
          ownerId: idOf(kaan),
          purpose: 'ATTACHMENT',
          storageKey: `test/${randomUUID()}`,
          originalName: 'big.zip',
          mimeType: 'application/zip',
          sizeBytes: 1024 * 1024 * 1024 - 10,
        },
      });
      expect(codeOf(await declare(kaan, 'a.png', 11).expect(409))).toBe('STORAGE_FULL');
      await declare(kaan, 'a.png', 10).expect(201);
    });

    it('counts a file until its upload URL has ended, even if it was taken back', async () => {
      const kaan = await join();
      const { id, store } = await put(kaan, 'dot.png', PNG);
      await prisma.storedFile.update({
        where: { id },
        data: { sizeBytes: 1024 * 1024 * 1024 - 5 },
      });
      await kaan.send('delete', `/files/${id}`).expect(204);
      await kaan.send('delete', `/files/${id}`).expect(404);
      expect((await store(PNG)).status).toBe(200);
      expect(codeOf(await declare(kaan, 'a.png', 10).expect(409))).toBe('STORAGE_FULL');

      const { storageKey } = await prisma.storedFile.update({
        where: { id },
        data: { createdAt: new Date(Date.now() - 17 * 60 * 1000) },
      });
      const storage = app.get(StorageService);
      expect((await storage.peek(storageKey, 8)).size).toBe(PNG.length);
      await app.get(FilesCleanupService).run();
      await expect(storage.peek(storageKey, 8)).rejects.toThrow();
      await declare(kaan, 'a.png', 10).expect(201);
    });

    it('cleans up what was never sent, and what lost its channel', async () => {
      const { owner, kaan, room } = await setup();
      const [unsent, lost, fresh] = [await upload(kaan), await upload(kaan), await upload(kaan)];
      await say(kaan, room, { attachmentIds: [lost.id] });
      const url = await urlOf(owner, lost);
      await owner.send('delete', `/channels/${room.id}`).expect(204);
      await prisma.storedFile.updateMany({
        where: { id: { in: [unsent.id, lost.id] } },
        data: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
      });
      await app.get(RemovalService).run();
      await app.get(FilesCleanupService).run();
      const left = await prisma.storedFile.findMany({ where: { ownerId: idOf(kaan) } });
      expect(left.map(({ id }) => id)).toEqual([fresh.id]);
      expect((await fetch(url)).status).toBe(404);
    });
  });

  describe('link previews', () => {
    let web: HttpServer;
    let address: string;
    let hits: string[];

    beforeAll(async () => {
      web = createHttpServer(({ url }, response) => {
        hits.push(url ?? '');
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(`<head><title>Plain</title>
          <meta property="og:title" content="Sun &amp; moon ${url}"></head><body>`);
      });
      await new Promise<void>((done) => web.listen(0, '127.0.0.1', done));
      address = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
    });
    beforeEach(() => {
      hits = [];
    });
    afterAll(() => web.close());

    it('arrive after the message, once per page', async () => {
      const { kaan, mira, room } = await setup();
      const previews = app.get(LinkPreviewsService);
      const { rules } = previews;
      previews.rules = { ...rules, allowsPort: () => true, allowsAddress: () => true };
      try {
        const listener = await listen(mira);
        const page = `${address}/${randomUUID()}`;
        await say(kaan, room, `look (${page}).`);
        expect((await listener.next('message:updated')).linkPreviews).toEqual([
          {
            url: page,
            title: `Sun & moon ${new URL(page).pathname}`,
            description: null,
            siteName: null,
          },
        ]);
        await say(kaan, room, page);
        await listener.next('message:updated');
        expect(hits).toHaveLength(1);

        // The address is forgotten with the last message that has it.
        const { items } = messagePageSchema.parse(
          (await kaan.send('get', `/places/${room.id}/messages`).expect(200)).body,
        );
        for (const { id } of items) await kaan.send('delete', `/messages/${id}`).expect(204);
        const stored = { where: { url: page } };
        expect(await prisma.linkPreview.count(stored)).toBe(1);
        await prisma.linkPreview.updateMany({ ...stored, data: { fetchedAt: new Date(0) } });
        await previews.forgetUnused();
        expect(await prisma.linkPreview.count(stored)).toBe(0);
      } finally {
        previews.rules = rules;
      }
    });

    it('never touch the network of the server', async () => {
      const { kaan, room } = await setup();
      const message = await say(kaan, room, `${address}/${randomUUID()}`);
      const urlHash = createHash('sha256').update(message.content).digest();
      await until(async () => (await prisma.linkPreview.count({ where: { urlHash } })) === 1);
      // Nor is the address kept.
      expect(await prisma.linkPreview.findUnique({ where: { urlHash } })).toMatchObject({
        url: '',
      });
      expect(hits).toEqual([]);
    });
  });
});
