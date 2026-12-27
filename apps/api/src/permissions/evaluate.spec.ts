import {
  CHANNEL_PERMISSIONS,
  channelPermissions,
  type Override,
  type Permission,
  PERMISSIONS,
  serverPermissions,
  type Subject,
} from '@eclipse/shared';
import { Permission as StoredPermission } from '../generated/prisma/enums.js';

const everyone: Permission[] = [
  'VIEW_CHANNEL',
  'SEND_MESSAGES',
  'ATTACH_FILES',
  'CONNECT',
  'SPEAK',
];
const subject = (changes: Partial<Subject> = {}): Subject => ({
  userId: 'me',
  isOwner: false,
  memberRole: { id: 'everyone', permissions: everyone },
  roles: [
    { id: 'a', permissions: [] },
    { id: 'b', permissions: [] },
  ],
  ...changes,
});
const role = (roleId: string, effect: Override['effect'], permission: Permission): Override => ({
  roleId,
  userId: null,
  permission,
  effect,
});
const member = (userId: string, effect: Override['effect'], permission: Permission): Override => ({
  roleId: null,
  userId,
  permission,
  effect,
});
const can = (permission: Permission, layers: Override[][], who = subject()) =>
  channelPermissions(who, layers).has(permission);

describe('permission evaluation', () => {
  it('knows the same permissions as the database', () => {
    expect([...PERMISSIONS].sort()).toEqual(Object.values(StoredPermission).sort());
  });

  it('adds up the permissions of all roles', () => {
    const who = subject({ roles: [{ id: 'a', permissions: ['KICK_MEMBERS'] }] });
    expect([...serverPermissions(who)].sort()).toEqual([...everyone, 'KICK_MEMBERS'].sort());
  });

  it('gives owners and administrators everything, whatever a channel denies', () => {
    const deny = [CHANNEL_PERMISSIONS.map((name) => member('me', 'DENY', name))];
    const admin = subject({ roles: [{ id: 'a', permissions: ['ADMINISTRATOR'] }] });
    for (const who of [subject({ isOwner: true }), admin]) {
      expect(serverPermissions(who).size).toBe(PERMISSIONS.length);
      expect(channelPermissions(who, deny).size).toBe(CHANNEL_PERMISSIONS.length);
    }
  });

  it.each<[string, Override[][], boolean]>([
    ['the default role can be denied', [[role('everyone', 'DENY', 'SEND_MESSAGES')]], false],
    [
      'another role beats the default role',
      [[role('a', 'ALLOW', 'SEND_MESSAGES'), role('everyone', 'DENY', 'SEND_MESSAGES')]],
      true,
    ],
    [
      'among other roles, allow beats deny in either order',
      [[role('a', 'ALLOW', 'SEND_MESSAGES'), role('b', 'DENY', 'SEND_MESSAGES')]],
      true,
    ],
    [
      'the member beats their roles',
      [[member('me', 'DENY', 'SEND_MESSAGES'), role('a', 'ALLOW', 'SEND_MESSAGES')]],
      false,
    ],
    [
      'the channel beats the category, even for a weaker target',
      [[member('me', 'ALLOW', 'SEND_MESSAGES')], [role('everyone', 'DENY', 'SEND_MESSAGES')]],
      false,
    ],
    [
      'overrides for others do nothing',
      [[role('c', 'DENY', 'SEND_MESSAGES'), member('you', 'DENY', 'SEND_MESSAGES')]],
      true,
    ],
  ])('%s', (_, layers, expected) => {
    expect(can('SEND_MESSAGES', layers)).toBe(expected);
  });

  it('leaves nothing without VIEW_CHANNEL', () => {
    const hidden = [[role('everyone', 'DENY', 'VIEW_CHANNEL'), member('me', 'ALLOW', 'SPEAK')]];
    expect(channelPermissions(subject(), hidden).size).toBe(0);
  });

  it('takes away what depends on a missing permission', () => {
    const silent = [[role('everyone', 'DENY', 'SEND_MESSAGES')]];
    expect(can('ATTACH_FILES', silent)).toBe(false);
    expect(can('SPEAK', [[role('everyone', 'DENY', 'CONNECT')]])).toBe(false);
    expect(can('SPEAK', silent)).toBe(true);
  });

  it('never yields server-wide permissions from a channel', () => {
    const who = subject({ roles: [{ id: 'a', permissions: ['BAN_MEMBERS'] }] });
    const forged = [[member('me', 'ALLOW', 'ADMINISTRATOR')]];
    expect(can('BAN_MEMBERS', [], who)).toBe(false);
    expect(channelPermissions(who, forged).has('ADMINISTRATOR')).toBe(false);
  });
});
