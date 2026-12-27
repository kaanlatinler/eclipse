import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  adminReportPageSchema,
  adminServerPageSchema,
  adminUserDetailSchema,
  adminUserPageSchema,
  auditLogSchema,
  type Channel,
  fileUrlSchema,
  type Message,
  moderationLogSchema,
  notificationPageSchema,
  serverReportPageSchema,
  uploadSchema,
} from '@eclipse/shared';
import { PrismaService } from '../src/database/prisma.service.js';
import { ReportsService } from '../src/moderation/reports.service.js';
import { RemovalService } from '../src/removal/removal.service.js';
import { createTestApp } from './create-test-app.js';
import { Listener } from './listener.js';
import { idOf, mailTo, PASSWORD, Person, subjects } from './person.js';
import { createServer } from './server-setup.js';

describe('moderation', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const listeners: Listener[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await app.listen(0, '127.0.0.1');
  });
  afterEach(() => {
    for (const { socket } of listeners.splice(0)) socket.disconnect();
  });
  afterAll(() => app.close());

  const join = () => new Person(app).join();
  const listen = async (person: Person) => {
    const listener = await Listener.of(app, person);
    listeners.push(listener);
    return listener;
  };
  const setAdmin = (person: Person, platformRole: 'ADMIN' | 'USER') =>
    prisma.user.update({ where: { id: idOf(person) }, data: { platformRole } });
  const joinAdmin = async () => {
    const admin = await join();
    await setAdmin(admin, 'ADMIN');
    return admin;
  };
  const write = async (who: Person, placeId: string, content = 'Buy my coins', files = {}) =>
    (
      await who
        .send('post', `/places/${placeId}/messages`, {
          clientNonce: randomUUID(),
          content,
          ...files,
        })
        .expect(201)
    ).body as Message;
  const report = (who: Person, body: object) =>
    who.send('post', '/reports', { reason: 'SPAM', ...body });
  const reportMessage = (who: Person, { id }: { id: string }, body: object = {}) =>
    report(who, { type: 'MESSAGE', targetId: id, to: 'SERVER', ...body });
  const reportsIn = async (who: Person, path: string, query = '') =>
    serverReportPageSchema.parse(
      (await who.send('get', `${path}/reports${query}`).expect(200)).body,
    ).items;
  const platformReports = async (who: Person, query: string) =>
    adminReportPageSchema.parse((await who.send('get', `/admin/reports?${query}`).expect(200)).body)
      .items;
  const logOf = async (who: Person, path: string, query = '') =>
    moderationLogSchema.parse(
      (await who.send('get', `${path}/moderation-log${query}`).expect(200)).body,
    ).items;
  const newsOf = async (who: Person) =>
    notificationPageSchema.parse((await who.send('get', '/notifications').expect(200)).body).items;

  /** A server with a moderator, two members and a message by one of them. */
  async function scene() {
    const server = await createServer(app);
    const [moderator, member, author] = [
      await server.addMember(),
      await server.addMember(),
      await server.addMember(),
    ];
    const role = (await server.view()).roles.find(({ kind }) => kind === 'MODERATOR');
    if (!role) throw new Error('No moderator role');
    await server.assign(moderator, role);
    const channel = await server.addChannel({ name: 'talk' });
    return {
      ...server,
      moderator,
      member,
      author,
      channel,
      message: await write(author, channel.id),
    };
  }

  describe('reports in a server', () => {
    it('reach its moderators at once, without the name of whoever reported', async () => {
      const { moderator, member, author, owner, channel, message, path, id } = await scene();
      const [hears, nothing] = [await listen(moderator), await listen(author)];
      await reportMessage(member, message, { details: 'Third time today' }).expect(204);
      expect(await hears.next('reports:changed')).toEqual({ serverId: id });
      // A last word about how the server was set up may still arrive.
      expect(nothing.news.filter((name) => name !== 'server:changed')).toEqual([]);

      const answer = await moderator.send('get', `${path}/reports`).expect(200);
      expect(JSON.stringify(answer.body)).not.toContain(idOf(member));
      expect(JSON.stringify(answer.body)).not.toContain(member.username);
      expect(serverReportPageSchema.parse(answer.body).items).toMatchObject([
        {
          reason: 'SPAM',
          details: 'Third time today',
          snapshot: 'Buy my coins',
          status: 'OPEN',
          messageId: message.id,
          channel: { id: channel.id, name: 'talk' },
          person: { id: idOf(author) },
        },
      ]);
      expect(await reportsIn(owner, path)).toHaveLength(1);
    });

    it('are for people who may delete messages, and hidden from whoever they are about', async () => {
      const { moderator, member, path, message, channel } = await scene();
      await member.send('get', `${path}/reports`).expect(403);
      await (await join()).send('get', `${path}/reports`).expect(404);
      await reportMessage(member, message).expect(204);
      await reportMessage(member, await write(moderator, channel.id, 'Mine')).expect(204);
      const seen = await reportsIn(moderator, path);
      expect(seen.map(({ snapshot }) => snapshot)).toEqual(['Buy my coins']);
      const about = await prisma.report.findFirstOrThrow({
        where: { targetUserId: idOf(moderator) },
      });
      const resolve = `${path}/reports/${about.id}/resolve`;
      await moderator.send('post', resolve, { status: 'DISMISSED' }).expect(404);
    });

    it('leave no trace for a moderator whom they are about', async () => {
      const { owner, moderator, member, channel, path } = await scene();
      const message = await write(moderator, channel.id, 'Mine');
      const [hears, handles] = [await listen(moderator), await listen(owner)];
      await reportMessage(member, message).expect(204);
      await handles.next('reports:changed');
      const [{ id } = { id: '' }] = await reportsIn(owner, path);
      const body = { status: 'RESOLVED', note: 'Third complaint' };
      await owner.send('post', `${path}/reports/${id}/resolve`, body).expect(204);
      await handles.next('reports:changed');
      expect(hears.news).not.toContain('reports:changed');
      expect(await logOf(owner, path)).toContainEqual(
        expect.objectContaining({ action: 'REPORT_RESOLVED', reason: 'Third complaint' }),
      );
      expect(JSON.stringify(await logOf(moderator, path))).not.toContain('REPORT_RESOLVED');
    });

    it('are refused if only the author could read them', async () => {
      const { owner, member, moderator, channel, path } = await scene();
      const message = await write(owner, channel.id, 'Mine');
      await reportMessage(member, message).expect(204);
      await owner.send('delete', `${path}/members/${idOf(moderator)}`).expect(204);
      await reportMessage(member, await write(owner, channel.id, 'Mine too')).expect(400);
    });

    it('go with their channel, because nobody could close them any more', async () => {
      const { owner, member, message, channel } = await scene();
      await reportMessage(member, message).expect(204);
      await reportMessage(member, message, { to: 'PLATFORM' }).expect(204);
      await owner.send('delete', `/channels/${channel.id}`).expect(204);
      await app.get(RemovalService).run();
      await app.get(ReportsService).forgetOld();
      const left = await prisma.report.findMany({ where: { reporterId: idOf(member) } });
      expect(left).toMatchObject([{ audience: 'PLATFORM', snapshot: 'Buy my coins' }]);
    });

    it('stay open if they came after the one that somebody closes again', async () => {
      const { owner, moderator, member, message, path } = await scene();
      await reportMessage(member, message).expect(204);
      const [{ id } = { id: '' }] = await reportsIn(moderator, path);
      const resolve = (who: Person) =>
        who.send('post', `${path}/reports/${id}/resolve`, { status: 'DISMISSED' });
      const both = await Promise.all([resolve(moderator), resolve(owner)]);
      expect(both.map(({ status }) => status).sort()).toEqual([204, 409]);
      await reportMessage(owner, message, { details: 'It got worse' }).expect(204);
      await resolve(moderator).expect(409);
      expect(await reportsIn(moderator, path)).toMatchObject([{ details: 'It got worse' }]);
    });

    it('show nothing from a channel that the moderator cannot see', async () => {
      const server = await scene();
      const { owner, moderator, author, path, memberRole } = server;
      const secret = await server.addChannel({ name: 'secret' });
      await server
        .setOverrides(secret, [
          { roleId: memberRole.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
          { userId: idOf(author), permission: 'VIEW_CHANNEL', effect: 'ALLOW' },
        ])
        .expect(200);
      const message = await write(author, secret.id, 'Hidden');
      const hears = await listen(moderator);
      await reportMessage(moderator, message).expect(404);
      await reportMessage(owner, message).expect(204);
      expect(await reportsIn(moderator, path)).toEqual([]);
      expect(await reportsIn(owner, path)).toMatchObject([{ snapshot: 'Hidden' }]);
      expect(hears.news).not.toContain('reports:changed');
      const { id } = await prisma.report.findFirstOrThrow({ where: { messageId: message.id } });
      const resolve = `${path}/reports/${id}/resolve`;
      await moderator.send('post', resolve, { status: 'RESOLVED' }).expect(404);
    });

    it('close together for one message, once, and into the log', async () => {
      const { owner, moderator, member, message, path } = await scene();
      await reportMessage(member, message).expect(204);
      await reportMessage(member, message).expect(204);
      await reportMessage(owner, message, { reason: 'HARASSMENT' }).expect(204);
      const [first, second, ...more] = await reportsIn(moderator, path);
      expect(more).toEqual([]);
      const resolve = (id = '', who = moderator) =>
        who.send('post', `${path}/reports/${id}/resolve`, { status: 'RESOLVED', note: 'Warned' });
      await resolve(first?.id, member).expect(403);
      await resolve(first?.id).expect(204);
      await resolve(second?.id).expect(409);
      expect(await reportsIn(moderator, path)).toEqual([]);
      expect(await reportsIn(moderator, path, '?open=false')).toMatchObject([
        { status: 'RESOLVED', resolution: 'Warned', resolvedBy: moderator.username },
        { status: 'RESOLVED' },
      ]);
      expect((await logOf(moderator, path))[0]).toMatchObject({
        action: 'REPORT_RESOLVED',
        reason: 'Warned',
        actor: { id: idOf(moderator) },
      });
    });

    it('keep the text after the message is deleted', async () => {
      const { moderator, member, author, message, path } = await scene();
      await reportMessage(member, message).expect(204);
      await author.send('delete', `/messages/${message.id}`).expect(204);
      expect(await reportsIn(moderator, path)).toMatchObject([
        { snapshot: 'Buy my coins', messageId: null },
      ]);
    });

    it('stay inside the server they are about', async () => {
      const [one, other] = [await scene(), await scene()];
      await reportMessage(one.member, one.message).expect(204);
      const [{ id } = { id: '' }] = await reportsIn(one.moderator, one.path);
      const body = { status: 'DISMISSED' };
      await other.moderator.send('post', `${other.path}/reports/${id}/resolve`, body).expect(404);
      await other.moderator.send('post', `${one.path}/reports/${id}/resolve`, body).expect(404);
      expect(await reportsIn(other.moderator, other.path)).toEqual([]);
    });
  });

  describe('reporting', () => {
    it('works only for what the person can see', async () => {
      const { message, id } = await scene();
      const stranger = await join();
      await reportMessage(stranger, message).expect(404);
      await report(stranger, { type: 'SERVER', targetId: id }).expect(404);
      const shy = await join();
      await shy.send('patch', '/users/me/settings', { profileVisibleTo: 'NOBODY' }).expect(200);
      await report(stranger, { type: 'USER', targetId: idOf(shy) }).expect(404);
      await report(stranger, { type: 'USER', targetId: randomUUID() }).expect(404);
    });

    it('refuses oneself, and moderators where there are none', async () => {
      const { owner, author, member, message, id } = await scene();
      await reportMessage(author, message).expect(400);
      await report(owner, { type: 'SERVER', targetId: id }).expect(400);
      await report(member, { type: 'USER', targetId: idOf(member) }).expect(400);
      await report(member, { type: 'SERVER', targetId: id, to: 'SERVER' }).expect(400);
      await report(member, { type: 'USER', targetId: idOf(author), reason: 'BORING' }).expect(400);
    });

    it('slows down somebody who reports everything', async () => {
      const { member, message } = await scene();
      const answers = [];
      for (let i = 0; i < 11; i++) answers.push((await reportMessage(member, message)).status);
      expect(answers.slice(0, 10)).toEqual(Array(10).fill(204));
      expect(answers[10]).toBe(429);
    });
  });

  describe('the moderation log', () => {
    it('is for people who can ban or manage the server', async () => {
      const { moderator, member, path } = await scene();
      expect((await logOf(moderator, path)).length).toBeGreaterThan(0);
      await member.send('get', `${path}/moderation-log`).expect(403);
      await (await join()).send('get', `${path}/moderation-log`).expect(404);
    });

    it('says who did what, and can be read about one person', async () => {
      const { owner, moderator, author, message, path } = await scene();
      await moderator.send('delete', `/messages/${message.id}`).expect(204);
      const ban = { reason: 'Spam' };
      await moderator.send('put', `${path}/bans/${idOf(author)}`, ban).expect(204);
      const about = await logOf(owner, path, `?userId=${idOf(author)}`);
      expect(about).toMatchObject([
        { action: 'MEMBER_BANNED', reason: 'Spam', actor: { id: idOf(moderator) } },
        { action: 'MESSAGE_REMOVED', channel: { name: 'talk' }, target: { id: idOf(author) } },
      ]);
      const roles = (await logOf(owner, path)).find(
        ({ action }) => action === 'MEMBER_ROLES_CHANGED',
      );
      expect(roles).toMatchObject({ before: [], after: ['Moderator'] });
    });

    it('does not tell of private channels, also not after they are deleted', async () => {
      const server = await scene();
      const { owner, moderator, path, memberRole } = server;
      const secret: Channel = await server.addChannel({ name: 'merger-plans' });
      await server
        .setOverrides(secret, [
          { roleId: memberRole.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
        ])
        .expect(200);
      const message = await write(owner, secret.id, 'Hidden');
      await prisma.moderationLog.create({
        data: {
          serverId: server.id,
          channelId: message.placeId,
          action: 'REPORT_RESOLVED',
          reason: 'merger-plans leaked',
        },
      });
      const look = async (who: Person) => JSON.stringify(await logOf(who, path));
      expect(await look(owner)).toContain('merger-plans');
      expect(await look(moderator)).not.toContain('merger-plans');
      await owner.send('delete', `/channels/${secret.id}`).expect(204);
      expect(await look(owner)).toContain('merger-plans');
      expect(await look(moderator)).not.toContain('merger-plans');
    });

    it('comes in pages', async () => {
      const { owner, path, id } = await scene();
      await prisma.moderationLog.createMany({
        data: Array.from({ length: 60 }, () => ({
          serverId: id,
          action: 'SERVER_UPDATED' as const,
        })),
      });
      const read = async (query = '') =>
        moderationLogSchema.parse(
          (await owner.send('get', `${path}/moderation-log${query}`).expect(200)).body,
        );
      const first = await read();
      expect(first.items).toHaveLength(50);
      const second = await read(`?before=${first.nextCursor ?? ''}`);
      expect(second.nextCursor).toBeNull();
      const ids = [...first.items, ...second.items].map((entry) => entry.id);
      expect(new Set(ids).size).toBe(await prisma.moderationLog.count({ where: { serverId: id } }));
    });
  });

  describe('whoever is moderated', () => {
    it('is told, but not by whom', async () => {
      const { moderator, author, member, message, path, id } = await scene();
      const hears = await listen(author);
      await moderator.send('delete', `/messages/${message.id}`).expect(204);
      expect(await hears.next('notification:created')).toMatchObject({
        type: 'MODERATION',
        actor: null,
        moderation: 'MESSAGE_REMOVED',
        server: { id },
      });
      await moderator.send('delete', `${path}/members/${idOf(author)}`).expect(204);
      expect(await hears.next('notification:created')).toMatchObject({
        moderation: 'MEMBER_KICKED',
      });
      await moderator.send('put', `${path}/bans/${idOf(member)}`, { reason: 'Rude' }).expect(204);
      const answer = await member.send('get', '/notifications').expect(200);
      expect(notificationPageSchema.parse(answer.body).items).toMatchObject([
        { moderation: 'MEMBER_BANNED', server: { name: 'Umbra' }, read: false },
      ]);
      expect(JSON.stringify(answer.body)).not.toContain(idOf(moderator));
      expect(JSON.stringify(answer.body)).not.toContain('Rude');
      expect((await newsOf(author)).map(({ moderation }) => moderation)).toEqual([
        'MEMBER_KICKED',
        'MESSAGE_REMOVED',
      ]);
    });

    it('hears nothing of what they do to their own messages', async () => {
      const { author, message } = await scene();
      await author.send('delete', `/messages/${message.id}`).expect(204);
      expect(await newsOf(author)).toEqual([]);
    });
  });

  describe('administrators of the platform', () => {
    const ENDPOINTS = [
      ['get', '/admin/reports'],
      ['post', `/admin/reports/${randomUUID()}/resolve`],
      ['post', `/admin/reports/${randomUUID()}/remove-message`],
      ['get', `/admin/reports/${randomUUID()}/files/${randomUUID()}/url`],
      ['get', '/admin/users'],
      ['get', `/admin/users/${randomUUID()}`],
      ['post', `/admin/users/${randomUUID()}/suspend`],
      ['post', `/admin/users/${randomUUID()}/reinstate`],
      ['get', '/admin/servers'],
      ['post', `/admin/servers/${randomUUID()}/delete`],
      ['get', '/admin/audit-log'],
    ] as const;

    it.each(ENDPOINTS)('nobody else finds %s %s', async (method, path) => {
      const { owner } = await createServer(app);
      await owner.send(method, path).expect(404);
      await new Person(app).send(method, path).expect(401);
    });

    it('lose the right the moment it is taken away', async () => {
      const admin = await joinAdmin();
      await admin.send('get', '/admin/users').expect(200);
      await setAdmin(admin, 'USER');
      await admin.send('get', '/admin/users').expect(404);
    });

    it('see what was sent to them, and moderators do not', async () => {
      const { moderator, member, author, owner, message, path, id } = await scene();
      const admin = await joinAdmin();
      const hears = await listen(admin);
      await reportMessage(member, message, { to: 'PLATFORM', reason: 'ILLEGAL' }).expect(204);
      expect(await hears.next('reports:changed')).toEqual({ serverId: null });
      await reportMessage(owner, message).expect(204);
      expect(await reportsIn(moderator, path)).toMatchObject([{ reason: 'SPAM' }]);
      const about = `userId=${idOf(author)}`;
      const reports = await platformReports(admin, about);
      expect(reports).toMatchObject([
        {
          type: 'MESSAGE',
          reason: 'ILLEGAL',
          reporter: { id: idOf(member) },
          person: { id: idOf(author) },
          server: { id },
        },
      ]);
      const close = `/reports/${reports[0]?.id ?? ''}/resolve`;
      await moderator.send('post', `${path}${close}`, { status: 'DISMISSED' }).expect(404);
      await admin.send('post', `/admin${close}`, { status: 'DISMISSED' }).expect(204);
      await admin.send('post', `/admin${close}`, { status: 'RESOLVED' }).expect(409);
      expect(await platformReports(admin, about)).toEqual([]);
      expect(await platformReports(admin, `${about}&open=false`)).toHaveLength(1);
      // What the moderators have to decide stays open.
      expect(await reportsIn(moderator, path)).toHaveLength(1);
    });

    it('are not shown what is reported about them', async () => {
      const { owner, member, channel, id } = await scene();
      const other = await joinAdmin();
      await setAdmin(owner, 'ADMIN');
      const hears = await listen(owner);
      const message = await write(owner, channel.id, 'Mine');
      await reportMessage(member, message, { to: 'PLATFORM' }).expect(204);
      await report(member, { type: 'SERVER', targetId: id }).expect(204);
      const about = `userId=${idOf(owner)}`;
      const [entry] = await platformReports(other, about);
      expect(entry).toMatchObject({ snapshot: 'Mine' });
      expect(await platformReports(owner, about)).toEqual([]);
      const servers = await platformReports(owner, 'type=SERVER');
      expect(servers.map(({ server }) => server?.id)).not.toContain(id);
      const path = `/admin/reports/${entry?.id ?? ''}`;
      await owner.send('post', `${path}/resolve`, { status: 'DISMISSED' }).expect(404);
      await owner.send('post', `${path}/remove-message`).expect(404);
      const count = async (who: Person) =>
        adminUserDetailSchema.parse(
          (await who.send('get', `/admin/users/${idOf(owner)}`).expect(200)).body,
        ).openReports;
      expect(await count(other)).toBe(1);
      expect(await count(owner)).toBe(0);
      expect(hears.news).not.toContain('reports:changed');
    });

    it('stay hidden from whoever owned the server, also in the audit log', async () => {
      const { owner, member, author, moderator, message, id, path } = await scene();
      const other = await joinAdmin();
      await setAdmin(owner, 'ADMIN');
      await report(member, { type: 'SERVER', targetId: id }).expect(204);
      await reportMessage(member, message, { to: 'PLATFORM' }).expect(204);
      const about = `userId=${idOf(author)}`;
      const seen = async (who: Person) => [
        ...(await platformReports(who, 'type=SERVER')),
        ...(await platformReports(who, about)),
      ];
      const snapshots = (await seen(other)).map(({ reporter }) => reporter.id);
      expect(snapshots.filter((reporter) => reporter === idOf(member))).toHaveLength(2);
      const fromMember = async () =>
        (await seen(owner)).filter(({ reporter }) => reporter.id === idOf(member));
      const body = { userId: idOf(moderator), currentPassword: PASSWORD };
      await owner.send('post', `${path}/transfer`, body).expect(204);
      expect(await fromMember()).toEqual([]);

      const [entry] = await platformReports(other, about);
      await other.send('post', `/admin/reports/${entry?.id ?? ''}/remove-message`).expect(204);
      const answer = { status: 'RESOLVED' };
      await other.send('post', `/admin/reports/${entry?.id ?? ''}/resolve`, answer).expect(204);
      const log = async (who: Person) =>
        auditLogSchema
          .parse((await who.send('get', `/admin/audit-log?userId=${idOf(other)}`).expect(200)).body)
          .items.map(({ event }) => event)
          .filter((event) => event.startsWith('admin.'));
      expect(await log(other)).toEqual(['admin.report_resolved', 'admin.message_removed']);
      expect(await log(owner)).toEqual([]);

      // The platform's own way to delete it: nothing is left that names the server.
      const deletion = { currentPassword: PASSWORD };
      await moderator.send('post', `${path}/delete`, deletion).expect(204);
      await app.get(RemovalService).run();
      expect(await prisma.server.findUnique({ where: { id } })).toBeNull();
      expect(await fromMember()).toEqual([]);
    });

    it('close all reports about one person together', async () => {
      const { owner, member, author } = await scene();
      const admin = await joinAdmin();
      for (const who of [owner, member]) {
        await report(who, { type: 'USER', targetId: idOf(author) }).expect(204);
      }
      const about = `userId=${idOf(author)}`;
      const [first] = await platformReports(admin, about);
      const path = `/admin/reports/${first?.id ?? ''}/resolve`;
      await admin
        .send('post', path, { status: 'RESOLVED', note: '\u{1f600}'.repeat(300) })
        .expect(204);
      expect(await platformReports(admin, about)).toEqual([]);
    });

    it('get reports about people and servers, with how they looked then', async () => {
      const { member, author, id } = await scene();
      const admin = await joinAdmin();
      await author.send('patch', '/users/me/profile', { bio: 'Awful words' }).expect(200);
      await report(member, { type: 'USER', targetId: idOf(author) }).expect(204);
      await report(member, { type: 'SERVER', targetId: id }).expect(204);
      await author.send('patch', '/users/me/profile', { bio: 'Nice words' }).expect(200);
      const [person] = await platformReports(admin, `userId=${idOf(author)}`);
      expect(person?.snapshot).toContain('Awful words');
      const servers = await platformReports(admin, 'type=SERVER');
      const found = servers.find(({ server }) => server?.id === id);
      expect(found).toMatchObject({ snapshot: 'Umbra', person: null });
    });

    it('remove a reported message from a conversation, and open its files on record', async () => {
      const [writer, receiver, admin] = [await join(), await join(), await joinAdmin()];
      await receiver
        .send('patch', '/users/me/settings', { directMessagesFrom: 'EVERYONE' })
        .expect(200);
      const body = { type: 'DIRECT', userId: idOf(receiver) };
      const opened = await writer.send('post', '/conversations', body).expect(200);
      const { id: placeId } = opened.body as { id: string };
      const content = Buffer.from('names and addresses');
      const file = { name: 'list.txt', size: content.length };
      const upload = uploadSchema.parse(
        (await writer.send('post', '/files', file).expect(201)).body,
      );
      const { url, headers } = upload;
      await fetch(url, { method: 'PUT', body: new Uint8Array(content), headers });
      await writer.send('post', `/files/${upload.id}/complete`).expect(200);
      const message = await write(writer, placeId, '', { attachmentIds: [upload.id] });
      await reportMessage(receiver, message).expect(400);
      await reportMessage(receiver, message, { to: 'PLATFORM' }).expect(204);

      const [entry] = await platformReports(admin, `userId=${idOf(writer)}`);
      expect(entry).toMatchObject({
        snapshot: 'list.txt',
        server: null,
        channel: null,
        attachments: [{ id: upload.id }],
      });
      const path = `/admin/reports/${entry?.id ?? ''}`;
      const answer = await admin.send('get', `${path}/files/${upload.id}/url`).expect(200);
      const stored = await fetch(fileUrlSchema.parse(answer.body).url);
      expect(await stored.text()).toBe('names and addresses');
      await admin.send('get', `${path}/files/${randomUUID()}/url`).expect(404);
      // Being an administrator opens nothing that was not reported.
      await admin.send('get', `/files/${upload.id}/url`).expect(404);
      await admin.send('get', `/places/${placeId}/messages`).expect(404);

      const hears = await listen(receiver);
      await admin.send('post', `${path}/remove-message`).expect(204);
      expect(await hears.next('message:deleted')).toEqual({ placeId, messageId: message.id });
      await admin.send('post', `${path}/remove-message`).expect(404);
      expect(await newsOf(writer)).toMatchObject([
        { moderation: 'MESSAGE_REMOVED', actor: null, server: null },
      ]);
      const log = auditLogSchema.parse(
        (await admin.send('get', `/admin/audit-log?admin=true&userId=${idOf(admin)}`).expect(200))
          .body,
      );
      expect(log.items.map(({ event }) => event)).toEqual([
        'admin.message_removed',
        'admin.report_file_opened',
      ]);
    });

    it('leave no name in the log of a server', async () => {
      const { owner, member, message, path } = await scene();
      const admin = await joinAdmin();
      await reportMessage(member, message, { to: 'PLATFORM' }).expect(204);
      const [entry] = await platformReports(admin, `userId=${message.author.id}`);
      await admin.send('post', `/admin/reports/${entry?.id ?? ''}/remove-message`).expect(204);
      expect((await logOf(owner, path))[0]).toMatchObject({
        action: 'MESSAGE_REMOVED',
        actor: null,
      });
    });

    it('suspend an account, which ends everything at once, and open it again', async () => {
      const [admin, target] = [await joinAdmin(), await join()];
      const hears = await listen(target);
      const path = `/admin/users/${idOf(target)}`;
      const body = { reason: 'Sold stolen accounts', currentPassword: PASSWORD };
      await admin.send('post', `${path}/suspend`, { ...body, currentPassword: 'x' }).expect(403);
      await admin.send('post', `${path}/suspend`, { ...body, reason: ' ' }).expect(400);
      await target.send('get', '/users/me').expect(200);
      await admin.send('post', `${path}/suspend`, body).expect(204);
      await hears.closed();
      await target.send('get', '/users/me').expect(401);
      const { refreshToken } = target.tokens ?? {};
      await target.send('post', '/auth/refresh', { refreshToken }).expect(401);
      const refused = await target.login().expect(403);
      expect(refused.body).toMatchObject({ error: { code: 'ACCOUNT_SUSPENDED' } });
      expect(await mailTo(target.email, 'Your Eclipse account was suspended')).toContain(
        'Sold stolen accounts',
      );
      await admin.send('post', `${path}/suspend`, body).expect(409);
      const { email } = target;
      await target.send('post', '/auth/password/forgot', { email }).expect(202);

      const detail = async () =>
        adminUserDetailSchema.parse((await admin.send('get', path).expect(200)).body);
      expect(await detail()).toMatchObject({
        status: 'SUSPENDED',
        history: [{ action: 'USER_SUSPENDED', reason: 'Sold stolen accounts' }],
      });
      await admin.send('post', `${path}/reinstate`).expect(204);
      await admin.send('post', `${path}/reinstate`).expect(409);
      await target.signIn();
      await target.send('get', '/users/me').expect(200);
      expect((await detail()).status).toBe('ACTIVE');
      const mails = await subjects(target.email);
      expect(mails).toContain('Your Eclipse account is open again');
      expect(mails.join()).not.toMatch(/password/i);
    });

    it('give a closed account back closed', async () => {
      const [admin, target] = [await joinAdmin(), await join()];
      const currentPassword = PASSWORD;
      await target.send('post', '/auth/deactivate', { currentPassword }).expect(204);
      const path = `/admin/users/${idOf(target)}`;
      await admin.send('post', `${path}/suspend`, { reason: 'Spam', currentPassword }).expect(204);
      await admin.send('post', `${path}/reinstate`).expect(204);
      const { status } = await prisma.user.findUniqueOrThrow({ where: { id: idOf(target) } });
      expect(status).toBe('DEACTIVATED');
    });

    it('cannot suspend each other or themselves', async () => {
      const [admin, other] = [await joinAdmin(), await joinAdmin()];
      const body = { reason: 'Coup', currentPassword: PASSWORD };
      for (const target of [admin, other]) {
        await admin.send('post', `/admin/users/${idOf(target)}/suspend`, body).expect(409);
      }
      await admin.send('post', `/admin/users/${randomUUID()}/suspend`, body).expect(404);
    });

    it('find people, without their addresses', async () => {
      const [admin, target] = [await joinAdmin(), await join()];
      const answer = await admin
        .send('get', `/admin/users?q=@${target.username.toUpperCase()}`)
        .expect(200);
      expect(adminUserPageSchema.parse(answer.body).items).toMatchObject([
        { id: idOf(target), status: 'ACTIVE', admin: false, openReports: 0 },
      ]);
      expect(JSON.stringify(answer.body)).not.toContain('test.example');
      const wild = await admin.send('get', '/admin/users?q=%25').expect(200);
      expect(adminUserPageSchema.parse(wild.body).items).toEqual([]);
    });

    it('delete a server, and its owner learns why', async () => {
      const { owner, member, message, id, path } = await scene();
      const admin = await joinAdmin();
      const hears = await listen(member);
      await reportMessage(member, message, { to: 'PLATFORM' }).expect(204);
      const name = `Raid ${randomUUID().slice(0, 8)}`;
      await owner.send('patch', path, { name }).expect(200);
      const found = adminServerPageSchema.parse(
        (await admin.send('get', `/admin/servers?q=${encodeURIComponent(name)}`).expect(200)).body,
      );
      expect(found.items).toMatchObject([
        { id, owner: { id: idOf(owner) }, members: 4, openReports: 1 },
      ]);
      const body = { reason: 'Organized raids', currentPassword: PASSWORD };
      const remove = `/admin/servers/${id}/delete`;
      await admin.send('post', remove, { ...body, currentPassword: 'x' }).expect(403);
      await admin.send('post', remove, body).expect(204);
      await admin.send('post', remove, body).expect(404);
      await owner.send('get', path).expect(404);
      await hears.next('server:changed');
      expect(await mailTo(owner.email, 'Your Eclipse server was removed')).toContain(
        'Organized raids',
      );
      // What was reported is still there to be read.
      expect(await platformReports(admin, `userId=${message.author.id}`)).toMatchObject([
        { snapshot: 'Buy my coins', server: null },
      ]);
    });
  });

  it('forgets a closed report after half a year, and an open one never', async () => {
    const { member, author, message } = await scene();
    await reportMessage(member, message).expect(204);
    await report(member, { type: 'USER', targetId: idOf(author) }).expect(204);
    const reporterId = idOf(member);
    const long = new Date(Date.now() - 181 * 24 * 60 * 60 * 1000);
    await prisma.report.updateMany({
      where: { reporterId, targetType: 'USER' },
      data: { status: 'RESOLVED', resolvedAt: long, createdAt: long },
    });
    await prisma.report.updateMany({
      where: { reporterId, targetType: 'MESSAGE' },
      data: { createdAt: long },
    });
    await app.get(ReportsService).forgetOld();
    expect(await prisma.report.findMany({ where: { reporterId } })).toMatchObject([
      { targetType: 'MESSAGE' },
    ]);
  });
});
