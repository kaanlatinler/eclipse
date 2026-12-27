import { z } from 'zod';

/** Every permission. The database has the same list as an enum. */
export const PERMISSIONS = [
  'ADMINISTRATOR',
  'MANAGE_SERVER',
  'MANAGE_CHANNELS',
  'MANAGE_ROLES',
  'MANAGE_MEMBERS',
  'KICK_MEMBERS',
  'BAN_MEMBERS',
  'MANAGE_INVITATIONS',
  'VIEW_CHANNEL',
  'SEND_MESSAGES',
  'ATTACH_FILES',
  'MANAGE_MESSAGES',
  'MENTION_EVERYONE',
  'CONNECT',
  'SPEAK',
  'USE_VIDEO',
  'SHARE_SCREEN',
] as const;
export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

/** The permissions that mean something inside one channel, so a channel can override them. */
export const CHANNEL_PERMISSIONS = [
  'MANAGE_CHANNELS',
  'VIEW_CHANNEL',
  'SEND_MESSAGES',
  'ATTACH_FILES',
  'MANAGE_MESSAGES',
  'MENTION_EVERYONE',
  'CONNECT',
  'SPEAK',
  'USE_VIDEO',
  'SHARE_SCREEN',
] as const satisfies readonly Permission[];
export const channelPermissionSchema = z.enum(CHANNEL_PERMISSIONS);

export interface RoleGrant {
  id: string;
  permissions: readonly Permission[];
}

/** Changes one permission for one role or one member. Exactly one of the two IDs is set. */
export interface Override {
  roleId: string | null;
  userId: string | null;
  permission: Permission;
  effect: 'ALLOW' | 'DENY';
}

export interface Subject {
  userId: string;
  isOwner: boolean;
  /** The role that every member has. */
  memberRole: RoleGrant;
  /** The member's other roles, in any order. */
  roles: readonly RoleGrant[];
}

/** What a member may do in the server as a whole. */
export function serverPermissions(subject: Subject): Set<Permission> {
  if (subject.isOwner) return new Set(PERMISSIONS);
  const granted = new Set(
    [subject.memberRole, ...subject.roles].flatMap(({ permissions }) => permissions),
  );
  return granted.has('ADMINISTRATOR') ? new Set(PERMISSIONS) : granted;
}

/**
 * What a member may do in one channel. `layers` holds the overrides of the category, if there
 * is one, and then those of the channel. A later step beats an earlier one.
 */
export function channelPermissions(
  subject: Subject,
  layers: readonly (readonly Override[])[],
): Set<Permission> {
  const base = serverPermissions(subject);
  if (base.has('ADMINISTRATOR')) return new Set(CHANNEL_PERMISSIONS);

  const granted = new Set<Permission>(CHANNEL_PERMISSIONS.filter((name) => base.has(name)));
  const otherRoles = new Set(subject.roles.map(({ id }) => id));
  for (const overrides of layers) {
    const steps = [
      overrides.filter(({ roleId }) => roleId === subject.memberRole.id),
      overrides.filter(({ roleId }) => roleId !== null && otherRoles.has(roleId)),
      overrides.filter(({ userId }) => userId === subject.userId),
    ];
    for (const step of steps) {
      // Allows come last, so within one step they beat denials.
      for (const { permission, effect } of step) if (effect === 'DENY') granted.delete(permission);
      for (const { permission, effect } of step) if (effect === 'ALLOW') granted.add(permission);
    }
  }

  // An override can only ever concern the channel, whatever is stored.
  for (const name of granted) if (!isChannelPermission(name)) granted.delete(name);
  if (!granted.has('VIEW_CHANNEL')) return new Set();
  if (!granted.has('SEND_MESSAGES')) remove(granted, 'ATTACH_FILES', 'MENTION_EVERYONE');
  if (!granted.has('CONNECT')) remove(granted, 'SPEAK', 'USE_VIDEO', 'SHARE_SCREEN');
  return granted;
}

/**
 * Folds a category's overrides into a channel that leaves it, so that nobody gains anything by
 * the move. Two layers do not always fit in one. Where they do not, the result is stricter.
 */
export function foldOverrides(
  category: readonly Override[],
  channel: readonly Override[],
): Override[] {
  const key = ({ roleId, userId, permission }: Override) =>
    `${roleId ?? ''} ${userId ?? ''} ${permission}`;
  const own = new Set(channel.map(key));
  const denied = new Set(
    channel.filter(({ effect }) => effect === 'DENY').map(({ permission }) => permission),
  );
  const inherited = category.filter(
    (override) =>
      !own.has(key(override)) && (override.effect === 'DENY' || !denied.has(override.permission)),
  );
  return [...channel, ...inherited];
}

function isChannelPermission(name: Permission): boolean {
  return (CHANNEL_PERMISSIONS as readonly Permission[]).includes(name);
}

function remove(from: Set<Permission>, ...names: Permission[]): void {
  for (const name of names) from.delete(name);
}
