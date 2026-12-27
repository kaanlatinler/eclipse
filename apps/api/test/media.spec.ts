import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type Call,
  type Channel,
  type Conversation,
  type VoiceMember,
  type VoiceTicket,
  voiceTicketSchema,
} from '@eclipse/shared';
import {
  AudioFrame,
  AudioSource,
  dispose,
  LocalAudioTrack,
  LocalVideoTrack,
  Room,
  TrackPublishOptions,
  TrackSource,
  VideoSource,
} from '@livekit/rtc-node';
import { AccessToken } from 'livekit-server-sdk';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { RoomStore } from '../src/media/room-store.service.js';
import { RoomsService } from '../src/media/rooms.service.js';
import { RedisService } from '../src/redis/redis.service.js';
import { createTestApp } from './create-test-app.js';
import { Listener } from './listener.js';
import { idOf, PASSWORD, Person } from './person.js';
import { createServer } from './server-setup.js';

/** With real participants, on the local LiveKit. */

const QUIET = { muted: false, deafened: false };
let app: NestExpressApplication;
const rooms: Room[] = [];
const listeners: Listener[] = [];
const join = () => new Person(app).join();

beforeAll(async () => {
  app = await createTestApp();
  await app.listen(0, '127.0.0.1');
});
afterEach(async () => {
  for (const listener of listeners.splice(0)) listener.socket.disconnect();
  await Promise.all(rooms.splice(0).map((room) => room.disconnect()));
});
afterAll(async () => {
  await dispose();
  await app.close();
});

/**
 * LiveKit takes up to three seconds to be asked, because its webhook does not reach this test. The
 * steps are long enough not to run into the limits for reading.
 */
async function eventually(condition: () => boolean | Promise<boolean>, what: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await condition()) return;
    await sleep(250);
  }
  throw new Error(`Waited 10 seconds: ${what}`);
}

async function listen(person: Person): Promise<Listener> {
  const listener = await Listener.of(app, person);
  listeners.push(listener);
  return listener;
}

const ask = (person: Person, path: string, state = QUIET) => person.send('post', path, state);
async function ticket(person: Person, path: string, state = QUIET): Promise<VoiceTicket> {
  return voiceTicketSchema.parse((await ask(person, path, state).expect(200)).body);
}
async function connect({ url, token }: VoiceTicket): Promise<Room> {
  const room = new Room();
  await room.connect(url, token, { autoSubscribe: true, dynacast: false });
  rooms.push(room);
  return room;
}
const enter = async (person: Person, path: string) => connect(await ticket(person, path));

async function speak(room: Room, source = TrackSource.SOURCE_MICROPHONE): Promise<void> {
  const audio = new AudioSource(48_000, 1);
  const track = LocalAudioTrack.createAudioTrack('voice', audio);
  const options = new TrackPublishOptions();
  options.source = source;
  await room.localParticipant?.publishTrack(track, options);
  await audio.captureFrame(new AudioFrame(new Int16Array(480), 48_000, 1, 480));
}
async function show(room: Room, source: TrackSource): Promise<void> {
  const track = LocalVideoTrack.createVideoTrack('picture', new VideoSource(64, 64));
  const options = new TrackPublishOptions();
  options.source = source;
  await room.localParticipant?.publishTrack(track, options);
}
/** Whether what one sends arrives at the other. */
const hears = (room: Room, person: Person) =>
  [...room.remoteParticipants.values()].some(
    ({ identity, trackPublications }) =>
      identity.startsWith(idOf(person)) &&
      [...trackPublications.values()].some(({ subscribed }) => subscribed),
  );

describe('voice channels', () => {
  const inside = async (person: Person, serverId: string): Promise<VoiceMember[]> => {
    const response = await person.send('get', `/servers/${serverId}/voice`).expect(200);
    const { channels } = response.body as { channels: { members: VoiceMember[] }[] };
    return channels.flatMap((c) => c.members);
  };
  /** What the webhook of LiveKit brings about. It does not know the port of this test. */
  const look = ({ id }: Channel) => app.get(RoomStore).lookAt(`channel:${id}`);
  /** LiveKit itself may take a moment to notice, so one look may be too early. */
  const isEmpty = (person: Person, serverId: string, channel: Channel) =>
    eventually(async () => {
      await look(channel);
      await sleep(400);
      return (await inside(person, serverId)).length === 0;
    }, 'somebody is still listed');
  async function voiceServer(body: object = {}) {
    const server = await createServer(app);
    const channel: Channel = await server.addChannel({ type: 'VOICE', name: 'lounge', ...body });
    return { ...server, channel, voice: `/channels/${channel.id}/voice` };
  }

  it('takes somebody out who is suspended, for good', async () => {
    const { owner, id, addMember, voice, channel } = await voiceServer();
    const [target, admin] = [await addMember(), await join()];
    await app
      .get(PrismaService)
      .user.update({ where: { id: idOf(admin) }, data: { platformRole: 'ADMIN' } });
    const room = await enter(target, voice);
    await look(channel);
    await eventually(async () => (await inside(owner, id)).length === 1, 'nobody is listed');
    await admin
      .send('post', `/admin/users/${idOf(target)}/suspend`, {
        reason: 'Threats',
        currentPassword: PASSWORD,
      })
      .expect(204);
    await eventually(() => !room.isConnected, 'they are still in the room');
    await isEmpty(owner, id, channel);
  });

  it('tells what it found even if the instance stops meanwhile', async () => {
    const { owner, id, addMember, voice, channel } = await voiceServer();
    const news = await listen(await addMember());
    const other = await createTestApp();
    await enter(owner, voice);
    await other.get(RoomsService).serverChanged(id);
    await other.close();
    expect((await news.next('voice:changed')).channelId).toBe(channel.id);
  });

  it('connects people, carries their sound and tells the others who is there', async () => {
    const { owner, id, addMember, voice, channel } = await voiceServer();
    const [ada, ben, watcher] = [owner, await addMember(), await addMember()];
    const news = await listen(watcher);
    const one = await enter(ada, voice);
    const two = await enter(ben, voice);
    await speak(one);
    await eventually(() => hears(two, ada), 'Ben does not hear Ada');
    await eventually(async () => (await inside(watcher, id)).length === 2, 'not both are listed');
    expect((await news.next('voice:changed')).channelId).toBe(channel.id);

    await show(two, TrackSource.SOURCE_SCREENSHARE);
    await ben.send('put', '/voice/state', { muted: true, deafened: true }).expect(204);
    await eventually(async () => {
      const found = (await inside(watcher, id)).find((member) => member.id === idOf(ben));
      return found?.muted === true && found.deafened;
    }, 'the others do not see that Ben is deaf');

    await ada.send('delete', '/voice').expect(204);
    await eventually(() => !one.isConnected, 'Ada is still connected');
    await eventually(async () => (await inside(watcher, id)).length === 1, 'Ada is still listed');
  });

  it('is closed to outsiders and to those without the right', async () => {
    const { owner, addMember, setOverrides, memberRole, channel, voice, addChannel, id } =
      await voiceServer();
    const [member, outsider] = [await addMember(), await join()];
    await ask(outsider, voice).expect(404);
    await outsider.send('get', `/servers/${id}/voice`).expect(404);
    await request(app.getHttpServer()).post(`/v1${voice}`).send(QUIET).expect(401);
    const text = await addChannel({ name: 'text' });
    await ask(member, `/channels/${text.id}/voice`).expect(404);

    const deny = (permission: 'CONNECT' | 'VIEW_CHANNEL') =>
      setOverrides(channel, [{ roleId: memberRole.id, permission, effect: 'DENY' }]);
    await deny('CONNECT').expect(200);
    await ask(member, voice).expect(403);
    await enter(owner, voice);
    await eventually(async () => (await inside(member, id)).length === 1, 'the owner is missing');
    await deny('VIEW_CHANNEL').expect(200);
    await ask(member, voice).expect(404);
    expect(await inside(member, id)).toEqual([]);
  });

  it('lets people send only what they may, also after it changed', async () => {
    const { owner, addMember, setOverrides, memberRole, channel, voice } = await voiceServer();
    const member = await addMember();
    const set = (permission: 'SPEAK' | 'SHARE_SCREEN', effect: 'DENY' | 'ALLOW') =>
      setOverrides(channel, [{ roleId: memberRole.id, permission, effect }]).expect(200);
    await set('SHARE_SCREEN', 'DENY');
    const [listener, room] = [await enter(owner, voice), await enter(member, voice)];
    await expect(show(room, TrackSource.SOURCE_SCREENSHARE)).rejects.toThrow();
    // The owner may share a screen, but its sound is a second way to talk.
    await expect(speak(listener, TrackSource.SOURCE_SCREENSHARE_AUDIO)).rejects.toThrow();
    await speak(room);
    await eventually(() => hears(listener, member), 'the member is not heard');
    await set('SPEAK', 'DENY');
    await eventually(() => !hears(listener, member), 'the member is still heard');
    await expect(speak(room)).rejects.toThrow();
  });

  it('removes people the moment they lose access, for good', async () => {
    const { owner, addMember, path, voice, setOverrides, channel, id } = await voiceServer();
    const [kicked, banned, hidden, signedOut] = [
      await addMember(),
      await addMember(),
      await addMember(),
      await addMember(),
    ];
    const tickets = new Map<Person, VoiceTicket>();
    const connected = new Map<Person, Room>();
    for (const person of [kicked, banned, hidden, signedOut]) {
      const given = await ticket(person, voice);
      tickets.set(person, given);
      connected.set(person, await connect(given));
    }
    await eventually(async () => (await inside(owner, id)).length === 4, 'not all are there');
    await owner.send('delete', `${path}/members/${idOf(kicked)}`).expect(204);
    await owner.send('put', `${path}/bans/${idOf(banned)}`, {}).expect(204);
    await setOverrides(channel, [
      { userId: idOf(hidden), permission: 'VIEW_CHANNEL', effect: 'DENY' },
    ]).expect(200);
    await signedOut.send('post', '/auth/logout').expect(204);
    for (const [person, room] of connected) {
      await eventually(() => !room.isConnected, 'somebody is still connected');
      const again = tickets.get(person);
      if (!again) throw new Error('no ticket');
      await expect(connect(again)).rejects.toThrow();
    }
    await eventually(async () => (await inside(owner, id)).length === 0, 'somebody is listed');
  });

  it('voids the tokens of people who are not connected at the moment, too', async () => {
    const { owner, addMember, path, voice, channel, id } = await voiceServer();
    const member = await addMember();
    const given = await ticket(member, voice);
    const connection = await connect(given);
    await eventually(async () => (await inside(owner, id)).length === 1, 'the member is missing');
    await connection.disconnect();
    await isEmpty(owner, id, channel);
    await owner.send('delete', `${path}/members/${idOf(member)}`).expect(204);
    // The API looks once a second. Whoever is faster gets in, and is taken out again by that look.
    const room = `channel:${channel.id}` as const;
    await eventually(
      async () => (await app.get(RoomStore).passes(room)).length === 0,
      'the token is still good',
    );
    await expect(connect(given)).rejects.toThrow();
  });

  it('finds everybody again after Redis has lost its data', async () => {
    const { owner, addMember, path, voice, id } = await voiceServer();
    const member = await addMember();
    const room = await enter(member, voice);
    await eventually(async () => (await inside(owner, id)).length === 1, 'the member is missing');
    const redis = app.get(RedisService).client;
    await redis.del(...(await redis.keys('media:*')));
    expect(await inside(owner, id)).toEqual([]);
    app.get(RoomsService).survey();
    await eventually(async () => (await inside(owner, id)).length === 1, 'nobody was found');
    await owner.send('delete', `${path}/members/${idOf(member)}`).expect(204);
    await eventually(() => !room.isConnected, 'they are still there');
  });

  it('does not let somebody back into a full channel with an old ticket', async () => {
    const { owner, addMember, voice, channel, id } = await voiceServer({ userLimit: 1 });
    const member = await addMember();
    const given = await ticket(member, voice);
    const first = await connect(given);
    await eventually(async () => (await inside(owner, id)).length === 1, 'the member is missing');
    await first.disconnect();
    await isEmpty(owner, id, channel);
    const second = await enter(owner, voice);
    await eventually(async () => (await inside(owner, id)).length === 1, 'the owner is missing');
    const back = await connect(given);
    await eventually(async () => {
      await look(channel);
      return !back.isConnected;
    }, 'there are two');
    expect(second.isConnected).toBe(true);
  });

  it('ends when the channel or the server is deleted', async () => {
    const first = await voiceServer();
    const second = await voiceServer();
    const one = await enter(await first.addMember(), first.voice);
    const two = await enter(await second.addMember(), second.voice);
    await first.owner.send('delete', `/channels/${first.channel.id}`).expect(204);

    await second.owner
      .send('post', `${second.path}/delete`, { currentPassword: second.owner.password })
      .expect(204);
    await eventually(() => !one.isConnected, 'the deleted channel goes on');
    await eventually(() => !two.isConnected, 'the deleted server goes on');
  });

  it('keeps to the limit, also when everybody comes at once', async () => {
    const { owner, addMember, voice } = await voiceServer({ userLimit: 2 });
    const people = [owner, await addMember(), await addMember(), await addMember()];
    const answers = await Promise.all(people.map((person) => ask(person, voice)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 409, 409]);
    const index = answers.findIndex(({ status }) => status === 200);
    await people[index]?.send('delete', '/voice').expect(204);
    const next = answers.findIndex(({ status }) => status === 409);
    const [late] = people.slice(next);
    if (!late) throw new Error('nobody was refused');
    await ask(late, voice).expect(200);
  });

  it('has everybody in one place at a time', async () => {
    const { owner, addChannel, voice } = await voiceServer();
    const other = await addChannel({ type: 'VOICE', name: 'other' });
    const first = await enter(owner, voice);
    const second = await enter(owner, `/channels/${other.id}/voice`);
    await eventually(() => !first.isConnected, 'they are in two rooms');
    // On another device, in the same room.
    const laptop = new Person(app);
    Object.assign(laptop, { email: owner.email });
    await laptop.signIn();
    const third = await enter(laptop, `/channels/${other.id}/voice`);
    await eventually(() => !second.isConnected, 'they are there twice');
    // The old device cannot throw out the new one.
    await owner.send('delete', '/voice').expect(204);
    await owner.send('put', '/voice/state', QUIET).expect(404);
    await sleep(500);
    expect(third.isConnected).toBe(true);
  });

  it('lets moderators take out those below them', async () => {
    const { owner, addMember, addRole, assign, voice, id } = await voiceServer();
    const [mod, member] = [await addMember(), await addMember()];
    await assign(mod, await addRole(['MANAGE_MEMBERS']));
    const room = await enter(member, voice);
    await enter(owner, voice);
    await eventually(async () => (await inside(mod, id)).length === 2, 'not both are there');
    await member.send('delete', `${voice}/${idOf(owner)}`).expect(403);
    await mod.send('delete', `${voice}/${idOf(owner)}`).expect(403);
    await (await join()).send('delete', `${voice}/${idOf(member)}`).expect(404);
    await mod.send('delete', `${voice}/${idOf(mod)}`).expect(403);
    await mod.send('delete', `${voice}/${idOf(member)}`).expect(204);
    await eventually(() => !room.isConnected, 'the member is still there');
    await ask(member, voice).expect(200);
  });

  it('refuses tickets that somebody made up or changed', async () => {
    const { owner, addMember, voice, channel } = await voiceServer();
    const good = await ticket(owner, voice);
    const [head, body, signature] = good.token.split('.');
    const claims = JSON.parse(Buffer.from(body ?? '', 'base64url').toString()) as {
      exp: number;
      nbf: number;
      sub: string;
      video: { canPublishData: boolean; roomAdmin?: boolean };
    };
    expect(claims.exp - claims.nbf).toBeLessThanOrEqual(60);
    expect(claims.video).not.toHaveProperty('roomAdmin');
    expect(claims.video).not.toHaveProperty('roomCreate');
    expect(claims.video.canPublishData).toBe(false);
    const changed = Buffer.from(
      JSON.stringify({ ...claims, sub: `${idOf(await addMember())}:${randomUUID()}` }),
    ).toString('base64url');
    const forged = { ...good, token: [head, changed, signature].join('.') };
    await expect(connect(forged)).rejects.toThrow();
    const own = new AccessToken('eclipse-dev', 'x'.repeat(48), { identity: claims.sub });
    own.addGrant({ room: `channel:${channel.id}`, roomJoin: true });
    await expect(connect({ ...good, token: await own.toJwt() })).rejects.toThrow();
  });

  it('listens to LiveKit, and to nobody else', async () => {
    const { owner, id, voice, channel } = await voiceServer();
    const send = async (secret: string, claimed?: string) => {
      const body = JSON.stringify({
        event: 'participant_joined',
        room: { name: `channel:${channel.id}` },
      });
      const token = new AccessToken('eclipse-dev', secret);
      token.sha256 = createHash('sha256')
        .update(claimed ?? body)
        .digest('base64');
      return request(app.getHttpServer())
        .post('/v1/media/webhook')
        .set('Content-Type', 'application/webhook+json')
        .set('Authorization', await token.toJwt())
        .send(body);
    };
    const secret = process.env['LIVEKIT_API_SECRET'] ?? '';
    expect((await send('x'.repeat(48))).status).toBe(401);
    expect((await send(secret, 'another body')).status).toBe(401);
    await request(app.getHttpServer()).post('/v1/media/webhook').send({}).expect(401);

    await enter(owner, voice);
    expect((await send(secret)).status).toBe(204);
    const start = Date.now();
    await eventually(async () => (await inside(owner, id)).length === 1, 'nobody is listed');
    expect(Date.now() - start).toBeLessThan(1_500);
  });
});

describe('calls', () => {
  const calls = async (person: Person): Promise<Call[]> =>
    ((await person.send('get', '/calls').expect(200)).body as { calls: Call[] }).calls;
  const missed = async (person: Person): Promise<number> => {
    const response = await person.send('get', '/notifications').expect(200);
    const { items } = response.body as { items: { type: string }[] };
    return items.filter(({ type }) => type === 'MISSED_CALL').length;
  };
  /** People who may write to each other, in one conversation. */
  async function talk(count: number) {
    const { owner, addMember } = await createServer(app);
    const people = [owner];
    while (people.length < count) people.push(await addMember());
    const others = people.slice(1).map(idOf);
    const body =
      count === 2 ? { type: 'DIRECT', userId: others[0] } : { type: 'GROUP', userIds: others };
    const { id } = (await owner.send('post', '/conversations', body).expect(200))
      .body as Conversation;
    return {
      people: people as [Person, Person, ...Person[]],
      id,
      path: `/conversations/${id}/call`,
    };
  }
  /** As if it had been ringing for that long, with `who` in it. */
  const age = async (who: Person, callId: string, seconds: number) => {
    await app.get(PrismaService).call.update({
      where: { id: callId },
      data: { createdAt: new Date(Date.now() - seconds * 1000) },
    });
    // The next look is planned for the end of the ringing. This brings one now.
    await who.send('put', '/voice/state', { muted: true, deafened: false }).expect(204);
  };
  const only = async (person: Person): Promise<Call> => {
    const [call] = await calls(person);
    if (!call) throw new Error('there is no call');
    return call;
  };

  it('rings, is answered, carries sound and ends with the first to go', async () => {
    const { people, id, path } = await talk(2);
    const [ada, ben] = people;
    const news = await listen(ben);
    const one = await enter(ada, path);
    expect(await news.next('call:changed')).toEqual({ conversationId: id });
    expect((await only(ben)).ringsUntil).not.toBeNull();
    expect((await only(ada)).ringsUntil).toBeNull();
    // Nobody has written anything yet. Ben has to find the conversation all the same.
    const list = await ben.send('get', '/conversations').expect(200);
    expect(list.body).toMatchObject({ conversations: [{ id }] });
    const two = await enter(ben, path);
    expect((await only(ben)).ringsUntil).toBeNull();
    await speak(two);
    await eventually(() => hears(one, ben), 'Ada does not hear Ben');
    await eventually(async () => (await only(ada)).members.length === 2, 'not both are listed');
    await ben.send('delete', '/voice').expect(204);
    await eventually(() => !one.isConnected, 'Ada is left in an empty call');
    expect(await calls(ada)).toEqual([]);
    expect([await missed(ada), await missed(ben)]).toEqual([0, 0]);
  });

  it('is one call, even if both start it at once', async () => {
    const { people, path } = await talk(2);
    await Promise.all(people.map((person) => ticket(person, path)));
    const [one, other] = await Promise.all(people.map(only));
    expect(one?.id).toBe(other?.id);
  });

  it('ends when it is declined, or when the caller gives up', async () => {
    const { people, path } = await talk(2);
    const [ada, ben] = people;
    const room = await enter(ada, path);
    await ben.send('post', `/calls/${(await only(ben)).id}/decline`).expect(204);
    await eventually(() => !room.isConnected, 'it still rings');
    expect(await missed(ben)).toBe(0);

    await enter(ada, path);
    await ada.send('delete', '/voice').expect(204);
    await eventually(async () => (await calls(ben)).length === 0, 'it still rings');
    expect(await missed(ben)).toBe(1);
  });

  it('gives up by itself, and says that a call was missed', async () => {
    const { people, path } = await talk(2);
    const [ada, ben] = people;
    const room = await enter(ada, path);
    await age(ada, (await only(ada)).id, 60);
    await eventually(() => !room.isConnected, 'it rings forever');
    expect([await missed(ada), await missed(ben)]).toEqual([0, 1]);
  });

  it('cannot be used to ring somebody again and again', async () => {
    const { people, path } = await talk(2);
    const [ada, ben] = people;
    for (let times = 0; times < 5; times++) {
      await ticket(ada, path);
      await ada.send('delete', '/voice').expect(204);
      await eventually(async () => (await calls(ben)).length === 0, 'it still rings');
    }
    await ask(ada, path).expect(429);
    // Five calls, but one thing to know.
    expect(await missed(ben)).toBe(1);
    // Ben can still call back, and then Ada can join.
    await ticket(ben, path);
    await ticket(ada, path);
  });

  it('does not tell that somebody blocked the caller when all others decline', async () => {
    const { people, path } = await talk(3);
    const [ada, ben, cem] = people as [Person, Person, Person];
    await ben.send('put', `/blocks/${idOf(ada)}`).expect(204);
    const room = await enter(ada, path);
    await cem.send('post', `/calls/${(await only(cem)).id}/decline`).expect(204);
    await sleep(2_500);
    expect(room.isConnected).toBe(true);
  });

  it('is not missed by somebody who blocks the caller while it rings', async () => {
    const { people, path } = await talk(2);
    const [ada, ben] = people;
    const room = await enter(ada, path);
    await ben.send('put', `/blocks/${idOf(ada)}`).expect(204);
    await eventually(() => !room.isConnected, 'it still rings');
    expect(await calls(ben)).toEqual([]);
    expect(await missed(ben)).toBe(0);
  });

  it('goes on in a group while somebody is there', async () => {
    const { people, id, path } = await talk(4);
    const [ada, ben, cem, dia] = people as [Person, Person, Person, Person];
    const all = [await enter(ada, path), await enter(ben, path), await enter(cem, path)];
    for (const room of all) await speak(room);
    await eventually(
      () => all.every((room) => room.remoteParticipants.size === 2),
      'they do not see each other',
    );
    await dia.send('post', `/calls/${(await only(dia)).id}/decline`).expect(204);
    await ada.send('delete', '/voice').expect(204);
    await eventually(async () => (await only(dia)).members.length === 2, 'Ada is still listed');
    // Whoever leaves the group leaves the call.
    await cem.send('delete', `/conversations/${id}/members/${idOf(cem)}`).expect(204);
    await eventually(() => all[2]?.isConnected === false, 'Cem still listens');
    await ask(cem, path).expect(404);
    expect(all[1]?.isConnected).toBe(true);
    await ben.send('delete', '/voice').expect(204);
    await eventually(async () => (await calls(dia)).length === 0, 'the empty call goes on');
  });

  it('is closed to outsiders, and cut by a block', async () => {
    const { people, path } = await talk(2);
    const [ada, ben] = people;
    const stranger = await join();
    await ask(stranger, path).expect(404);
    const [one, two] = [await enter(ada, path), await enter(ben, path)];
    const { id } = await only(ada);
    await stranger.send('post', `/calls/${id}/decline`).expect(404);
    expect(await calls(stranger)).toEqual([]);
    await eventually(async () => (await only(ada)).members.length === 2, 'not both are there');
    await ben.send('put', `/blocks/${idOf(ada)}`).expect(204);
    await eventually(() => !one.isConnected && !two.isConnected, 'the block changes nothing');
    await ask(ada, path).expect(403);
    await ask(ben, path).expect(403);
  });

  it('does not ring for somebody who blocked the caller in a group', async () => {
    const { people, path } = await talk(3);
    const [ada, ben, cem] = people as [Person, Person, Person];
    await ben.send('put', `/blocks/${idOf(ada)}`).expect(204);
    await enter(ada, path);
    expect((await only(ben)).ringsUntil).toBeNull();
    expect((await only(cem)).ringsUntil).not.toBeNull();
    await age(ada, (await only(ada)).id, 60);
    await eventually(async () => (await missed(cem)) === 1, 'Cem does not know');
    expect(await missed(ben)).toBe(0);
  });
});
