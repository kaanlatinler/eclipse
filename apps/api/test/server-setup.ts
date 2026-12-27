import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type Channel,
  type OverrideChange,
  type Permission,
  type Role,
  type Server,
  serverSchema,
} from '@eclipse/shared';
import { idOf, Person } from './person.js';

/** A server with an owner, and helpers to act in it. */
export async function createServer(app: NestExpressApplication) {
  const join = () => new Person(app).join();
  const owner = await join();
  const created = await owner.send('post', '/servers', { name: 'Umbra' }).expect(201);
  const { id } = serverSchema.parse(created.body);
  const path = `/servers/${id}`;
  const view = async (who = owner): Promise<Server> =>
    serverSchema.parse((await who.send('get', path).expect(200)).body);
  const invite = async (body: object = {}) =>
    ((await owner.send('post', `${path}/invitations`, body).expect(201)).body as { code: string })
      .code;
  const addMember = async (who?: Person): Promise<Person> => {
    const person = who ?? (await join());
    await person.send('post', `/invitations/${await invite()}/accept`).expect(200);
    return person;
  };
  const addRole = async (permissions: Permission[], name = 'Role'): Promise<Role> =>
    (await owner.send('post', `${path}/roles`, { name, permissions }).expect(201)).body as Role;
  const assign = (target: Person, ...roles: Role[]) =>
    owner
      .send('patch', `${path}/members/${idOf(target)}/roles`, { add: roles.map((r) => r.id) })
      .expect(204);
  const addChannel = async (body: object): Promise<Channel> =>
    (
      await owner
        .send('post', `${path}/channels`, { type: 'TEXT', name: 'room', ...body })
        .expect(201)
    ).body as Channel;
  const setOverrides = (channel: Channel, changes: Partial<OverrideChange>[], who = owner) =>
    who.send('patch', `/channels/${channel.id}/permissions`, {
      changes: changes.map((entry) => ({ roleId: null, userId: null, ...entry })),
    });
  const memberRole = (await view()).roles.at(-1) as Role;
  return {
    owner,
    id,
    path,
    view,
    invite,
    addMember,
    addRole,
    assign,
    addChannel,
    setOverrides,
    memberRole,
  };
}
