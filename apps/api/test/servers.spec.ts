import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  channelListSchema,
  channelPermissions,
  foldOverrides,
  type Override,
  type OverrideChange,
  type Permission,
  type Role,
} from '@eclipse/shared';
import type { Response } from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { RemovalService } from '../src/removal/removal.service.js';
import { createTestApp } from './create-test-app.js';
import { idOf, PASSWORD, Person } from './person.js';
import { createServer } from './server-setup.js';

const codeOf = (response: Response) => (response.body as { error: { code: string } }).error.code;

describe('servers', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const join = () => new Person(app).join();

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());

  const setup = () => createServer(app);

  describe('profile', () => {
    it('changes only what is named, and refuses disguised names', async () => {
      const kaan = await join();
      const patch = (body: object) => kaan.send('patch', '/users/me/profile', body);
      await patch({ displayName: ' Kaan ', bio: 'Hi', accentColor: '#9583F5' }).expect(200);
      const changed = await patch({ bio: '', platformRole: 'ADMIN', username: 'x' }).expect(200);
      expect(changed.body).toMatchObject({
        displayName: 'Kaan',
        bio: null,
        accentColor: '#9583f5',
        username: kaan.username,
        platformRole: 'USER',
      });
      for (const displayName of ['', '\u200b', 'a\u202eb', 'a\nb', 'x'.repeat(49)]) {
        await patch({ displayName }).expect(400);
      }
      await patch({ accentColor: 'red;}' }).expect(400);
    });
  });

  it('starts with roles and channels, and lists only for members', async () => {
    const { owner, id, view } = await setup();
    const server = await view();
    expect(server.roles.map(({ kind }) => kind)).toEqual(['ADMINISTRATOR', 'MODERATOR', 'MEMBER']);
    expect(server.channels.map(({ type }) => type)).toEqual(['TEXT', 'VOICE']);
    const list = async (who: Person) =>
      ((await who.send('get', '/servers').expect(200)).body as { servers: { id: string }[] })
        .servers;
    expect((await list(owner)).map((s) => s.id)).toEqual([id]);
    expect(await list(await join())).toEqual([]);
  });

  it('hides everything from outsiders', async () => {
    const { owner, id, path, view, invite } = await setup();
    await invite();
    const server = await view();
    const [channel] = server.channels;
    const role = server.roles[0]?.id ?? '';
    const invitation = await prisma.invitation.findFirstOrThrow({ where: { serverId: id } });
    const outsider = await join();
    const calls: [Parameters<Person['send']>[0], string, object?][] = [
      ['get', path],
      ['patch', path, { name: 'x' }],
      ['put', `${path}/icon`, { fileId: null }],
      ['post', `${path}/delete`, { currentPassword: PASSWORD }],
      ['post', `${path}/transfer`, { userId: idOf(outsider), currentPassword: PASSWORD }],
      ['post', `${path}/leave`],
      ['get', `${path}/members`],
      ['patch', `${path}/members/${idOf(owner)}`, { nickname: 'x' }],
      ['delete', `${path}/members/${idOf(owner)}`],
      ['patch', `${path}/members/${idOf(outsider)}/roles`, { add: [role] }],
      ['get', `${path}/bans`],
      ['put', `${path}/bans/${idOf(owner)}`, {}],
      ['delete', `${path}/bans/${idOf(owner)}`],
      ['get', `${path}/invitations`],
      ['post', `${path}/invitations`, {}],
      ['delete', `${path}/invitations/${invitation.id}`],
      ['post', `${path}/roles`, { name: 'x' }],
      ['put', `${path}/roles/order`, { roleIds: [] }],
      ['patch', `${path}/roles/${role}`, { name: 'x' }],
      ['delete', `${path}/roles/${role}`],
      ['post', `${path}/channels`, { type: 'TEXT', name: 'x' }],
      ['put', `${path}/channels/order`, { channels: [] }],
      ['patch', `/channels/${channel?.id ?? ''}`, { name: 'x' }],
      ['delete', `/channels/${channel?.id ?? ''}`],
      ['get', `/channels/${channel?.id ?? ''}/permissions`],
      [
        'patch',
        `/channels/${channel?.id ?? ''}/permissions`,
        { changes: [{ roleId: role, userId: null, permission: 'SPEAK', effect: 'ALLOW' }] },
      ],
    ];
    for (const [method, url, body] of calls) {
      const answer = await outsider.send(method, url, body);
      expect([method, url, answer.status]).toEqual([method, url, 404]);
      // The same as for a server that does not exist.
      const missing = url.replace(id, randomUUID()).replace(channel?.id ?? '-', randomUUID());
      expect((await outsider.send(method, missing, body)).body).toEqual(answer.body);
    }
    expect(await view()).toEqual(server);
  });

  it('gives plain members no management rights', async () => {
    const { owner, path, view, addMember } = await setup();
    const [member, other] = [await addMember(), await addMember()];
    const { channels, roles } = await view(member);
    const [channel] = channels;
    const calls: [Parameters<Person['send']>[0], string, object?][] = [
      ['patch', path, { name: 'x' }],
      ['put', `${path}/icon`, { fileId: null }],
      ['post', `${path}/delete`, { currentPassword: PASSWORD }],
      ['post', `${path}/transfer`, { userId: idOf(member), currentPassword: PASSWORD }],
      ['patch', `${path}/members/${idOf(other)}`, { nickname: 'x' }],
      ['delete', `${path}/members/${idOf(other)}`],
      ['patch', `${path}/members/${idOf(member)}/roles`, { add: [roles[0]?.id] }],
      ['get', `${path}/bans`],
      ['put', `${path}/bans/${idOf(owner)}`, {}],
      ['get', `${path}/invitations`],
      ['post', `${path}/invitations`, {}],
      ['post', `${path}/roles`, { name: 'x' }],
      ['patch', `${path}/roles/${roles[2]?.id ?? ''}`, { permissions: ['ADMINISTRATOR'] }],
      ['post', `${path}/channels`, { type: 'TEXT', name: 'x' }],
      ['patch', `/channels/${channel?.id ?? ''}`, { name: 'x' }],
      ['delete', `/channels/${channel?.id ?? ''}`],
      ['get', `/channels/${channel?.id ?? ''}/permissions`],
    ];
    for (const [method, url, body] of calls) {
      const answer = await member.send(method, url, body);
      expect([method, url, answer.status]).toEqual([method, url, 403]);
    }
    await member.send('patch', `${path}/members/${idOf(member)}`, { nickname: 'Me' }).expect(204);
  });

  describe('escalation', () => {
    it('lets a role manager grant only what they have, below themselves', async () => {
      const { path, view, addMember, addRole, assign, memberRole } = await setup();
      const low = await addRole([], 'Low');
      const strong = await addRole(['BAN_MEMBERS'], 'Strong');
      const manage = await addRole(['MANAGE_ROLES', 'KICK_MEMBERS'], 'Manager');
      const { roles } = await view();
      // Manager above Strong above Low, below the built-in two.
      const order = [roles[0], roles[1], manage, strong, low].map((role) => role?.id);
      const [manager, target] = [await addMember(), await addMember()];
      await assign(manager, manage);
      const put = (roleIds: (string | undefined)[]) =>
        manager.send('put', `${path}/roles/order`, { roleIds });
      // The order is the owner's to set first: new roles start at the bottom.
      expect((await view()).roles.map(({ name }) => name)).toEqual([
        'Administrator',
        'Moderator',
        'Low',
        'Strong',
        'Manager',
        'Member',
      ]);
      await put(order).expect(403);

      const give = (who: Person, ...ids: string[]) =>
        manager.send('patch', `${path}/members/${idOf(who)}/roles`, { add: ids });
      await give(target, low.id).expect(403);
      await give(manager, strong.id).expect(403);
      await manager.send('patch', `${path}/roles/${manage.id}`, { permissions: [] }).expect(403);
      const edit = (permissions: Permission[]) =>
        manager.send('patch', `${path}/roles/${memberRole.id}`, { permissions });
      await edit([...memberRole.permissions, 'BAN_MEMBERS']).expect(403);
      await edit([...memberRole.permissions, 'KICK_MEMBERS']).expect(200);
      const create = (permissions: Permission[]) =>
        manager.send('post', `${path}/roles`, { name: 'New', permissions });
      await create(['BAN_MEMBERS']).expect(403);
      await create(['ADMINISTRATOR']).expect(403);
      const mine = (await create(['KICK_MEMBERS']).expect(201)).body as Role;
      await give(target, mine.id).expect(204);
    });

    it('needs a right to take it away, too', async () => {
      const { owner, path, view, addMember, addRole, assign } = await setup();
      const strong = await addRole(['BAN_MEMBERS'], 'Strong');
      const manage = await addRole(['MANAGE_ROLES'], 'Manager');
      const { roles } = await view();
      await owner
        .send('put', `${path}/roles/order`, {
          roleIds: [roles[0]?.id, roles[1]?.id, manage.id, strong.id],
        })
        .expect(200);
      const [manager, target] = [await addMember(), await addMember()];
      await assign(manager, manage);
      await assign(target, strong);
      await manager
        .send('patch', `${path}/members/${idOf(target)}/roles`, { remove: [strong.id] })
        .expect(403);
      await manager.send('delete', `${path}/roles/${strong.id}`).expect(403);
      await manager.send('patch', `${path}/roles/${strong.id}`, { permissions: [] }).expect(403);
    });

    it('keeps ADMINISTRATOR in the owner’s hands', async () => {
      const { owner, path, view, addMember, assign, memberRole } = await setup();
      const [admin, other] = [await addMember(), await addMember()];
      const [adminRole, moderator] = (await view()).roles as [Role, Role];
      await assign(admin, adminRole);
      const roles = (who: Person, ...roleIds: string[]) =>
        admin.send('patch', `${path}/members/${idOf(who)}/roles`, { add: roleIds });
      await roles(other, adminRole.id).expect(403);
      await roles(other, moderator.id).expect(204);
      await admin
        .send('patch', `${path}/roles/${moderator.id}`, { permissions: ['ADMINISTRATOR'] })
        .expect(403);
      await admin.send('delete', `${path}/members/${idOf(owner)}`).expect(403);
      await admin.send('put', `${path}/bans/${idOf(owner)}`, {}).expect(403);
      await admin.send('post', `${path}/delete`, { currentPassword: PASSWORD }).expect(403);
      // Not even the owner makes everybody an administrator.
      await owner
        .send('patch', `${path}/roles/${memberRole.id}`, { permissions: ['ADMINISTRATOR'] })
        .expect(403);
    });

    it('protects equals from each other', async () => {
      const { path, view, addMember, assign } = await setup();
      const [one, two] = [await addMember(), await addMember()];
      const moderator = (await view()).roles[1] as Role;
      await assign(one, moderator);
      await assign(two, moderator);
      await one.send('delete', `${path}/members/${idOf(two)}`).expect(403);
      await one.send('put', `${path}/bans/${idOf(two)}`, {}).expect(403);
      await one.send('patch', `${path}/members/${idOf(two)}`, { nickname: 'x' }).expect(403);
    });

    it('refuses roles and channels of another server', async () => {
      const [here, there] = [await setup(), await setup()];
      const foreign = await there.addRole([]);
      const category = await there.addChannel({ type: 'CATEGORY' });
      const member = await here.addMember();
      const { owner, path } = here;
      await owner
        .send('patch', `${path}/members/${idOf(member)}/roles`, { add: [foreign.id] })
        .expect(404);
      await owner.send('patch', `${path}/roles/${foreign.id}`, { name: 'x' }).expect(404);
      await owner
        .send('post', `${path}/channels`, { type: 'TEXT', name: 'x', parentId: category.id })
        .expect(404);
      const channel = await here.addChannel({});
      const deny = { permission: 'VIEW_CHANNEL', effect: 'DENY' } as const;
      await here.setOverrides(channel, [{ ...deny, roleId: foreign.id }]).expect(404);
      await here.setOverrides(channel, [{ ...deny, userId: idOf(there.owner) }]).expect(404);
    });

    it('settles a demotion and a grant at the same moment one after the other', async () => {
      const { owner, path, addMember, addRole, assign, memberRole } = await setup();
      const manage = await addRole(['MANAGE_ROLES', 'KICK_MEMBERS']);
      const manager = await addMember();
      for (let round = 0; round < 5; round++) {
        await assign(manager, manage);
        await owner
          .send('patch', `${path}/roles/${memberRole.id}`, { permissions: [] })
          .expect(200);
        const [demoted, granted] = await Promise.all([
          owner.send('patch', `${path}/members/${idOf(manager)}/roles`, { remove: [manage.id] }),
          manager.send('patch', `${path}/roles/${memberRole.id}`, {
            permissions: ['MANAGE_ROLES'],
          }),
        ]);
        expect(demoted.status).toBe(204);
        // Either it came first and counted, or it came second and did not.
        expect([200, 403]).toContain(granted.status);
        const stored = await prisma.rolePermission.count({ where: { roleId: memberRole.id } });
        expect(stored).toBe(granted.status === 200 ? 1 : 0);
      }
    });
  });

  describe('channels', () => {
    it('shows private ones only to those allowed', async () => {
      const { path, view, addMember, addRole, assign, addChannel, setOverrides, memberRole } =
        await setup();
      const staff = await addRole([], 'Staff');
      const [insider, outsider] = [await addMember(), await addMember()];
      await assign(insider, staff);
      const category = await addChannel({ type: 'CATEGORY', name: 'staff' });
      const secret = await addChannel({ name: 'secret', parentId: category.id });
      await setOverrides(category, [
        { roleId: memberRole.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
        { roleId: staff.id, permission: 'VIEW_CHANNEL', effect: 'ALLOW' },
      ]).expect(200);
      const names = async (who: Person) => (await view(who)).channels.map(({ name }) => name);
      expect(await names(insider)).toContain('secret');
      expect(await names(outsider)).toEqual(['general', 'Lounge']);
      const hidden = await outsider.send('patch', `/channels/${secret.id}`, { name: 'x' });
      expect(hidden.status).toBe(404);
      expect(JSON.stringify((await outsider.send('get', path)).body)).not.toContain(secret.id);
    });

    it('are listed over all servers, without what is hidden', async () => {
      const [here, there] = [await setup(), await setup()];
      const member = await here.addMember();
      await there.addMember(member);
      const secret = await here.addChannel({ name: 'secret' });
      await here.addChannel({ name: 'Folder', type: 'CATEGORY' });
      await here
        .setOverrides(secret, [
          { roleId: here.memberRole.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
        ])
        .expect(200);
      const names = async (who: Person) => {
        const answer = await who.send('get', '/channels').expect(200);
        return channelListSchema
          .parse(answer.body)
          .channels.map(
            ({ serverId, name }) => `${serverId === here.id ? 'here' : 'there'} ${name}`,
          )
          .sort();
      };
      expect(await names(member)).toEqual([
        'here Lounge',
        'here general',
        'there Lounge',
        'there general',
      ]);
      expect(await names(here.owner)).toEqual(['here Lounge', 'here general', 'here secret']);
      expect(await names(await join())).toEqual([]);
    });

    it('stay private when their category is deleted or they are moved out', async () => {
      const { owner, path, view, addMember, addChannel, setOverrides, memberRole } = await setup();
      const member = await addMember();
      const category = await addChannel({ type: 'CATEGORY', name: 'private' });
      const [first, second] = [
        await addChannel({ name: 'first', parentId: category.id }),
        await addChannel({ name: 'second', parentId: category.id }),
      ];
      await setOverrides(category, [
        { roleId: memberRole.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
      ]).expect(200);
      const order = (await view()).channels.map(({ id, parentId }) => ({
        id,
        parentId: id === first.id ? null : parentId,
      }));
      await owner.send('put', `${path}/channels/order`, { channels: order }).expect(200);
      await owner.send('delete', `/channels/${category.id}`).expect(204);
      const all = (await view()).channels;
      expect(all.filter(({ id }) => id === first.id || id === second.id)).toEqual([
        expect.objectContaining({ parentId: null }),
        expect.objectContaining({ parentId: null }),
      ]);
      expect((await view(member)).channels.map(({ name }) => name)).toEqual(['general', 'Lounge']);
    });

    it('never open up when folded, whatever the overrides', () => {
      const permissions = ['VIEW_CHANNEL', 'SEND_MESSAGES'] as const;
      const targets = [
        { roleId: 'everyone', userId: null },
        { roleId: 'a', userId: null },
        { roleId: 'b', userId: null },
        { roleId: null, userId: 'me' },
      ];
      const slots = targets.length * permissions.length;
      // Every combination for one permission, with the other one varying along.
      const layer = (seed: number): Override[] =>
        Array.from({ length: slots }, (_, slot) => {
          const state = Math.floor(seed / 3 ** (slot % targets.length)) % 3;
          const permission = permissions[slot < targets.length ? 0 : 1];
          const target = targets[(slot + (slot < targets.length ? 0 : 1)) % targets.length];
          return state === 0 || !target
            ? []
            : [
                {
                  ...target,
                  permission,
                  effect: state === 1 ? ('ALLOW' as const) : ('DENY' as const),
                },
              ];
        }).flat();
      for (const base of [[], [...permissions]]) {
        const subject = {
          userId: 'me',
          isOwner: false,
          memberRole: { id: 'everyone', permissions: base },
          roles: [
            { id: 'a', permissions: [] },
            { id: 'b', permissions: [] },
          ],
        };
        for (let category = 0; category < 81; category++) {
          for (let channel = 0; channel < 81; channel++) {
            const [outer, inner] = [layer(category), layer(channel)];
            const before = channelPermissions(subject, [outer, inner]);
            const after = channelPermissions(subject, [foldOverrides(outer, inner)]);
            const gained = [...after].filter((permission) => !before.has(permission));
            if (gained.length > 0) expect({ outer, inner, gained }).toBeNull();
          }
        }
      }
    });

    it('limits overrides to rights the actor has there', async () => {
      const { view, addMember, addRole, assign, addChannel, setOverrides, memberRole } =
        await setup();
      const manage = await addRole(['MANAGE_ROLES']);
      const manager = await addMember();
      await assign(manager, manage);
      const channel = await addChannel({});
      const entry = (permission: OverrideChange['permission'], target: Partial<OverrideChange>) => [
        { ...target, permission, effect: 'ALLOW' as const },
      ];
      const role = { roleId: memberRole.id };
      await setOverrides(channel, entry('MANAGE_MESSAGES', role), manager).expect(403);
      await setOverrides(channel, entry('SPEAK', { userId: idOf(manager) }), manager).expect(403);
      await setOverrides(channel, entry('SPEAK', { roleId: manage.id }), manager).expect(403);
      await setOverrides(channel, entry('SPEAK', role), manager).expect(200);
      await setOverrides(channel, entry('KICK_MEMBERS' as 'SPEAK', role)).expect(400);
      expect((await view(manager)).channels.find(({ id }) => id === channel.id)).toBeDefined();

      // Losing a right in the channel also loses the right to hand it back.
      await setOverrides(channel, [
        { roleId: manage.id, permission: 'SEND_MESSAGES', effect: 'DENY' },
      ]).expect(200);
      await setOverrides(
        channel,
        [{ roleId: memberRole.id, permission: 'SEND_MESSAGES', effect: 'DENY' }],
        manager,
      ).expect(403);
    });

    it('keep hidden channels in place, and notice a stale order', async () => {
      const { owner, path, view, addMember, addRole, assign, addChannel, setOverrides } =
        await setup();
      const manager = await addMember();
      const role = await addRole(['MANAGE_CHANNELS']);
      await assign(manager, role);
      const hidden = await addChannel({ name: 'hidden' });
      await setOverrides(hidden, [
        { roleId: role.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
      ]).expect(200);
      const seen = (await view(manager)).channels.map(({ id, parentId }) => ({ id, parentId }));
      const put = (channels: object[]) =>
        manager.send('put', `${path}/channels/order`, { channels });
      expect((await put([...seen].reverse()).expect(200)).text).not.toContain(hidden.id);
      expect(codeOf(await put(seen.slice(1)).expect(409))).toBe('OUT_OF_DATE');
      expect(codeOf(await put([...seen, { id: hidden.id, parentId: null }]).expect(409))).toBe(
        'OUT_OF_DATE',
      );
      await put(seen.map(({ id }) => ({ id, parentId: seen[0]?.id }))).expect(404);
      expect((await view(owner)).channels.map(({ name }) => name)).toEqual([
        'Lounge',
        'general',
        'hidden',
      ]);
    });
  });

  describe('invitations', () => {
    it('work until used up, revoked or expired, with one answer for all', async () => {
      const { owner, id, path, invite } = await setup();
      const code = await invite({ maxUses: 1 });
      const [first, second] = await Promise.all([join(), join()]);
      const preview = await first.send('get', `/invitations/${code}`).expect(200);
      expect(preview.body).toEqual({
        serverName: 'Umbra',
        description: null,
        icon: null,
        memberCount: 1,
        serverId: null,
      });
      const answers = await Promise.all(
        [first, second].map((who) => who.send('post', `/invitations/${code}/accept`)),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 404]);
      const winner = answers[0]?.status === 200 ? first : second;
      const loser = winner === first ? second : first;
      // Again as a member: no second use, no error once somebody has it open twice.
      const open = await invite({ maxUses: 5 });
      await winner.send('post', `/invitations/${open}/accept`).expect(200);
      const row = await prisma.invitation.findUniqueOrThrow({ where: { code: open } });
      expect(row.useCount).toBe(0);

      await owner.send('delete', `${path}/invitations/${row.id}`).expect(204);
      const late = await invite();
      await prisma.invitation.update({ where: { code: late }, data: { expiresAt: new Date(0) } });
      const bodies = [];
      for (const value of [code, open, late, 'A'.repeat(12)]) {
        bodies.push((await loser.send('get', `/invitations/${value}`).expect(404)).body as unknown);
        await loser.send('post', `/invitations/${value}/accept`).expect(404);
      }
      expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
      expect(await prisma.serverMember.count({ where: { serverId: id } })).toBe(2);
    });

    it('do not let a banned person back in', async () => {
      const { owner, path, invite, addMember } = await setup();
      const member = await addMember();
      const code = await invite();
      await owner.send('put', `${path}/bans/${idOf(member)}`, { reason: 'Spam' }).expect(204);
      await member.send('get', path).expect(404);
      expect(codeOf(await member.send('post', `/invitations/${code}/accept`).expect(404))).toBe(
        'INVITATION_INVALID',
      );
      expect((await owner.send('get', `${path}/bans`)).body).toMatchObject({
        bans: [{ userId: idOf(member), reason: 'Spam' }],
      });
      await owner.send('delete', `${path}/bans/${idOf(member)}`).expect(204);
      await member.send('post', `/invitations/${code}/accept`).expect(200);
    });

    it('never let a ban and an accept both win', async () => {
      const { owner, id, path, invite, addMember } = await setup();
      for (let round = 0; round < 5; round++) {
        // Known here, or there would be nobody to ban.
        const [person, code] = [await addMember(), await invite()];
        await person.send('post', `${path}/leave`).expect(204);
        await Promise.all([
          person.send('post', `/invitations/${code}/accept`),
          owner.send('put', `${path}/bans/${idOf(person)}`, {}).expect(204),
        ]);
        expect(
          await prisma.serverMember.count({ where: { serverId: id, userId: idOf(person) } }),
        ).toBe(0);
      }
    });
  });

  describe('members and ownership', () => {
    it('lists in pages and finds by name, without wildcards', async () => {
      const { path, owner, addMember } = await setup();
      const people = [owner, await addMember(), await addMember()];
      const get = async (query: string) =>
        (await owner.send('get', `${path}/members${query}`).expect(200)).body as {
          items: { userId: string }[];
          nextCursor: string | null;
        };
      const first = await get('?limit=2');
      const rest = await get(`?limit=2&after=${first.nextCursor ?? ''}`);
      expect(rest.nextCursor).toBeNull();
      expect([...first.items, ...rest.items].map(({ userId }) => userId).sort()).toEqual(
        people.map(idOf).sort(),
      );
      const found = await get(`?q=${people[1]?.username.toUpperCase() ?? ''}`);
      expect(found.items.map(({ userId }) => userId)).toEqual([idOf(people[1] as Person)]);
      expect((await get('?q=%25')).items).toEqual([]);
      expect(JSON.stringify(first)).not.toContain('@test.example');
    });

    it('transfers with the password, to a member only', async () => {
      const { owner, path, view, addMember } = await setup();
      const [heir, stranger] = [await addMember(), await join()];
      const transfer = (who: Person, currentPassword = PASSWORD) =>
        owner.send('post', `${path}/transfer`, { userId: idOf(who), currentPassword });
      expect(codeOf(await transfer(heir, 'wrong').expect(403))).toBe('WRONG_PASSWORD');
      await transfer(stranger).expect(404);
      await owner.send('post', `${path}/leave`).expect(403);
      await transfer(heir).expect(204);
      expect((await view()).ownerId).toBe(idOf(heir));
      await transfer(heir).expect(403);
      await owner.send('post', `${path}/leave`).expect(204);
      await owner.send('get', path).expect(404);
    });

    it('never leaves a server with a deleted owner', async () => {
      const { owner, id, path, addMember } = await setup();
      const heir = await addMember();
      const [transfer, deletion] = await Promise.all([
        owner.send('post', `${path}/transfer`, { userId: idOf(heir), currentPassword: PASSWORD }),
        heir.send('post', '/auth/delete-account', { currentPassword: PASSWORD }),
      ]);
      expect([
        [204, 409],
        [404, 204],
      ]).toContainEqual([transfer.status, deletion.status]);
      const { owner: row } = await prisma.server.findUniqueOrThrow({
        where: { id },
        include: { owner: true },
      });
      expect(row.status).toBe('ACTIVE');
    });

    it('deletes with the password, and everything in it', async () => {
      const { owner, id, path, view, invite, addMember } = await setup();
      const [member, outsider] = [await addMember(), await join()];
      const code = await invite();
      const [channel] = (await view()).channels;
      const messages = `/places/${channel?.id ?? ''}/messages`;
      const said = await member
        .send('post', messages, { content: 'Hello', clientNonce: randomUUID() })
        .expect(201);
      const report = { type: 'SERVER', targetId: id, reason: 'SPAM', to: 'PLATFORM' };
      await member.send('post', '/reports', report).expect(204);
      await owner.send('post', `${path}/delete`, { currentPassword: 'wrong' }).expect(403);
      await owner.send('post', `${path}/delete`, { currentPassword: PASSWORD }).expect(204);

      // At once, although nothing is erased yet.
      for (const who of [owner, member]) {
        await who.send('get', path).expect(404);
        await who.send('get', messages).expect(404);
        expect((await who.send('get', '/servers').expect(200)).body).toEqual({ servers: [] });
        expect((await who.send('get', '/channels').expect(200)).body).toEqual({ channels: [] });
      }
      await owner.send('post', `${path}/delete`, { currentPassword: PASSWORD }).expect(404);
      await outsider.send('get', `/invitations/${code}`).expect(404);
      await outsider.send('post', `/invitations/${code}/accept`).expect(404);
      // Its owner is free to go.
      await owner.send('post', '/auth/delete-account', { currentPassword: PASSWORD }).expect(204);

      await app.get(RemovalService).run();
      expect(await prisma.server.findUnique({ where: { id } })).toBeNull();
      expect(await prisma.channel.count({ where: { serverId: id } })).toBe(0);
      expect(await prisma.serverMember.count({ where: { serverId: id } })).toBe(0);
      const { id: messageId } = said.body as { id: string };
      expect(await prisma.message.findUnique({ where: { id: messageId } })).toBeNull();
      expect(
        await prisma.report.count({ where: { reporterId: idOf(member), targetServerId: null } }),
      ).toBe(1);
      const audit = await prisma.auditLog.findMany({ where: { userId: idOf(owner) } });
      expect(audit).toContainEqual(expect.objectContaining({ event: 'server.deleted' }));
    });

    it('hides a deleted channel at once, and erases it afterwards', async () => {
      const { owner, path, view, addMember, addChannel } = await setup();
      const member = await addMember();
      const [category, before] = [
        await addChannel({ type: 'CATEGORY', name: 'old' }),
        (await view()).channels.length,
      ];
      const channel = await addChannel({ name: 'gone', parentId: category.id });
      const messages = `/places/${channel.id}/messages`;
      const said = await member
        .send('post', messages, { content: 'zebra', clientNonce: randomUUID() })
        .expect(201);
      const { id: messageId } = said.body as { id: string };
      await owner.send('delete', `/channels/${channel.id}`).expect(204);

      expect((await view()).channels).toHaveLength(before);
      await owner.send('delete', `/channels/${channel.id}`).expect(404);
      await owner.send('get', `/channels/${channel.id}/permissions`).expect(404);
      await member.send('get', messages).expect(404);
      await member
        .send('post', messages, { content: 'late', clientNonce: randomUUID() })
        .expect(404);
      await member.send('delete', `/messages/${messageId}`).expect(404);
      const found = await member.send('get', `${path}/search?q=zebra`).expect(200);
      expect((found.body as { items: unknown[] }).items).toEqual([]);
      const log = await owner.send('get', `${path}/moderation-log`).expect(200);
      expect(JSON.stringify(log.body)).not.toContain(channel.id);

      await app.get(RemovalService).run();
      expect(await prisma.channel.findUnique({ where: { id: channel.id } })).toBeNull();
      expect(await prisma.message.findUnique({ where: { id: messageId } })).toBeNull();
      expect(await prisma.channel.findUnique({ where: { id: category.id } })).not.toBeNull();
    });

    it('records what moderators do', async () => {
      const { owner, id, path, addMember } = await setup();
      const member = await addMember();
      await owner.send('delete', `${path}/members/${idOf(member)}`).expect(204);
      const [entry] = await prisma.moderationLog.findMany({
        where: { serverId: id, action: { not: 'INVITATION_CREATED' } },
      });
      expect(entry).toMatchObject({ action: 'MEMBER_KICKED', targetUserId: idOf(member) });
    });
  });

  // Each of these was possible before a review found it.
  describe('ways around the rules', () => {
    it('an ID in capitals is the same person', async () => {
      const { owner, path, view, addMember, assign } = await setup();
      const moderator = await addMember();
      await assign(moderator, (await view()).roles[1] as Role);
      const shouted = idOf(owner).toUpperCase();
      await moderator.send('delete', `${path}/members/${shouted}`).expect(403);
      await moderator.send('put', `${path}/bans/${shouted}`, {}).expect(403);
      await owner.send('get', path.toUpperCase().replace('/SERVERS', '/servers')).expect(200);
    });

    it('a role cannot be handed on with channel rights the actor lacks', async () => {
      const {
        owner,
        path,
        view,
        addMember,
        addRole,
        assign,
        addChannel,
        setOverrides,
        memberRole,
      } = await setup();
      const staff = await addRole([], 'Staff');
      const muted = await addRole([], 'Muted');
      const manage = await addRole(['MANAGE_ROLES'], 'Manager');
      const { roles } = await view();
      const order = [roles[0], roles[1], manage, staff, muted].map((role) => role?.id);
      await owner.send('put', `${path}/roles/order`, { roleIds: order }).expect(200);
      const secret = await addChannel({ name: 'secret' });
      await setOverrides(secret, [
        { roleId: memberRole.id, permission: 'VIEW_CHANNEL', effect: 'DENY' },
        { roleId: staff.id, permission: 'VIEW_CHANNEL', effect: 'ALLOW' },
      ]).expect(200);
      const open = await addChannel({ name: 'open' });
      await setOverrides(open, [
        { roleId: muted.id, permission: 'SEND_MESSAGES', effect: 'DENY' },
      ]).expect(200);
      const manager = await addMember();
      await assign(manager, manage, muted);
      const own = `${path}/members/${idOf(manager)}/roles`;
      await manager.send('patch', own, { add: [staff.id] }).expect(403);
      await manager.send('patch', own, { remove: [muted.id] }).expect(403);
      await manager.send('delete', `${path}/roles/${muted.id}`).expect(403);
      await manager.send('delete', `${path}/roles/${staff.id}`).expect(403);
      expect((await view(manager)).channels.map(({ name }) => name)).not.toContain('secret');
    });

    it('a move into a category cannot hand out what the category allows', async () => {
      const { path, view, addMember, addRole, assign, addChannel, setOverrides } = await setup();
      const helper = await addRole(['MANAGE_CHANNELS'], 'Helper');
      const generous = await addChannel({ type: 'CATEGORY', name: 'generous' });
      await setOverrides(generous, [
        { roleId: helper.id, permission: 'MANAGE_MESSAGES', effect: 'ALLOW' },
      ]).expect(200);
      const closed = await addChannel({ type: 'CATEGORY', name: 'closed' });
      await setOverrides(closed, [
        { roleId: helper.id, permission: 'MANAGE_CHANNELS', effect: 'DENY' },
      ]).expect(200);
      const plain = await addChannel({ type: 'CATEGORY', name: 'plain' });
      const person = await addMember();
      await assign(person, helper);
      const { channels } = await view(person);
      const general = channels.find(({ name }) => name === 'general');
      const move = (parentId: string) =>
        person.send('put', `${path}/channels/order`, {
          channels: channels.map((entry) => ({
            id: entry.id,
            parentId: entry === general ? parentId : entry.parentId,
          })),
        });
      await move(generous.id).expect(403);
      await move(closed.id).expect(403);
      await person
        .send('post', `${path}/channels`, { type: 'TEXT', name: 'x', parentId: closed.id })
        .expect(403);
      await move(plain.id).expect(200);
    });

    it('leaving and coming back does not lift a personal denial', async () => {
      const { path, view, addMember, addChannel, setOverrides } = await setup();
      const member = await addMember();
      const channel = await addChannel({ name: 'not for them' });
      const entry = { userId: idOf(member), permission: 'VIEW_CHANNEL' } as const;
      await setOverrides(channel, [
        { ...entry, effect: 'DENY' },
        { ...entry, permission: 'SPEAK', effect: 'ALLOW' },
      ]).expect(200);
      await member.send('post', `${path}/leave`).expect(204);
      // Nothing new for somebody who is gone, but the denial can be lifted.
      await setOverrides(channel, [{ ...entry, permission: 'SPEAK', effect: 'DENY' }]).expect(404);
      await addMember(member);
      const names = async () => (await view(member)).channels.map(({ name }) => name);
      expect(await names()).toEqual(['general', 'Lounge']);
      expect(
        await prisma.channelPermission.count({ where: { channelId: channel.id, effect: 'ALLOW' } }),
      ).toBe(0);
      await setOverrides(channel, [{ ...entry, effect: null }]).expect(200);
      expect(await names()).toContain('not for them');
    });

    it('two people who edit permissions at once do not undo each other', async () => {
      const { addChannel, setOverrides, memberRole } = await setup();
      const channel = await addChannel({});
      const entry = { roleId: memberRole.id, effect: 'DENY' } as const;
      await Promise.all([
        setOverrides(channel, [{ ...entry, permission: 'VIEW_CHANNEL' }]).expect(200),
        setOverrides(channel, [{ ...entry, permission: 'SPEAK' }]).expect(200),
      ]);
      expect(await prisma.channelPermission.count({ where: { channelId: channel.id } })).toBe(2);
    });

    it('a ban does not reveal who has an account', async () => {
      const { owner, path, addMember } = await setup();
      const [stranger, left] = [await join(), await addMember()];
      const unknown = await owner.send('put', `${path}/bans/${randomUUID()}`, {}).expect(404);
      const known = await owner.send('put', `${path}/bans/${idOf(stranger)}`, {}).expect(404);
      expect(known.body).toEqual(unknown.body);
      await left.send('post', `${path}/leave`).expect(204);
      await owner.send('put', `${path}/bans/${idOf(left)}`, {}).expect(204);
    });

    it('used-up invitations do not count against the limit', async () => {
      const { owner, id, path, invite } = await setup();
      await prisma.invitation.createMany({
        data: Array.from({ length: 100 }, () => ({
          serverId: id,
          code: randomUUID().replaceAll('-', '').slice(0, 12),
          maxUses: 1,
          useCount: 1,
        })),
      });
      await invite();
      await prisma.invitation.updateMany({ where: { serverId: id }, data: { useCount: 0 } });
      expect(codeOf(await owner.send('post', `${path}/invitations`, {}).expect(409))).toBe(
        'LIMIT_REACHED',
      );
    });

    it('text the database cannot store is refused, not an error', async () => {
      const { owner, path } = await setup();
      await owner.send('patch', '/users/me/profile', { bio: 'a\u0000b' }).expect(400);
      await owner.send('patch', '/users/me/profile', { bio: 'a\n\tb' }).expect(200);
      await owner.send('get', `${path}/members?q=%00`).expect(400);
    });

    it('a kick and the deletion of the account do not block each other', async () => {
      const { owner, path, addMember } = await setup();
      for (let round = 0; round < 5; round++) {
        const member = await addMember();
        const [kick, deletion] = await Promise.all([
          owner.send('delete', `${path}/members/${idOf(member)}`),
          member.send('post', '/auth/delete-account', { currentPassword: PASSWORD }),
        ]);
        expect([204, 404]).toContain(kick.status);
        expect(deletion.status).toBe(204);
      }
    });
  });
});
