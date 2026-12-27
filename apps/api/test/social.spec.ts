import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type Conversation,
  conversationListSchema,
  conversationSchema,
  type Friends,
  friendsSchema,
  memberPageSchema,
  type Message,
  messagePageSchema,
  messageSchema,
  type NotificationSetting,
  type notificationPageSchema,
  type Settings,
  settingsSchema,
  unreadSchema,
  type User,
  userSchema,
} from '@eclipse/shared';
import type { Response } from 'supertest';
import type { z } from 'zod';
import { PrismaService } from '../src/database/prisma.service.js';
import { createTestApp } from './create-test-app.js';
import { Listener, until } from './listener.js';
import { idOf, PASSWORD, Person } from './person.js';
import { createServer } from './server-setup.js';

const codeOf = (response: Response) => (response.body as { error: { code: string } }).error.code;

describe('social', () => {
  let app: NestExpressApplication;
  /** Another instance: friends are rarely connected to the same one. */
  let other: NestExpressApplication;
  let prisma: PrismaService;
  const listeners: Listener[] = [];
  const join = () => new Person(app).join();
  const listen = async (person: Person, on = other) => {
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

  const friends = async (who: Person): Promise<Friends> =>
    friendsSchema.parse((await who.send('get', '/friends').expect(200)).body);
  const ask = (who: Person, whom: Person) =>
    who.send('post', '/friend-requests', { userId: idOf(whom) });
  const befriend = async (a: Person, b: Person) => {
    await ask(a, b).expect(204);
    await ask(b, a).expect(204);
  };
  const block = (who: Person, whom: Person) => who.send('put', `/blocks/${idOf(whom)}`).expect(204);
  const look = async (who: Person, whom: Person): Promise<User> =>
    userSchema.parse((await who.send('get', `/users/${idOf(whom)}`).expect(200)).body);
  const set = (who: Person, settings: Partial<Settings>) =>
    who.send('patch', '/users/me/settings', settings).expect(200);
  const direct = (who: Person, whom: Person) =>
    who.send('post', '/conversations', { type: 'DIRECT', userId: idOf(whom) });
  const group = (who: Person, ...others: Person[]) =>
    who.send('post', '/conversations', { type: 'GROUP', userIds: others.map(idOf) });
  const opened = async (request: ReturnType<typeof direct>): Promise<Conversation> =>
    conversationSchema.parse((await request.expect(200)).body);
  const conversations = async (who: Person): Promise<Conversation[]> =>
    conversationListSchema.parse((await who.send('get', '/conversations').expect(200)).body)
      .conversations;
  const send = (who: Person, placeId: string, content: string, body: object = {}) =>
    who.send('post', `/places/${placeId}/messages`, {
      clientNonce: randomUUID(),
      content,
      ...body,
    });
  const say = async (...args: Parameters<typeof send>): Promise<Message> =>
    messageSchema.parse((await send(...args).expect(201)).body);
  const unread = async (who: Person) =>
    unreadSchema.parse((await who.send('get', '/unread').expect(200)).body).places;
  const notifications = async (who: Person) =>
    (await who.send('get', '/notifications').expect(200)).body as z.infer<
      typeof notificationPageSchema
    >;

  it('remembers how somebody likes the app, and that they know it', async () => {
    const kaan = await join();
    const settings = async () =>
      settingsSchema.parse((await kaan.send('get', '/users/me/settings').expect(200)).body);
    expect(await settings()).toMatchObject({ density: 'COMFORTABLE', onboarded: false });
    await set(kaan, { density: 'COMPACT' });
    expect(await settings()).toMatchObject({ density: 'COMPACT', onboarded: false });
    await set(kaan, { onboarded: true });
    expect(await settings()).toMatchObject({ density: 'COMPACT', onboarded: true });
    await kaan.send('patch', '/users/me/settings', { density: 'TINY' }).expect(400);
  });

  describe('friends', () => {
    it('become friends by asking and accepting, by name or by ID', async () => {
      const [kaan, mira] = [await join(), await join()];
      const listener = await listen(mira);
      await kaan.send('post', '/friend-requests', { username: ` @${mira.username} ` }).expect(204);
      await listener.next('friends:changed');
      expect(await listener.next('notification:created')).toMatchObject({
        type: 'FRIEND_REQUEST',
        actor: { id: idOf(kaan) },
        read: false,
      });
      const [incoming] = (await friends(mira)).requests;
      expect(incoming).toMatchObject({ incoming: true, person: { id: idOf(kaan) } });
      expect((await friends(kaan)).requests).toMatchObject([
        { incoming: false, person: { id: idOf(mira) } },
      ]);
      expect((await look(mira, kaan)).relation).toBe('WAITING');

      // Only the one who was asked can accept.
      const path = `/friend-requests/${incoming?.id}`;
      await kaan.send('post', `${path}/accept`).expect(404);
      await (await join()).send('delete', path).expect(404);
      await mira.send('post', `${path}/accept`).expect(204);
      await mira.send('post', `${path}/accept`).expect(404);
      expect((await friends(kaan)).friends).toMatchObject([{ id: idOf(mira) }]);
      expect((await friends(mira)).requests).toEqual([]);
      expect((await notifications(kaan)).items).toMatchObject([{ type: 'FRIEND_ACCEPTED' }]);
      expect((await notifications(mira)).items).toEqual([]);

      await kaan.send('delete', `/friends/${idOf(mira)}`).expect(204);
      expect((await friends(mira)).friends).toEqual([]);
    });

    it('stay consistent when everybody asks at once', async () => {
      const [kaan, mira] = [await join(), await join()];
      const answers = await Promise.all([ask(kaan, mira), ask(mira, kaan), ask(kaan, mira)]);
      expect(answers.map(({ status }) => status)).toEqual([204, 204, 204]);
      expect(await friends(kaan)).toMatchObject({ friends: [{ id: idOf(mira) }], requests: [] });
    });

    it('declines and withdraws quietly, and stops somebody who does not take no', async () => {
      const [kaan, mira] = [await join(), await join()];
      const askAndDecline = async () => {
        const answer = await ask(kaan, mira);
        const [request] = (await friends(kaan)).requests;
        if (request) await mira.send('delete', `/friend-requests/${request.id}`).expect(204);
        return answer.status;
      };
      const statuses: number[] = [];
      for (let time = 0; time < 4; time++) statuses.push(await askAndDecline());
      expect(statuses).toEqual([204, 204, 204, 429]);
      expect((await notifications(mira)).items).toEqual([]);
    });

    it('gives one answer for nobody, no requests and a block', async () => {
      const [kaan, closed, blocker] = [await join(), await join(), await join()];
      await set(closed, { friendRequestsFrom: 'SHARED_SERVERS' });
      await block(blocker, kaan);
      const answers = await Promise.all([
        ask(kaan, closed),
        ask(kaan, blocker),
        kaan.send('post', '/friend-requests', { userId: randomUUID() }),
        kaan.send('post', '/friend-requests', { username: 'nobody.has.this' }),
        ask(kaan, kaan),
      ]);
      for (const answer of answers) {
        expect(answer.status).toBe(404);
        expect(answer.body).toEqual(answers[0].body);
      }
      const server = await createServer(app);
      await server.addMember(kaan);
      await server.addMember(closed);
      await ask(kaan, closed).expect(204);
    });
  });

  it('a block ends every contact, in both directions', async () => {
    const { owner, addMember, addChannel, invite } = await createServer(app);
    const [kaan, mira, noa] = [await addMember(), await addMember(), await addMember()];
    const room = await addChannel({ name: 'room' });
    await befriend(kaan, mira);
    await befriend(noa, kaan);
    await befriend(noa, mira);
    const { id } = await opened(direct(kaan, mira));
    const own = await say(kaan, id, 'hello');
    const waiting = await opened(group(noa, kaan));

    await block(mira, kaan);
    expect((await friends(kaan)).friends).toMatchObject([{ id: idOf(noa) }]);
    expect((await friends(mira)).blocked).toMatchObject([{ id: idOf(kaan) }]);
    expect((await friends(kaan)).blocked).toEqual([]);
    for (const [who, whom] of [
      [kaan, mira],
      [mira, kaan],
    ] as const) {
      await ask(who, whom).expect(404);
      await send(who, id, 'still here').expect(403);
      await who.send('post', `/places/${id}/typing`).expect(403);
      await group(who, whom).expect(403);
      const code = await invite();
      await who.send('post', `/invitations/${code}/send`, { userId: idOf(whom) }).expect(403);
      expect((await conversations(who))[0]).toMatchObject({ canWrite: false });
    }
    // Neither by changing something old, nor through a friend of both.
    await kaan.send('patch', `/messages/${own.id}`, { content: 'read this' }).expect(403);
    await kaan.send('put', `/messages/${own.id}/reactions/${encodeURIComponent('👋')}`).expect(403);
    await group(noa, kaan, mira).expect(403);
    await noa.send('put', `/conversations/${waiting.id}/members/${idOf(mira)}`).expect(403);
    // They still share a server, but a mention does not get through.
    const mention = await say(kaan, room.id, `@${mira.username} @${owner.username}`);
    // Whoever writes it does not learn that. It reads like any other mention.
    expect(new Set(mention.mentions.map((person) => person.id))).toEqual(
      new Set([idOf(owner), idOf(mira)]),
    );
    expect(await unread(mira)).toEqual([]);
    const answer = await say(mira, room.id, 'something');
    await say(kaan, room.id, 'an answer', { replyToId: answer.id });
    expect((await notifications(mira)).items.map(({ actor }) => actor?.id)).not.toContain(
      idOf(kaan),
    );
    // Who was blocked is not told, and sees nothing private.
    const seen = await look(kaan, mira);
    expect(seen).toMatchObject({ relation: 'NONE', canMessage: false, presence: 'OFFLINE' });

    const found = await kaan.send('get', `/users/search?q=${mira.username}`).expect(200);
    expect((found.body as { people: unknown[] }).people).toHaveLength(1);

    // Both can still read what they had, and delete their own.
    await kaan.send('get', `/places/${id}/messages`).expect(200);
    await kaan.send('delete', `/messages/${own.id}`).expect(204);
    await mira.send('delete', `/blocks/${idOf(kaan)}`).expect(204);
    await say(kaan, id, 'hello again');
    expect((await friends(kaan)).friends).toHaveLength(1);
  });

  it('a block is told to nobody, unless they lose something they had', async () => {
    const [kaan, mira] = [await join(), await join()];
    const listener = await listen(kaan);
    await block(mira, kaan);
    await mira.send('delete', `/blocks/${idOf(kaan)}`).expect(204);
    // An event that comes for sure, after any that the block could have caused.
    await set(kaan, { notificationSounds: false });
    await listener.next('settings:changed');
    expect(listener.news).toEqual([]);

    // Somebody who hides cannot be found out by blocking them.
    await set(mira, { profileVisibleTo: 'NOBODY' });
    await kaan.send('put', `/blocks/${idOf(mira)}`).expect(404);
    await kaan.send('put', `/blocks/${randomUUID()}`).expect(404);
  });

  it('somebody blocked cannot call for attention in a group both are in', async () => {
    const [kaan, mira, noa] = [await join(), await join(), await join()];
    await befriend(noa, kaan);
    await befriend(noa, mira);
    const { id } = await opened(group(noa, kaan, mira));
    await block(mira, kaan);
    await mira.send('post', `/conversations/${id}/hide`).expect(204);
    await say(kaan, id, 'can you see me');
    expect(await unread(mira)).toEqual([]);
    expect(await conversations(mira)).toEqual([]);
    await say(noa, id, 'I can');
    expect(await unread(mira)).toMatchObject([{ placeId: id, mentions: 1 }]);
    expect(await conversations(mira)).toHaveLength(1);
  });

  describe('profiles and presence', () => {
    it('show only what the person wants this viewer to see', async () => {
      const [kaan, mira] = [await join(), await join()];
      await kaan
        .send('patch', '/users/me/profile', { bio: 'moon', customStatus: 'away' })
        .expect(200);
      expect(await look(mira, kaan)).toMatchObject({ bio: 'moon', customStatus: 'away' });
      await set(kaan, { profileVisibleTo: 'FRIENDS' });
      await mira.send('get', `/users/${idOf(kaan)}`).expect(404);
      const { addMember } = await createServer(app);
      await addMember(kaan);
      await addMember(mira);
      expect(await look(mira, kaan)).toMatchObject({ bio: null, customStatus: null });
      await befriend(kaan, mira);
      expect(await look(mira, kaan)).toMatchObject({ bio: 'moon', relation: 'FRIEND' });
      await mira.send('get', `/users/${randomUUID()}`).expect(404);
    });

    it('and profile stay hidden in the list of a server as well', async () => {
      const server = await createServer(app);
      const mira = await server.addMember();
      await mira.send('patch', '/users/me/profile', { bio: 'Hi', customStatus: 'Out' }).expect(200);
      await listen(mira);
      const seenBy = async (who: Person) => {
        const answer = await who.send('get', `${server.path}/members`).expect(200);
        const { items } = memberPageSchema.parse(answer.body);
        const { presence, bio, customStatus } =
          items.find(({ userId }) => userId === idOf(mira)) ?? {};
        return [presence, bio, customStatus];
      };
      expect(await seenBy(server.owner)).toEqual(['ONLINE', 'Hi', 'Out']);
      await set(mira, { presenceVisibleTo: 'FRIENDS', profileVisibleTo: 'FRIENDS' });
      expect(await seenBy(server.owner)).toEqual(['OFFLINE', null, null]);
      expect(await seenBy(mira)).toEqual(['ONLINE', 'Hi', 'Out']);
      await befriend(mira, server.owner);
      expect(await seenBy(server.owner)).toEqual(['ONLINE', 'Hi', 'Out']);
      await set(mira, { chosenPresence: 'INVISIBLE' });
      expect(await seenBy(server.owner)).toEqual(['OFFLINE', 'Hi', 'Out']);
      await block(mira, server.owner);
      expect(await seenBy(server.owner)).toEqual(['OFFLINE', null, null]);
    });

    it('is told to friends as it changes, over all devices and instances', async () => {
      const [kaan, mira, stranger] = [await join(), await join(), await join()];
      await befriend(kaan, mira);
      const watching = await listen(mira);
      const unrelated = await listen(stranger);
      const seen = async () => (await friends(mira)).friends[0]?.presence;
      expect(await seen()).toBe('OFFLINE');

      const laptop = await listen(kaan, app);
      const change = { userId: idOf(kaan) };
      const next = async () => {
        for (;;) {
          const event = await watching.next('presence:changed');
          if (event.userId === idOf(kaan)) return event;
        }
      };
      expect(await next()).toEqual({ ...change, presence: 'ONLINE' });
      const phone = await listen(kaan, other);
      laptop.socket.emit('presence:idle', { idle: true });
      // The other device is still in use.
      phone.socket.emit('presence:idle', { idle: true });
      expect(await next()).toEqual({ ...change, presence: 'IDLE' });
      phone.socket.emit('presence:idle', { idle: false });
      expect(await next()).toEqual({ ...change, presence: 'ONLINE' });
      await set(kaan, { chosenPresence: 'DND' });
      expect(await next()).toEqual({ ...change, presence: 'DND' });
      await set(kaan, { chosenPresence: 'INVISIBLE' });
      expect(await next()).toEqual({ ...change, presence: 'OFFLINE' });
      expect(await seen()).toBe('OFFLINE');
      expect(JSON.stringify((await mira.send('get', '/friends')).body)).not.toContain('INVISIBLE');
      await set(kaan, { chosenPresence: 'ONLINE' });
      expect(await next()).toEqual({ ...change, presence: 'ONLINE' });
      await set(kaan, { presenceVisibleTo: 'NOBODY' });
      expect(await seen()).toBe('OFFLINE');
      await set(kaan, { presenceVisibleTo: 'FRIENDS' });
      expect(await seen()).toBe('ONLINE');

      laptop.socket.disconnect();
      phone.socket.disconnect();
      expect(await next()).toEqual({ ...change, presence: 'OFFLINE' });
      expect(unrelated.all('presence:changed').map(({ userId }) => userId)).not.toContain(
        idOf(kaan),
      );
    }, 20_000);

    it('ends with the truth when everything changes at once', async () => {
      const [kaan, mira] = [await join(), await join()];
      await befriend(kaan, mira);
      const watching = await listen(mira);
      await listen(kaan, app);
      for (let round = 0; round < 5; round++) {
        await Promise.all([
          set(kaan, { chosenPresence: 'DND' }),
          listen(kaan, app),
          listen(kaan, other),
        ]);
        await Promise.all([set(kaan, { chosenPresence: 'INVISIBLE' }), listen(kaan, other)]);
        await until(
          () =>
            watching
              .all('presence:changed')
              .filter(({ userId }) => userId === idOf(kaan))
              .at(-1)?.presence === 'OFFLINE',
        );
      }
    }, 20_000);

    it('finds people somebody already has something to do with', async () => {
      const [kaan, mira, stranger] = [await join(), await join(), await join()];
      const find = async (q: string) =>
        (
          (await kaan.send('get', `/users/search?q=${encodeURIComponent(q)}`).expect(200)).body as {
            people: { id: string }[];
          }
        ).people.map(({ id }) => id);
      await befriend(kaan, mira);
      expect(await find(mira.username)).toEqual([idOf(mira)]);
      expect(await find(stranger.username)).toEqual([]);
      expect(await find('%')).toEqual([]);
      expect(await find(`' OR 1=1 --`)).toEqual([]);
      await block(kaan, mira);
      expect(await find(mira.username)).toEqual([]);
    });
  });

  describe('conversations', () => {
    it('of two exist once, and reach both on every instance', async () => {
      const [kaan, mira, outsider] = [await join(), await join(), await join()];
      await direct(kaan, mira).expect(403);
      await befriend(kaan, mira);
      const both = await Promise.all([opened(direct(kaan, mira)), opened(direct(mira, kaan))]);
      expect(both[0].id).toBe(both[1].id);
      const { id } = both[0];
      const listener = await listen(mira);
      const elsewhere = await listen(outsider);

      const sent = await say(kaan, id, 'psst');
      expect(sent).toMatchObject({ placeId: id, serverId: null });
      expect(await listener.next('message:created')).toMatchObject({ content: 'psst' });
      await kaan.send('post', `/places/${id}/typing`).expect(204);
      expect(await listener.next('typing:started')).toMatchObject({ userId: idOf(kaan) });
      await mira
        .send('put', `/messages/${sent.id}/reactions/${encodeURIComponent('👋')}`)
        .expect(204);
      expect(await listener.next('reaction:added')).toMatchObject({ placeId: id });
      expect(await unread(mira)).toMatchObject([{ placeId: id, serverId: null, mentions: 1 }]);
      expect((await notifications(mira)).items.map(({ type }) => type)).not.toContain('MENTION');
      await mira.send('put', `/places/${id}/read`, { messageId: sent.id }).expect(204);
      expect(await unread(mira)).toEqual([]);
      await mira.send('put', `/messages/${sent.id}/pin`).expect(204);
      const pins = await kaan.send('get', `/places/${id}/pins`).expect(200);
      expect((pins.body as { messages: Message[] }).messages).toHaveLength(1);

      const found = await mira.send('get', `/conversations/${id}/search?q=psst`).expect(200);
      expect((found.body as { items: Message[] }).items).toMatchObject([{ id: sent.id }]);
      await mira.send('delete', `/messages/${sent.id}`).expect(403);

      for (const [method, path, body] of [
        ['get', `/conversations/${id}`],
        ['patch', `/conversations/${id}`, { name: 'x' }],
        ['post', `/conversations/${id}/hide`],
        ['get', `/conversations/${id}/search?q=psst`],
        ['put', `/conversations/${id}/members/${idOf(outsider)}`],
        ['delete', `/conversations/${id}/members/${idOf(kaan)}`],
        ['get', `/places/${id}/messages`],
        ['post', `/places/${id}/messages`, { clientNonce: randomUUID(), content: 'x' }],
        ['get', `/places/${id}/pins`],
        ['put', `/places/${id}/read`, { messageId: sent.id }],
        ['post', `/places/${id}/typing`],
        ['patch', `/messages/${sent.id}`, { content: 'x' }],
        ['delete', `/messages/${sent.id}`],
        ['put', `/messages/${sent.id}/reactions/${encodeURIComponent('👋')}`],
        ['put', `/messages/${sent.id}/pin`],
        ['put', '/notification-settings', { kind: 'CONVERSATION', targetId: id, level: 'NONE' }],
      ] as const) {
        const { status } = await outsider.send(method, path, body);
        expect([method, path, status]).toEqual([method, path, 404]);
      }
      expect(elsewhere.news).toEqual([]);
      // Two people stay two people.
      await kaan.send('put', `/conversations/${id}/members/${idOf(outsider)}`).expect(403);
      await kaan.send('delete', `/conversations/${id}/members/${idOf(mira)}`).expect(403);
    });

    it('follow the privacy of the other person, who can always answer', async () => {
      const [kaan, mira] = [await join(), await join()];
      // Opened in advance, for the day when it would no longer be allowed.
      const early = await join();
      await set(kaan, { directMessagesFrom: 'EVERYONE' });
      const waiting = await opened(direct(early, kaan));
      await set(kaan, { directMessagesFrom: 'NOBODY' });
      await send(early, waiting.id, 'surprise').expect(403);
      expect((await look(early, kaan)).canMessage).toBe(false);
      await set(mira, { directMessagesFrom: 'EVERYONE' });
      await direct(mira, kaan).expect(403);
      const { id } = await opened(direct(kaan, mira));
      // Nothing to see before something is written.
      expect(await conversations(mira)).toEqual([]);
      await say(kaan, id, 'hi');
      expect(await conversations(mira)).toMatchObject([{ id, canWrite: true }]);
      await say(mira, id, 'hello');
      expect((await look(mira, kaan)).canMessage).toBe(true);

      await mira.send('post', `/conversations/${id}/hide`).expect(204);
      expect(await conversations(mira)).toEqual([]);
      await say(kaan, id, 'are you there');
      expect(await conversations(mira)).toHaveLength(1);

      await kaan.send('post', '/auth/deactivate', { currentPassword: PASSWORD }).expect(204);
      await send(mira, id, 'too late').expect(403);
    });

    it('of a group are only for those who are in it now', async () => {
      const [owner, kaan, mira, stranger] = await Promise.all([join(), join(), join(), join()]);
      await befriend(owner, kaan);
      await befriend(owner, mira);
      await group(owner, kaan, stranger).expect(403);
      await owner
        .send('post', '/conversations', {
          type: 'GROUP',
          userIds: Array.from({ length: 10 }, () => randomUUID()),
        })
        .expect(400);
      const { id } = await opened(group(owner, kaan));
      const listener = await listen(kaan);
      await say(owner, id, 'one');
      await listener.next('message:created');

      const members = `/conversations/${id}/members`;
      await kaan.send('put', `${members}/${idOf(mira)}`).expect(403);
      await owner.send('put', `${members}/${idOf(mira)}`).expect(204);
      await kaan.send('delete', `${members}/${idOf(mira)}`).expect(403);
      // What was written before somebody came is there, but not new to them.
      expect(await unread(mira)).toEqual([]);
      await kaan.send('patch', `/conversations/${id}`, { name: 'Moon' }).expect(200);
      expect((await conversations(mira))[0]).toMatchObject({ name: 'Moon', type: 'GROUP' });

      await owner.send('delete', `${members}/${idOf(kaan)}`).expect(204);
      await mira.send('put', `${members}/${idOf(kaan)}`).expect(403);
      await until(() => listener.all('conversation:changed').length > 0);
      await say(owner, id, 'without Kaan');
      await kaan.send('get', `/places/${id}/messages`).expect(404);
      await send(kaan, id, 'hey').expect(404);
      expect(listener.all('message:created')).toEqual([]);

      // The owner goes, and somebody else takes over. The last one takes everything along.
      await owner.send('delete', `${members}/${idOf(owner)}`).expect(204);
      expect((await conversations(mira))[0]).toMatchObject({ ownerId: idOf(mira) });
      const [message] = messagePageSchema.parse(
        (await mira.send('get', `/places/${id}/messages`).expect(200)).body,
      ).items;
      await mira.send('delete', `${members}/${idOf(mira)}`).expect(204);
      expect(await prisma.message.findUnique({ where: { id: message?.id ?? '' } })).toBeNull();
    });

    it('lose somebody who deletes their account', async () => {
      const [kaan, mira] = [await join(), await join()];
      await befriend(kaan, mira);
      const { id } = await opened(group(kaan, mira));
      const pair = await opened(direct(kaan, mira));
      await say(kaan, pair.id, 'bye');
      // Alone in a group: it goes along, with everything in it.
      const alone = await opened(group(kaan, mira));
      await mira.send('delete', `/conversations/${alone.id}/members/${idOf(mira)}`).expect(204);
      const last = await say(kaan, alone.id, 'only me');
      const listener = await listen(mira);
      await kaan.send('post', '/auth/delete-account', { currentPassword: PASSWORD }).expect(204);
      await listener.next('friends:changed');
      expect(await prisma.message.findUnique({ where: { id: last.id } })).toBeNull();
      const left = await conversations(mira);
      expect(left.find((entry) => entry.id === id)).toMatchObject({
        ownerId: idOf(mira),
        members: [{ id: idOf(mira) }],
      });
      expect(left.find((entry) => entry.id === pair.id)).toMatchObject({ canWrite: false });
      expect((await friends(mira)).friends).toEqual([]);
    });
  });

  describe('notifications', () => {
    it('come for mentions and answers, unless somebody wants none', async () => {
      const { owner, id: serverId, path, addMember, addChannel } = await createServer(app);
      const kaan = await addMember();
      const room = await addChannel({ name: 'room' });
      const listener = await listen(kaan);
      const level = (kind: NotificationSetting['kind'], targetId: string, value: string | null) =>
        kaan.send('put', '/notification-settings', { kind, targetId, level: value }).expect(204);
      const mention = `hi @${kaan.username}`;

      const first = await say(owner, room.id, mention);
      expect(await listener.next('notification:created')).toMatchObject({
        type: 'MENTION',
        server: { id: serverId },
        channel: { id: room.id, name: 'room' },
        message: { id: first.id, excerpt: mention },
      });
      const own = await say(kaan, room.id, 'yes?');
      await say(owner, room.id, 'nothing', { replyToId: own.id });
      expect((await notifications(kaan)).items.map(({ type }) => type)).toEqual([
        'REPLY',
        'MENTION',
      ]);
      // Nobody hears about what they do themselves.
      await say(kaan, room.id, mention, { replyToId: own.id });
      expect((await notifications(kaan)).unread).toBe(2);

      await level('SERVER', serverId, 'NONE');
      await say(owner, room.id, mention);
      expect((await notifications(kaan)).unread).toBe(2);
      await level('CHANNEL', room.id, 'MENTIONS');
      await say(owner, room.id, mention);
      expect((await notifications(kaan)).unread).toBe(3);
      await level('CHANNEL', room.id, null);
      const settings = await kaan.send('get', '/notification-settings').expect(200);
      expect(settings.body).toEqual({
        settings: [{ kind: 'SERVER', targetId: serverId, level: 'NONE' }],
      });

      const { items } = await notifications(kaan);
      await kaan.send('put', '/notifications/read', { notificationId: items[1]?.id }).expect(204);
      expect(await notifications(kaan)).toMatchObject({
        unread: 1,
        items: [{ read: false }, { read: true }, { read: true }],
      });
      // They go with the message, and with the right to see it.
      await owner.send('delete', `/messages/${first.id}`).expect(204);
      expect((await notifications(kaan)).items).toHaveLength(2);
      await owner.send('delete', `${path}/members/${idOf(kaan)}`).expect(204);
      // All that is left says that they were removed.
      expect(await notifications(kaan)).toMatchObject({
        unread: 1,
        items: [{ type: 'MODERATION', moderation: 'MEMBER_KICKED' }],
      });
      await kaan
        .send('put', '/notification-settings', { kind: 'CHANNEL', targetId: room.id, level: 'ALL' })
        .expect(404);
      await owner
        .send('put', '/notification-settings', {
          kind: 'CONVERSATION',
          targetId: room.id,
          level: 'ALL',
        })
        .expect(404);
    });

    it('carry an invitation to somebody who takes messages from the sender', async () => {
      const { owner, invite, path } = await createServer(app);
      const [kaan, stranger] = [await join(), await join()];
      await befriend(owner, kaan);
      const code = await invite();
      const deliver = (who: Person, whom: Person) =>
        who.send('post', `/invitations/${code}/send`, { userId: idOf(whom) });
      await deliver(owner, stranger).expect(403);
      await deliver(stranger, kaan).expect(404);
      await Promise.all([deliver(owner, kaan).expect(204), deliver(owner, kaan).expect(204)]);
      const invitations = async () =>
        (await notifications(kaan)).items.filter(({ type }) => type === 'SERVER_INVITATION');
      expect(await invitations()).toMatchObject([{ invitationCode: code }]);
      await kaan.send('post', `/invitations/${code}/accept`).expect(200);

      const listed = await owner.send('get', `${path}/invitations`).expect(200);
      const [invitation] = (listed.body as { invitations: { id: string }[] }).invitations;
      await owner.send('delete', `${path}/invitations/${invitation?.id}`).expect(204);
      expect(await invitations()).toMatchObject([{ invitationCode: null }]);
      // As if it had been made in the same moment as the block.
      await block(kaan, owner);
      await prisma.notification.create({
        data: { type: 'SERVER_INVITATION', userId: idOf(kaan), actorId: idOf(owner) },
      });
      expect(await notifications(kaan)).toMatchObject({ items: [], unread: 0 });
      expect(codeOf(await deliver(owner, kaan).expect(404))).toBe('INVITATION_INVALID');
    });
  });
});
